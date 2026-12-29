import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze, simulate, recommendedOrder, loadDataset, parseCsv, parseSapDate, formatHtml, anonymiseAnalysis } from "../dist/index.js";
import { run } from "../dist/cli.js";

const SAMPLE = new URL("../examples/sample-exports", import.meta.url).pathname;
const NOW = Date.UTC(2026, 11, 30);

function ds(over = {}) {
  return {
    queue: [], headers: [], objects: [], history: [], sources: [], warnings: [],
    config: { landscape: [{ sid: "DEV", clients: ["100"] }, { sid: "QAS", clients: ["100"] }, { sid: "PRD", clients: ["100"] }], staleDays: 30, batchSize: 2, severityOverrides: {} },
    ...over,
  };
}
const hdr = (tr, exported, extra = {}) => ({ tr, type: "workbench", owner: "U1", description: "", created: exported, released: exported, exported, source: "DEV", target: "PRD", tasksReleased: true, ...extra });
const obj = (tr, name = "ZPROG", extra = {}) => ({ tr, pgmid: "R3TR", type: "PROG", name, key: "", ...extra });
const q = (tr, position, extra = {}) => ({ tr, sid: "PRD", client: "100", position, status: "queued", preliminary: false, ...extra });
const hist = (tr, sid, rc = 0, extra = {}) => ({ tr, sid, importedAt: "20261220", rc, preliminary: false, ...extra });

test("csv: semicolon, quotes, BOM", () => {
  const rows = parseCsv("\uFEFFtr;description\r\nDEVK1;\"a;b\"\r\nDEVK2;plain");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].description, "a;b");
});

test("sap dates", () => {
  assert.equal(parseSapDate("20261230"), Date.UTC(2026, 11, 30));
  assert.equal(parseSapDate("30.12.2026"), Date.UTC(2026, 11, 30));
  assert.ok(Number.isNaN(parseSapDate("")));
});

test("sample: NO-GO with overtaker and urgent trap", () => {
  const a = analyze(loadDataset(SAMPLE), "PRD", NOW);
  assert.equal(a.verdict, "NO-GO");
  const checks = a.findings.map((f) => f.check);
  for (const c of ["overtaker", "urgent-trap", "collision", "wildcard-key", "landscape-sequence", "missing-predecessor", "unreleased-tasks", "toc-to-prd", "wrong-client"]) {
    assert.ok(checks.includes(c), `expected ${c}, got ${checks}`);
  }
  const winner = a.winners.find((w) => w.object.includes("ZFI_REPORT"));
  assert.equal(winner.winner, "DEVK900101");
  assert.equal(winner.downgrades.length, 1);
});

test("simulate: urgent first then older downgrades; export order clean", () => {
  const d = ds({ headers: [hdr("A1", "20261201"), hdr("A2", "20261205")], objects: [obj("A1"), obj("A2")] });
  const bad = simulate(d, ["A2", "A1"]);
  assert.equal(bad.downgradeCount, 1);
  assert.equal(bad.winners[0].winner, "A1");
  assert.equal(simulate(d, ["A1", "A2"]).downgradeCount, 0);
});

test("clean queue is GO", () => {
  const d = ds({
    queue: [q("A1", 1), q("A2", 2)],
    headers: [hdr("A1", "20261220"), hdr("A2", "20261221")],
    objects: [obj("A1"), obj("A2")],
    history: [hist("A1", "QAS"), hist("A2", "QAS", 0, { importedAt: "20261222" })],
  });
  const a = analyze(d, "PRD", NOW);
  assert.equal(a.verdict, "GO");
  assert.equal(a.findings.length, 0);
});

test("landscape: QAS RC>=8 is critical, missing QAS high", () => {
  const d = ds({
    queue: [q("A1", 1), q("A2", 2)],
    headers: [hdr("A1", "20261220"), hdr("A2", "20261221")],
    objects: [obj("A1", "ZX"), obj("A2", "ZY")],
    history: [hist("A1", "QAS", 8)],
  });
  const a = analyze(d, "PRD", NOW);
  const seq = a.findings.filter((f) => f.check === "landscape-sequence");
  assert.equal(seq.find((f) => f.trs[0] === "A1").severity, "critical");
  assert.equal(seq.find((f) => f.trs[0] === "A2").severity, "high");
});

test("hygiene: duplicate, stale, failed history", () => {
  const d = ds({
    queue: [q("A1", 1), q("A1", 2)],
    headers: [hdr("A1", "20260101")],
    objects: [obj("A1")],
    history: [hist("A1", "QAS"), hist("A1", "PRD", 8)],
  });
  const checks = analyze(d, "PRD", NOW).findings.map((f) => f.check);
  assert.ok(checks.includes("duplicate-queue"));
  assert.ok(checks.includes("stale-tr"));
  assert.ok(checks.includes("failed-history"));
});

test("plan: export order, batches, preliminary for trap", () => {
  const a = analyze(loadDataset(SAMPLE), "PRD", NOW);
  const trs = a.plan.map((p) => p.tr);
  assert.ok(trs.indexOf("DEVK900101") < trs.indexOf("DEVK900102"));
  assert.ok(a.plan.every((p) => p.batch >= 1));
  assert.equal(a.plan.find((p) => p.tr === "DEVK900101").mode, "preliminary");
  assert.ok(a.checklist.length >= 4);
});

test("recommendedOrder tie-breaks workbench before customizing", () => {
  const d = ds({ headers: [hdr("C1", "20261220", { type: "customizing" }), hdr("W1", "20261220")] });
  assert.deepEqual(recommendedOrder(d, ["C1", "W1"]), ["W1", "C1"]);
});

test("anonymiser: stable, no SID/TR/owner leaks", () => {
  const dataset = loadDataset(SAMPLE);
  const a = anonymiseAnalysis(analyze(dataset, "PRD", NOW), dataset);
  const text = JSON.stringify(a);
  for (const leak of ["DEVK900101", "PRD", "DEVUSER1"]) assert.ok(!text.includes(leak), leak);
  assert.ok(text.includes("TR-"));
});

test("html escapes evidence", () => {
  const d = ds({
    queue: [q("A1", 1)],
    headers: [hdr("A1", "20261220", { type: "transport of copies" })],
    objects: [obj("A1", "<script>alert(1)</script>")],
    history: [hist("A1", "QAS")],
  });
  const html = formatHtml(analyze(d, "PRD", NOW));
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("&lt;script&gt;"));
});

test("loader: JSON inputs and aliases", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-"));
  writeFileSync(join(dir, "queue.json"), JSON.stringify([{ TRKORR: "devk1", TARSYSTEM: "PRD", TARCLIENT: "100", position: 1 }]));
  writeFileSync(join(dir, "e070.csv"), "TRKORR;TRFUNCTION;AS4USER;AS4DATE\nDEVK1;K;U1;20261220\n");
  const dataset = loadDataset(dir);
  assert.equal(dataset.queue[0].tr, "DEVK1");
  assert.equal(dataset.headers[0].type, "K");
});

test("cli: analyze exit codes and report files", () => {
  const out = mkdtempSync(join(tmpdir(), "guard-out-"));
  const io = { log: () => {}, error: () => {} };
  assert.equal(run(["analyze", SAMPLE, "--out", out, "--fail-on", "never"], io), 0);
  assert.ok(existsSync(join(out, "import-guard-report.md")));
  assert.ok(readFileSync(join(out, "import-guard-report.md"), "utf8").includes("NO-GO"));
  assert.equal(run(["analyze", SAMPLE, "--out", out], io), 1);
  assert.equal(run(["analyze", "/nonexistent"], io), 2);
  assert.equal(run(["simulate", SAMPLE, "--order", "DEVK900103,DEVK900101"], io), 1);
  assert.equal(run(["simulate", SAMPLE, "--order", "DEVK900101,DEVK900102,DEVK900103"], io), 0);
  assert.equal(run(["--version"], io), 0);
  assert.equal(run(["schemas"], io), 0);
});

test("severity override via config", () => {
  const d = ds({
    queue: [q("A1", 1)],
    headers: [hdr("A1", "20260101")],
    objects: [obj("A1")],
    history: [hist("A1", "QAS")],
  });
  d.config.severityOverrides = { "stale-tr": "critical" };
  const a = analyze(d, "PRD", NOW);
  assert.equal(a.verdict, "NO-GO");
});

test("sequence uses latest final evidence regardless of CSV order", () => {
  const check = (...history) => analyze(ds({queue:[q("A1",1)], headers:[hdr("A1","20261210")], history}), "PRD", NOW)
    .findings.find(f => f.check === "landscape-sequence")?.severity;
  const previous = hist("A1","QAS");
  const newer = (rc, extra={}) => hist("A1","QAS",rc,{importedAt:"20261221", ...extra});
  assert.equal(check(newer(8),previous), "critical");
  assert.equal(check(previous,newer(8)), "critical");
  assert.equal(check(previous,newer(0,{preliminary:true})), "high");
  assert.equal(check(previous,newer(0,{importedAt:""})), "high");
  assert.equal(check(previous,newer(NaN)), "high");
  assert.equal(check(hist("A1","QAS",8),newer(0)), undefined);
  assert.equal(check(newer(8),newer(0)), "critical");
});

test("previous-system evidence must cover this export and customizing client", () => {
  function flagged(client, importedAt) {
    const data = ds({queue:[q("A1",1)],headers:[hdr("A1","20261220",{type:"customizing"})],
      history:[hist("A1","QAS",0,{client,importedAt})]});
    return analyze(data,"PRD",NOW).findings.some(f=>f.check === "landscape-sequence");
  }
  assert.equal(flagged("100","20261219"),true);
  assert.equal(flagged("200","20261221"),true);
  assert.equal(flagged("100","20261221"),false);
});
