import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseCsv, truthy } from "./csv.js";
import { parseHtmlQueue } from "./html-queue.js";
import type { Config, Dataset, Header, HistoryEntry, ObjectEntry, QueueEntry } from "./types.js";

export const DEFAULT_CONFIG: Config = {
  landscape: [
    { sid: "DEV", clients: ["100"] },
    { sid: "QAS", clients: ["100"] },
    { sid: "PRD", clients: ["100"] },
  ],
  staleDays: 30,
  batchSize: 10,
  severityOverrides: {},
};

const ALIASES: Record<string, string[]> = {
  tr: ["tr", "transport", "request", "trkorr", "transport_request", "request_number"],
  sid: ["sid", "system", "target_sid", "target_system", "tarsystem"],
  client: ["client", "mandt", "target_client", "tarclient"],
  position: ["position", "pos", "queue_position", "seq", "sequence"],
  status: ["status", "import_status", "trstatus"],
  preliminary: ["preliminary", "prelim", "import_type", "type_of_import"],
  type: ["type", "trfunction", "request_type", "transport_type"],
  owner: ["owner", "as4user", "user", "created_by"],
  description: ["description", "as4text", "text", "short_text"],
  created: ["created", "created_at", "as4date", "creation_date"],
  released: ["released", "released_at", "release_date"],
  exported: ["exported", "exported_at", "export_date", "export_timestamp"],
  source: ["source", "source_sid", "srcsystem", "original_system"],
  target: ["target", "target_sid", "tarsystem", "target_system"],
  tasksReleased: ["tasks_released", "all_tasks_released", "tasksreleased"],
  pgmid: ["pgmid", "program_id", "pgm_id"],
  objectType: ["object_type", "object", "obj_type", "type"],
  objectName: ["object_name", "obj_name", "name", "objectname"],
  key: ["key", "table_key", "tabkey", "e071k_key"],
  importedAt: ["imported_at", "import_date", "imported", "date", "timestamp"],
  rc: ["rc", "return_code", "retcode", "import_rc"],
};

function pick(row: Record<string, unknown>, field: string): string {
  const keys = Object.keys(row);
  for (const alias of ALIASES[field] ?? [field]) {
    const k = keys.find((x) => x.toLowerCase().replace(/[\s-]/g, "_") === alias);
    if (k !== undefined && row[k] !== undefined && row[k] !== null) return String(row[k]).trim();
  }
  return "";
}

function readRows(dir: string, names: string[]): { rows: Record<string, unknown>[]; source?: string } {
  const files = existsSync(dir) ? readdirSync(dir) : [];
  for (const name of names) {
    const f = files.find((x) => x.toLowerCase() === name);
    if (!f) continue;
    const text = readFileSync(join(dir, f), "utf8");
    if (f.toLowerCase().endsWith(".json")) {
      const data = JSON.parse(text);
      const arr = Array.isArray(data) ? data : data.rows ?? data.items ?? [];
      if (!Array.isArray(arr)) throw new Error(`${f}: expected a JSON array of rows`);
      return { rows: arr, source: f };
    }
    if (/\.html?$/i.test(f)) {
      return { rows: parseHtmlQueue(text, ALIASES.tr, ALIASES.sid), source: f };
    }
    return { rows: parseCsv(text), source: f };
  }
  return { rows: [] };
}

export function mergeConfig(base: Config, raw: unknown): Config {
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const out: Config = { ...base, severityOverrides: { ...base.severityOverrides } };
  if (Array.isArray(r.landscape)) {
    out.landscape = r.landscape.map((s: any) =>
      typeof s === "string"
        ? { sid: s.toUpperCase(), clients: [] }
        : { sid: String(s.sid).toUpperCase(), clients: (s.clients ?? []).map(String) });
  }
  if (typeof r.staleDays === "number") out.staleDays = r.staleDays;
  if (typeof r.batchSize === "number" && r.batchSize > 0) out.batchSize = Math.floor(r.batchSize);
  if (r.severityOverrides && typeof r.severityOverrides === "object") {
    Object.assign(out.severityOverrides, r.severityOverrides);
  }
  const known = new Set(["landscape", "staleDays", "batchSize", "severityOverrides"]);
  for (const k of Object.keys(r)) if (!known.has(k)) throw new Error(`config: unknown key "${k}"`);
  return out;
}

export function loadDataset(dir: string, configPath?: string): Dataset {
  if (!existsSync(dir)) throw new Error(`input directory not found: ${dir}`);
  const warnings: string[] = [];
  const sources: string[] = [];

  let config = DEFAULT_CONFIG;
  const cfgFile = configPath ?? ["config.json", "landscape.json"].map((n) => join(dir, n)).find(existsSync);
  if (cfgFile) {
    config = mergeConfig(config, JSON.parse(readFileSync(cfgFile, "utf8")));
    sources.push(cfgFile.split("/").pop()!);
  }

  const q = readRows(dir, ["queue.csv", "queue.json", "import-queue.csv", "stms-queue.csv",
    "queue.html", "queue.htm", "import-queue.html", "import-queue.htm", "stms-queue.html", "stms-queue.htm"]);
  const h = readRows(dir, ["headers.csv", "headers.json", "e070.csv", "transports.csv"]);
  const o = readRows(dir, ["objects.csv", "objects.json", "e071.csv", "object-lists.csv"]);
  const hist = readRows(dir, ["history.csv", "history.json", "import-history.csv"]);
  for (const [label, r] of [["queue", q], ["headers", h], ["objects", o], ["history", hist]] as const) {
    if (r.source) sources.push(r.source);
    else warnings.push(`no ${label} export found — related checks are limited`);
  }
  if (!q.source && !h.source) throw new Error("no queue or headers export found in input directory (see README schemas)");

  const queue: QueueEntry[] = q.rows.map((r, i) => ({
    tr: pick(r, "tr").toUpperCase(),
    sid: pick(r, "sid").toUpperCase(),
    client: pick(r, "client"),
    position: Number(pick(r, "position")) || i + 1,
    status: pick(r, "status"),
    preliminary: truthy(pick(r, "preliminary")),
  })).filter((x) => x.tr);

  const headers: Header[] = h.rows.map((r) => {
    const tasks = pick(r, "tasksReleased");
    return {
      tr: pick(r, "tr").toUpperCase(),
      type: pick(r, "type"),
      owner: pick(r, "owner"),
      description: pick(r, "description"),
      created: pick(r, "created"),
      released: pick(r, "released"),
      exported: pick(r, "exported"),
      source: pick(r, "source").toUpperCase(),
      target: pick(r, "target").toUpperCase(),
      tasksReleased: tasks === "" ? null : truthy(tasks),
    };
  }).filter((x) => x.tr);

  const objects: ObjectEntry[] = o.rows.map((r) => ({
    tr: pick(r, "tr").toUpperCase(),
    pgmid: (pick(r, "pgmid") || "R3TR").toUpperCase(),
    type: pick(r, "objectType").toUpperCase(),
    name: pick(r, "objectName"),
    key: pick(r, "key"),
  })).filter((x) => x.tr && x.name);

  const history: HistoryEntry[] = hist.rows.map((r) => ({
    tr: pick(r, "tr").toUpperCase(),
    sid: pick(r, "sid").toUpperCase(),
    importedAt: pick(r, "importedAt"),
    rc: Number(pick(r, "rc")) || 0,
    preliminary: truthy(pick(r, "preliminary")),
  })).filter((x) => x.tr);

  return { queue, headers, objects, history, config, sources, warnings };
}

export const SCHEMAS = `Input schemas (CSV or JSON array; queue also accepts HTML; header aliases accepted, see README):
  queue.csv    tr, sid, client, position, status, preliminary
  headers.csv  tr, type, owner, description, created, released, exported, source, target, tasks_released
  objects.csv  tr, pgmid, object_type, object_name, key
  history.csv  tr, sid, imported_at, rc, preliminary
  config.json  { "landscape": [{"sid":"DEV","clients":["100"]},...], "staleDays": 30, "batchSize": 10 }
Dates: YYYYMMDD, DD.MM.YYYY or ISO. TR type: workbench|customizing|transport of copies (or K/W/T).`;
