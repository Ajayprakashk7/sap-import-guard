import type { Analysis, Dataset } from "./types.js";

/** Stable pseudonyms for SIDs, transport numbers and owners. Token-boundary safe. */
export function buildAnonymiser(ds: Dataset): (text: string) => string {
  const map = new Map<string, string>();
  const add = (value: string, prefix: string) => {
    if (value && !map.has(value)) map.set(value, `${prefix}-${String(map.size + 1).padStart(3, "0")}`);
  };
  for (const s of ds.config.landscape) add(s.sid, "SID");
  for (const q of ds.queue) { add(q.sid, "SID"); add(q.tr, "TR"); }
  for (const h of ds.headers) { add(h.tr, "TR"); add(h.owner, "USER"); add(h.source, "SID"); add(h.target, "SID"); }
  for (const h of ds.history) { add(h.tr, "TR"); add(h.sid, "SID"); }
  const entries = [...map.entries()].sort((a, b) => b[0].length - a[0].length);
  return (text: string) => {
    let out = text;
    for (const [from, to] of entries) {
      out = out.replace(new RegExp(`(?<![A-Za-z0-9])${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`, "g"), to);
    }
    return out;
  };
}

export function anonymiseAnalysis(a: Analysis, ds: Dataset): Analysis {
  const anon = buildAnonymiser(ds);
  const clone: Analysis = JSON.parse(JSON.stringify(a));
  clone.target = anon(clone.target);
  clone.queueOrder = clone.queueOrder.map(anon);
  for (const f of clone.findings) {
    f.title = anon(f.title); f.evidence = anon(f.evidence); f.action = anon(f.action);
    f.trs = f.trs.map(anon);
  }
  for (const w of clone.winners) {
    w.sequence = w.sequence.map(anon); w.winner = anon(w.winner);
    w.downgrades = w.downgrades.map((d) => ({ from: anon(d.from), to: anon(d.to) }));
  }
  for (const p of clone.plan) { p.tr = anon(p.tr); p.reason = anon(p.reason); }
  clone.checklist = clone.checklist.map(anon);
  return clone;
}
