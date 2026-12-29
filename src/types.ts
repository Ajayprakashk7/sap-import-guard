export type Severity = "critical" | "high" | "medium" | "low";
export type Verdict = "GO" | "GO-WITH-CAUTION" | "NO-GO";

export interface QueueEntry { tr: string; sid: string; client: string; position: number; status: string; preliminary: boolean; }
export interface Header { tr: string; type: string; owner: string; description: string; created: string; released: string; exported: string; source: string; target: string; tasksReleased: boolean | null; }
export interface ObjectEntry { tr: string; pgmid: string; type: string; name: string; key: string; }
export interface HistoryEntry { client?: string; tr: string; sid: string; importedAt: string; rc: number; preliminary: boolean; }
export interface LandscapeSystem { sid: string; clients: string[]; }
export interface Config {
  landscape: LandscapeSystem[];
  staleDays: number;
  batchSize: number;
  severityOverrides: Record<string, Severity>;
}
export interface Dataset {
  queue: QueueEntry[]; headers: Header[]; objects: ObjectEntry[]; history: HistoryEntry[];
  config: Config; sources: string[]; warnings: string[];
}
export interface Finding {
  check: string; severity: Severity; title: string; evidence: string; action: string;
  trs: string[]; object?: string;
}
export interface ObjectWinner { object: string; sequence: string[]; winner: string; downgrades: { from: string; to: string }[]; }
export interface PlanStep { order: number; batch: number; tr: string; mode: "final" | "preliminary"; reason: string; }
export interface Analysis {
  target: string; verdict: Verdict; findings: Finding[]; winners: ObjectWinner[];
  plan: PlanStep[]; checklist: string[]; queueOrder: string[]; generatedAt: string;
  counts: Record<Severity, number>;
}
export interface Simulation { order: string[]; winners: ObjectWinner[]; downgradeCount: number; }
