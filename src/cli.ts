#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { analyze, simulate } from "./analyze.js";
import { anonymiseAnalysis } from "./anonymise.js";
import { loadDataset, SCHEMAS } from "./loader.js";
import { formatHtml, formatMarkdown, formatSimulation } from "./report.js";
import type { Severity } from "./types.js";

export const VERSION = "1.0.0";
export const HELP = `sap-import-guard — offline pre-import SAP transport risk analyzer

Usage:
  sap-import-guard analyze <exports-dir> [--target SID] [--out <dir>] [--name <base>]
                       [--format md,html,json] [--anonymise] [--config <file>]
                       [--fail-on critical|high|medium|never]
  sap-import-guard simulate <exports-dir> [--order TR1,TR2,...] [--order-file <file>] [--json]
  sap-import-guard init <dir>     write template exports + config
  sap-import-guard schemas        print input schemas
  sap-import-guard --help | --version

Exit codes: 0 = below --fail-on threshold (default high), 1 = at/above threshold, 2 = usage/input error.
This tool only analyses exports. It never connects to SAP and never executes imports.`;

const RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export function run(argv: string[], io = { log: console.log, error: console.error }): number {
  const [cmd, ...rest] = argv;
  try {
    if (!cmd || cmd === "--help" || cmd === "-h") { io.log(HELP); return 0; }
    if (cmd === "--version" || cmd === "-v") { io.log(VERSION); return 0; }
    if (cmd === "schemas") { io.log(SCHEMAS); return 0; }
    if (cmd === "init") {
      const dir = rest[0];
      if (!dir) throw new Error("init requires a directory");
      mkdirSync(dir, { recursive: true });
      const templates: Record<string, string> = {
        "queue.csv": "tr,sid,client,position,status,preliminary\nDEVK900101,PRD,100,1,queued,\n",
        "headers.csv": "tr,type,owner,description,created,released,exported,source,target,tasks_released\nDEVK900101,workbench,BASISUSER,Example change,20260101,20260102,20260102,DEV,PRD,x\n",
        "objects.csv": "tr,pgmid,object_type,object_name,key\nDEVK900101,R3TR,PROG,ZEXAMPLE,\n",
        "history.csv": "tr,sid,imported_at,rc,preliminary\nDEVK900101,QAS,20260103,0,\n",
        "config.json": JSON.stringify({ landscape: [{ sid: "DEV", clients: ["100"] }, { sid: "QAS", clients: ["100"] }, { sid: "PRD", clients: ["100"] }], staleDays: 30, batchSize: 10 }, null, 2) + "\n",
      };
      for (const [name, content] of Object.entries(templates)) writeFileSync(join(dir, name), content);
      io.log(`Templates written to ${dir}. Replace with real exports (see README), then: sap-import-guard analyze ${dir}`);
      return 0;
    }
    if (cmd === "analyze") {
      const dir = rest[0];
      if (!dir) throw new Error("analyze requires an exports directory");
      const ds = loadDataset(dir, arg(rest, "--config"));
      let analysis = analyze(ds, arg(rest, "--target"));
      if (rest.includes("--anonymise")) analysis = anonymiseAnalysis(analysis, ds);
      const formats = (arg(rest, "--format") ?? "md,html,json").split(",").map((s) => s.trim());
      const outDir = arg(rest, "--out");
      const base = arg(rest, "--name") ?? "import-guard-report";
      const rendered: Record<string, string> = {
        md: formatMarkdown(analysis, ds.warnings),
        html: formatHtml(analysis, ds.warnings),
        json: JSON.stringify({ ...analysis, warnings: ds.warnings, sources: ds.sources }, null, 2) + "\n",
      };
      if (outDir) {
        mkdirSync(outDir, { recursive: true });
        for (const f of formats) {
          if (!rendered[f]) throw new Error(`unknown format: ${f}`);
          writeFileSync(join(outDir, `${base}.${f}`), rendered[f]);
        }
        io.log(`Verdict: ${analysis.verdict} (critical ${analysis.counts.critical}, high ${analysis.counts.high}, medium ${analysis.counts.medium})`);
        io.log(`Report written to ${outDir}/${base}.{${formats.join(",")}}`);
      } else {
        io.log(rendered[formats[0] ?? "md"] ?? rendered.md);
      }
      const failOn = arg(rest, "--fail-on") ?? "high";
      if (failOn === "never") return 0;
      if (!(failOn in RANK)) throw new Error(`--fail-on must be critical|high|medium|never, got ${failOn}`);
      const worst = analysis.findings[0]?.severity;
      return worst && RANK[worst] <= RANK[failOn as Severity] ? 1 : 0;
    }
    if (cmd === "simulate") {
      const dir = rest[0];
      if (!dir) throw new Error("simulate requires an exports directory");
      const ds = loadDataset(dir, arg(rest, "--config"));
      let order: string[] | undefined;
      const orderArg = arg(rest, "--order");
      const orderFile = arg(rest, "--order-file");
      if (orderArg) order = orderArg.split(/[,\s]+/).filter(Boolean).map((s) => s.toUpperCase());
      else if (orderFile) order = readFileSync(orderFile, "utf8").split(/[,\s]+/).filter(Boolean).map((s) => s.toUpperCase());
      else {
        const target = arg(rest, "--target")?.toUpperCase();
        order = ds.queue.filter((q) => !target || q.sid === target)
          .sort((a, b) => a.position - b.position).map((q) => q.tr);
      }
      const sim = simulate(ds, order);
      io.log(rest.includes("--json") ? JSON.stringify(sim, null, 2) : formatSimulation(sim));
      return sim.downgradeCount > 0 ? 1 : 0;
    }
    throw new Error(`unknown command: ${cmd}\n\n${HELP}`);
  } catch (err) {
    io.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(run(process.argv.slice(2)));
}
