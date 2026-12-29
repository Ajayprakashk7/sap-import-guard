import { parseSapDate } from "./csv.js";
import type { Analysis, Dataset, Finding, Header, ObjectWinner, PlanStep, Severity, Simulation } from "./types.js";

export function objectId(o: { pgmid: string; type: string; name: string; key: string }): string {
  return `${o.pgmid} ${o.type} ${o.name}${o.key ? ` [${o.key}]` : ""}`;
}
export function headerMap(ds: Dataset): Map<string, Header> {
  return new Map(ds.headers.map((h) => [h.tr, h]));
}
export function exportTime(h?: Header): number {
  if (!h) return NaN;
  for (const v of [h.exported, h.released, h.created]) {
    const t = parseSapDate(v);
    if (!Number.isNaN(t)) return t;
  }
  return NaN;
}
export function isWorkbench(h?: Header): boolean {
  return /^(k|workbench)$/i.test(h?.type.trim() ?? "");
}
export function isCustomizing(h?: Header): boolean {
  return /^(w|customizing)$/i.test(h?.type.trim() ?? "");
}
export function isToc(h?: Header): boolean {
  return /^(t|toc|transport of copies)$/i.test(h?.type.trim() ?? "");
}
export function objectsByTr(ds: Dataset): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const o of ds.objects) {
    const id = objectId(o);
    const list = m.get(o.tr) ?? [];
    if (!list.includes(id)) list.push(id);
    m.set(o.tr, list);
  }
  return m;
}
export function trsByObject(ds: Dataset): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const o of ds.objects) {
    const id = objectId(o);
    const list = m.get(id) ?? [];
    if (!list.includes(o.tr)) list.push(o.tr);
    m.set(id, list);
  }
  return m;
}

/** Simulate importing `order` into a system: per object, last TR wins; flag export-order regressions. */
export function simulate(ds: Dataset, order: string[]): Simulation {
  const headers = headerMap(ds);
  const byTr = objectsByTr(ds);
  const seq = new Map<string, string[]>();
  for (const tr of order) {
    for (const obj of byTr.get(tr) ?? []) {
      const list = seq.get(obj) ?? [];
      list.push(tr);
      seq.set(obj, list);
    }
  }
  const winners: ObjectWinner[] = [];
  let downgradeCount = 0;
  for (const [object, sequence] of [...seq.entries()].sort()) {
    const downgrades: { from: string; to: string }[] = [];
    for (let i = 1; i < sequence.length; i++) {
      const prev = exportTime(headers.get(sequence[i - 1]));
      const cur = exportTime(headers.get(sequence[i]));
      if (!Number.isNaN(prev) && !Number.isNaN(cur) && cur < prev) {
        downgrades.push({ from: sequence[i - 1], to: sequence[i] });
      }
    }
    downgradeCount += downgrades.length;
    winners.push({ object, sequence, winner: sequence[sequence.length - 1], downgrades });
  }
  return { order, winners, downgradeCount };
}

export function recommendedOrder(ds: Dataset, queuedTrs: string[]): string[] {
  const headers = headerMap(ds);
  return [...queuedTrs].sort((a, b) => {
    const ta = exportTime(headers.get(a)), tb = exportTime(headers.get(b));
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
    // Tie-break: workbench before customizing so code exists before config that may reference it.
    const wa = isWorkbench(headers.get(a)) ? 0 : 1;
    const wb = isWorkbench(headers.get(b)) ? 0 : 1;
    return wa - wb || a.localeCompare(b);
  });
}

export function analyze(ds: Dataset, targetArg?: string, now = Date.now()): Analysis {
  const headers = headerMap(ds);
  const byObject = trsByObject(ds);
  const findings: Finding[] = [];
  const add = (f: Finding) => {
    const override = ds.config.severityOverrides[f.check];
    findings.push(override ? { ...f, severity: override } : f);
  };

  const queueSids = [...new Set(ds.queue.map((q) => q.sid).filter(Boolean))];
  const landscapeSids = ds.config.landscape.map((s) => s.sid);
  const target = (targetArg
    ?? queueSids.sort((a, b) => landscapeSids.indexOf(b) - landscapeSids.indexOf(a))[0]
    ?? landscapeSids[landscapeSids.length - 1]).toUpperCase();

  const queue = ds.queue.filter((q) => !q.sid || q.sid === target)
    .sort((a, b) => a.position - b.position);
  const queueOrder = queue.map((q) => q.tr);
  const queued = new Set(queueOrder);
  const targetIdx = landscapeSids.indexOf(target);
  const prevSid = targetIdx > 0 ? landscapeSids[targetIdx - 1] : undefined;
  const isLastSystem = targetIdx === landscapeSids.length - 1 && landscapeSids.length > 1;

  // 1. Overtaker / downgrade in planned queue order
  const sim = simulate(ds, queueOrder);
  for (const w of sim.winners) {
    for (const d of w.downgrades) {
      add({
        check: "overtaker", severity: "critical",
        title: `Overtaker: ${w.object} downgraded by queue order`,
        evidence: `Queue imports ${d.from} before ${d.to}, but ${d.to} was exported earlier. Final winner would be ${w.winner}; the newer version in ${d.from} is overwritten. Sequence: ${w.sequence.join(" -> ")}.`,
        action: `In STMS, do not import-all in queue order. Import in export order (${recommendedOrder(ds, w.sequence).join(" -> ")}) or re-export the object into a new TR after ${d.from}.`,
        trs: w.sequence, object: w.object,
      });
    }
  }

  // 2. Urgent-import trap: finally imported out of sequence, older queued TR holds same object
  const finalImported = new Map<string, number>();
  for (const hst of ds.history) {
    if (hst.sid === target && !hst.preliminary && hst.rc < 8) {
      finalImported.set(hst.tr, Math.max(finalImported.get(hst.tr) ?? 0, parseSapDate(hst.importedAt) || 0));
    }
  }
  for (const [obj, trs] of byObject) {
    for (const urgent of trs) {
      if (!finalImported.has(urgent) || queued.has(urgent)) continue;
      for (const older of trs) {
        if (!queued.has(older)) continue;
        const tUrgent = exportTime(headers.get(urgent));
        const tOlder = exportTime(headers.get(older));
        if (!Number.isNaN(tUrgent) && !Number.isNaN(tOlder) && tOlder < tUrgent) {
          add({
            check: "urgent-trap", severity: "critical",
            title: `Urgent-import trap: queued ${older} will downgrade ${obj}`,
            evidence: `${urgent} was already finally imported into ${target} out of sequence and carries the newer ${obj}. Older ${older} is still queued; a plain import-all now overwrites the urgent fix.`,
            action: `Import ${older} only as preliminary (STMS: import with "preliminary" option) and then re-import ${urgent} finally, or remove ${older} from the ${target} queue and re-export its remaining objects.`,
            trs: [older, urgent], object: obj,
          });
        }
      }
    }
  }

  // 3. Collisions in parallel open TRs + wildcard customizing keys
  for (const [obj, trs] of byObject) {
    const open = trs.filter((tr) => {
      const h = headers.get(tr);
      return h && (!h.released || h.tasksReleased === false);
    });
    if (open.length > 1) {
      add({
        check: "collision", severity: "high",
        title: `Object collision in open transports: ${obj}`,
        evidence: `${obj} is being changed in parallel open/unreleased transports: ${open.join(", ")}. Whichever releases/imports last silently wins.`,
        action: "Coordinate in SE10: lock the object to one TR, move objects (SE10 object list) or sequence releases explicitly before export.",
        trs: open, object: obj,
      });
    }
  }
  for (const o of ds.objects) {
    if (o.key.includes("*")) {
      add({
        check: "wildcard-key", severity: "medium",
        title: `Wildcard customizing key in ${o.tr}: ${objectId(o)}`,
        evidence: `Table key "${o.key}" contains a wildcard and can overwrite rows maintained directly in ${target}.`,
        action: "In SE10, inspect the E071K keys; narrow to explicit keys or confirm the full-table overwrite with the functional owner.",
        trs: [o.tr], object: objectId(o),
      });
    }
  }

  // 4. Landscape sequence: queued for target without successful previous-system import
  if (prevSid) {
    for (const tr of queueOrder) {
      const header = headers.get(tr);
      const exported = parseSapDate(header?.exported ?? "");
      const priorClients = ds.config.landscape[targetIdx - 1].clients;
      const needsClient = !!header && isCustomizing(header);
      const prevImports = ds.history.filter((x) => x.tr === tr && x.sid === prevSid &&
        (!needsClient || !x.client || priorClients.includes(x.client)));
      // An older success cannot clear a later failure. Treat tied rows
      // conservatively when exports have only day-level precision.
      const dated = prevImports.map(row => ({row, time: parseSapDate(row.importedAt)}));
      const latest = dated.reduce((max, x) => Number.isFinite(x.time) ? Math.max(max, x.time) : max, -Infinity);
      const candidates = dated.filter(x => x.time === latest || !Number.isFinite(x.time));
      const badPrev = candidates.some(x => x.row.rc >= 8);
      const okPrev = candidates.length > 0 && candidates.every(({row, time}) =>
        Number.isFinite(time) && Number.isFinite(exported) && time >= exported &&
        (!needsClient || (priorClients.length === 1 && row.client === priorClients[0])) &&
        !row.preliminary && (row.rc === 0 || row.rc === 4));
      if (!okPrev) {
        add({
          check: "landscape-sequence", severity: badPrev ? "critical" : "high",
          title: badPrev
            ? `${tr} failed in ${prevSid} (RC>=8) but is queued for ${target}`
            : `${tr} queued for ${target} without conclusive final import evidence in ${prevSid}`,
          evidence: badPrev
            ? `Latest or undated evidence includes RC>=8 in ${prevSid}; promoting an unproven TR to ${target} risks importing a broken/incomplete change.`
            : `Verify the latest final import into ${prevSid}. Check export time, final status, return code and client. Multiple possible customizing clients require manual confirmation.`,
          action: `Import and verify ${tr} in ${prevSid} first (STMS import history, RC check), or document an approved emergency bypass in the change record.`,
          trs: [tr],
        });
      }
    }
  }

  // 5. Missing predecessor: earlier version TR known but absent from queue and target history
  const knownImported = new Set([...finalImported.keys(), ...queued]);
  for (const [obj, trs] of byObject) {
    const queuedTrs = trs.filter((t) => queued.has(t));
    if (!queuedTrs.length) continue;
    const earliestQueued = Math.min(...queuedTrs.map((t) => exportTime(headers.get(t))).filter((t) => !Number.isNaN(t)));
    for (const tr of trs) {
      if (knownImported.has(tr)) continue;
      const t = exportTime(headers.get(tr));
      if (!Number.isNaN(t) && !Number.isNaN(earliestQueued) && t < earliestQueued) {
        add({
          check: "missing-predecessor", severity: "medium",
          title: `Missing predecessor ${tr} for ${obj}`,
          evidence: `${tr} exported an earlier version of ${obj} but is neither in the ${target} queue nor in ${target} import history. The queued version was likely tested on top of it.`,
          action: `Confirm in STMS whether ${tr} was imported under a different queue/client or withdrawn; if its change is still required, add it before ${queuedTrs.join(", ")}.`,
          trs: [tr, ...queuedTrs], object: obj,
        });
      }
    }
  }

  // 6. Hygiene
  const seen = new Set<string>();
  for (const q of queue) {
    if (seen.has(q.tr)) {
      add({
        check: "duplicate-queue", severity: "high",
        title: `Duplicate queue entry: ${q.tr}`,
        evidence: `${q.tr} appears more than once in the ${target} import queue.`,
        action: "In STMS, delete the duplicate queue entry before importing; keep one controlled import.",
        trs: [q.tr],
      });
    }
    seen.add(q.tr);
  }
  const targetClients = ds.config.landscape.find((s) => s.sid === target)?.clients ?? [];
  for (const tr of new Set(queueOrder)) {
    const h = headers.get(tr);
    const q = queue.find((x) => x.tr === tr)!;
    if (h && h.tasksReleased === false) {
      add({
        check: "unreleased-tasks", severity: "high",
        title: `${tr} queued with unreleased tasks`,
        evidence: "Header export says not all tasks are released; import may miss objects or fail.",
        action: "In SE10, release all tasks, then the request, re-export, and refresh the queue (STMS) before importing.",
        trs: [tr],
      });
    }
    if (h && isToc(h) && isLastSystem) {
      add({
        check: "toc-to-prd", severity: "high",
        title: `Transport of copies queued for ${target}: ${tr}`,
        evidence: "Transports of copies bypass the normal release/sequence controls and are not recorded like standard transports.",
        action: `Do not import a transport of copies into ${target} without an approved emergency procedure; create a standard TR from DEV instead.`,
        trs: [tr],
      });
    }
    if (h && isCustomizing(h) && q.client && targetClients.length && !targetClients.includes(q.client)) {
      add({
        check: "wrong-client", severity: "high",
        title: `Customizing ${tr} targets client ${q.client}, expected ${targetClients.join("/")}`,
        evidence: `Queue client ${q.client} is not in the configured ${target} client list (${targetClients.join(", ")}). Customizing is client-dependent.`,
        action: "In STMS, check the target client of the queue entry; correct it or confirm the client is intentional with the functional owner.",
        trs: [tr],
      });
    }
    const exported = exportTime(h);
    if (!Number.isNaN(exported) && now - exported > ds.config.staleDays * 86400000) {
      add({
        check: "stale-tr", severity: "medium",
        title: `Stale transport in queue: ${tr}`,
        evidence: `Exported ${Math.floor((now - exported) / 86400000)} days ago (threshold ${ds.config.staleDays}). Old TRs are the usual overtaker source.`,
        action: "Reconfirm with the owner that the change is still wanted and compatible with everything imported since; consider re-exporting fresh.",
        trs: [tr],
      });
    }
    const failed = ds.history.filter((x) => x.tr === tr && x.sid === target && x.rc >= 8);
    const laterOk = ds.history.some((x) => x.tr === tr && x.sid === target && x.rc < 8
      && failed.every((f) => (parseSapDate(x.importedAt) || 0) >= (parseSapDate(f.importedAt) || 0)));
    if (failed.length && !laterOk) {
      add({
        check: "failed-history", severity: "high",
        title: `${tr} previously failed in ${target} (RC>=8) without successful re-import`,
        evidence: `Import history contains RC>=8 for ${tr} in ${target} and no later successful import.`,
        action: "In STMS, read the import log, fix the cause (usually a missing predecessor or object lock), then re-import and verify RC.",
        trs: [tr],
      });
    }
  }

  // 7. Recommended plan
  const order = recommendedOrder(ds, [...new Set(queueOrder)]);
  const trapTrs = new Set(findings.filter((f) => f.check === "urgent-trap").flatMap((f) => f.trs));
  const plan: PlanStep[] = order.map((tr, i) => ({
    order: i + 1,
    batch: Math.floor(i / Math.max(1, ds.config.batchSize)) + 1,
    tr,
    mode: trapTrs.has(tr) && queued.has(tr) ? "preliminary" : "final",
    reason: trapTrs.has(tr)
      ? "preliminary so the urgent fix can be re-imported finally afterwards"
      : "export-order sequence; final import",
  }));
  const checklist = [
    `Freeze the ${target} queue; export queue + history again immediately before import and re-run this check.`,
    "Import batch by batch in plan order; after each batch check STMS return codes (RC 0/4 acceptable, RC>=8 stop).",
    "Spot-check winning object versions (SE10 object list / version management) for every object named in findings.",
    "Re-import any urgent TR flagged preliminary-trap finally, after the older queued TRs.",
    "Record actual import order, RCs and this report in the change record.",
  ];

  const sevRank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  findings.sort((a, b) => sevRank[a.severity] - sevRank[b.severity] || a.check.localeCompare(b.check));
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity]++;
  const verdict = counts.critical > 0 ? "NO-GO" : counts.high + counts.medium > 0 ? "GO-WITH-CAUTION" : "GO";

  return {
    target, verdict, findings, winners: sim.winners, plan, checklist,
    queueOrder, generatedAt: new Date(now).toISOString(), counts,
  };
}
