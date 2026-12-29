import type { Analysis, Simulation } from "./types.js";

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function formatMarkdown(a: Analysis, warnings: string[] = []): string {
  const lines: string[] = [];
  lines.push(`# SAP import guard — ${a.target}`);
  lines.push("");
  lines.push(`**Verdict: ${a.verdict}** · critical ${a.counts.critical} · high ${a.counts.high} · medium ${a.counts.medium} · low ${a.counts.low}`);
  lines.push(`Generated ${a.generatedAt}. Queue order analysed: ${a.queueOrder.join(" -> ") || "(empty)"}`);
  for (const w of warnings) lines.push(`> Warning: ${w}`);
  lines.push("");
  lines.push("## Findings");
  if (!a.findings.length) lines.push("No findings. Queue order matches export order for every shared object.");
  for (const f of a.findings) {
    lines.push("");
    lines.push(`### [${f.severity.toUpperCase()}] ${f.title}`);
    lines.push(`- Check: \`${f.check}\` · Transports: ${f.trs.join(", ")}`);
    lines.push(`- Evidence: ${f.evidence}`);
    lines.push(`- Action: ${f.action}`);
  }
  lines.push("");
  lines.push("## Object winners in queue order");
  lines.push("");
  lines.push("| Object | Import sequence | Winner | Downgrades |");
  lines.push("|---|---|---|---|");
  for (const w of a.winners) {
    lines.push(`| ${w.object} | ${w.sequence.join(" -> ")} | ${w.winner} | ${w.downgrades.map((d) => `${d.from} overwritten by ${d.to}`).join("; ") || "—"} |`);
  }
  lines.push("");
  lines.push("## Recommended import plan");
  lines.push("");
  lines.push("| # | Batch | Transport | Mode | Reason |");
  lines.push("|---|---|---|---|---|");
  for (const p of a.plan) lines.push(`| ${p.order} | ${p.batch} | ${p.tr} | ${p.mode} | ${p.reason} |`);
  lines.push("");
  lines.push("## Checklist");
  for (const c of a.checklist) lines.push(`- [ ] ${c}`);
  lines.push("");
  lines.push("_Offline analysis of exports only. This tool never executes imports. Unofficial; not affiliated with SAP._");
  return lines.join("\n") + "\n";
}

export function formatHtml(a: Analysis, warnings: string[] = []): string {
  const color = a.verdict === "NO-GO" ? "#b00020" : a.verdict === "GO" ? "#137333" : "#b26a00";
  const findings = a.findings.map((f) => `
    <article class="finding ${f.severity}">
      <h3>[${esc(f.severity.toUpperCase())}] ${esc(f.title)}</h3>
      <p><strong>Check:</strong> <code>${esc(f.check)}</code> · <strong>Transports:</strong> ${esc(f.trs.join(", "))}</p>
      <p><strong>Evidence:</strong> ${esc(f.evidence)}</p>
      <p><strong>Action:</strong> ${esc(f.action)}</p>
    </article>`).join("");
  const winners = a.winners.map((w) => `<tr><td>${esc(w.object)}</td><td>${esc(w.sequence.join(" -> "))}</td><td>${esc(w.winner)}</td><td>${esc(w.downgrades.map((d) => `${d.from} overwritten by ${d.to}`).join("; ") || "—")}</td></tr>`).join("");
  const plan = a.plan.map((p) => `<tr><td>${p.order}</td><td>${p.batch}</td><td>${esc(p.tr)}</td><td>${esc(p.mode)}</td><td>${esc(p.reason)}</td></tr>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>SAP import guard — ${esc(a.target)}</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;max-width:1000px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:.4rem;text-align:left}.verdict{font-size:1.6rem;font-weight:700;color:${color}}.finding{border-left:4px solid #999;padding:.5rem 1rem;margin:1rem 0}.critical{border-color:#b00020}.high{border-color:#e65100}.medium{border-color:#b26a00}</style></head>
<body><h1>SAP import guard — ${esc(a.target)}</h1>
<p class="verdict">Verdict: ${esc(a.verdict)}</p>
<p>critical ${a.counts.critical} · high ${a.counts.high} · medium ${a.counts.medium} · low ${a.counts.low} · generated ${esc(a.generatedAt)}</p>
<p>Queue order analysed: ${esc(a.queueOrder.join(" -> ") || "(empty)")}</p>
${warnings.map((w) => `<p><strong>Warning:</strong> ${esc(w)}</p>`).join("")}
<h2>Findings</h2>${findings || "<p>No findings.</p>"}
<h2>Object winners in queue order</h2>
<table><tr><th>Object</th><th>Import sequence</th><th>Winner</th><th>Downgrades</th></tr>${winners}</table>
<h2>Recommended import plan</h2>
<table><tr><th>#</th><th>Batch</th><th>Transport</th><th>Mode</th><th>Reason</th></tr>${plan}</table>
<h2>Checklist</h2><ul>${a.checklist.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
<p><em>Offline analysis of exports only. This tool never executes imports. Unofficial; not affiliated with SAP.</em></p>
</body></html>\n`;
}

export function formatSimulation(sim: Simulation): string {
  const lines = [`Simulated import order: ${sim.order.join(" -> ")}`, `Downgrades: ${sim.downgradeCount}`, ""];
  for (const w of sim.winners) {
    lines.push(`${w.object}: ${w.sequence.join(" -> ")} | winner ${w.winner}`
      + (w.downgrades.length ? ` | DOWNGRADE ${w.downgrades.map((d) => `${d.from} overwritten by ${d.to}`).join("; ")}` : ""));
  }
  return lines.join("\n") + "\n";
}
