# sap-import-guard

![Actual report preview from the documented fictional example](assets/readme-banner.png)

*Rendered from the included fictional sample report, not a live customer landscape or operational approval.*

Offline pre-import SAP transport risk analyzer and import-plan simulator for BASIS teams.

**The problem.** Transport sequencing is where production downgrades come from. ChaRM, Cloud ALM and commercial tools solve it — if you have them, and if every change flows through them. In-system ABAP gatekeepers solve it — if you may install code in DEV. Everyone else coordinates releases in SE10/STMS plus Excel and email, and discovers the downgrade *after* the import, from a user.

sap-import-guard works from standard exports you can already produce. It simulates the STMS import queue, proves which object version wins, and gives a GO / GO-WITH-CAUTION / NO-GO verdict with a safe import plan — before anyone touches STMS.

- Zero runtime dependencies, Node ≥ 20, MIT. No SAP connection, no RFC, no GUI, no credentials.
- It **never executes imports**. It only analyses exports.
- Unofficial community tool; not affiliated with SAP.

> npm package not yet published. Clone to run:
> ```bash
> git clone https://github.com/Ajayprakashk7/sap-import-guard && cd sap-import-guard
> npm install && npm run build
> node dist/cli.js analyze examples/sample-exports --out examples --name sample-report
> ```

## The overtaker, in 30 seconds

Three transports change the same report, exported in order **101 → 102 → 103**. 103 is an urgent hotfix and gets imported into PRD immediately. 101 and 102 are still sitting in the PRD queue. Next release weekend, someone clicks *import all* — 102 then 101 land on top of the hotfix, and production silently runs the oldest version again. STMS does not warn you. sap-import-guard does:

```
[CRITICAL] Urgent-import trap: queued DEVK900101 will downgrade R3TR PROG ZFI_REPORT
[CRITICAL] Overtaker: R3TR PROG ZFI_REPORT downgraded by queue order
Verdict: NO-GO
```

And it tells you the fix: import the older TRs preliminary, re-import the urgent TR finally, or import in export order. Try any order before you commit to it:

```bash
node dist/cli.js simulate examples/sample-exports --order DEVK900103,DEVK900101   # downgrade: exit 1
node dist/cli.js simulate examples/sample-exports --order DEVK900101,DEVK900102,DEVK900103  # clean: exit 0
```

## What it checks

| Check | Severity | What it proves |
|---|---|---|
| `overtaker` | critical | Queue order overwrites a newer object version with an older export |
| `urgent-trap` | critical | Urgent TR already finally imported; older queued TR will downgrade it on import-all |
| `landscape-sequence` | critical/high | Queued for PRD with QAS RC≥8, or no QAS import evidence at all |
| `collision` | high | Same object in parallel open/unreleased transports |
| `unreleased-tasks`, `toc-to-prd`, `wrong-client`, `duplicate-queue`, `failed-history` | high | Queue hygiene that causes failed or wrong imports |
| `missing-predecessor`, `wildcard-key`, `stale-tr` | medium | Untested combinations, wildcard customizing overwrites, stale queue entries |

Every finding carries evidence and the exact STMS/SE10 action. The report includes per-object winner simulation, a recommended export-order import plan (preliminary vs final, batched), and a verification checklist.

## Inputs — exports you already have

Put these in one folder (CSV or JSON; the queue also accepts HTML; `sap-import-guard init <dir>` writes templates; `schemas` prints the contract):

| File | Source | Columns |
|---|---|---|
| `queue.csv` | STMS import queue (display queue → export/print to spreadsheet) | `tr, sid, client, position, status, preliminary` |
| `headers.csv` | SE16N `E070` (+ `E07T` for text) in DEV | `tr, type, owner, description, created, released, exported, source, target, tasks_released` |
| `objects.csv` | SE16N `E071` / `E071K` in DEV | `tr, pgmid, object_type, object_name, key` |
| `history.csv` | STMS import history per system | `tr, sid, imported_at, rc, preliminary` |
| `config.json` | you | landscape sequence + clients, `staleDays`, `batchSize`, severity overrides |

For a flat STMS queue HTML export, save it as `queue.html`, `queue.htm`, `import-queue.html` or `stms-queue.html` (also `.htm`). The table must contain transport and target system headers; row order, SAP header aliases and standard HTML entities are preserved. CSV/JSON queue exports take precedence if both are present. Ambiguous tables, merged cells, or incomplete queue rows are rejected rather than treated as an empty queue.

Header aliases (`TRKORR`, `TARSYSTEM`, `AS4USER`, …), semicolon/tab delimiters, quoted fields and SAP dates (`YYYYMMDD`, `DD.MM.YYYY`) are accepted. TR types: `workbench`/`customizing`/`transport of copies` or `K`/`W`/`T`.

## Usage

```bash
node dist/cli.js analyze <exports-dir> [--target PRD] [--out report/] [--anonymise]
node dist/cli.js simulate <exports-dir> --order DEVK900103,DEVK900101
node dist/cli.js init my-exports
node dist/cli.js schemas
```

Outputs: Markdown + self-contained HTML + JSON. Exit codes for change gates/CI: `0` below `--fail-on` threshold (default `high`), `1` at/above, `2` input error. `--anonymise` replaces SIDs, transport numbers and owners with stable pseudonyms before sharing a report outside the customer.

Library use:

```ts
import { loadDataset, analyze, simulate } from "sap-import-guard";
const ds = loadDataset("exports");
console.log(analyze(ds, "PRD").verdict);
console.log(simulate(ds, ["DEVK900103", "DEVK900101"]).downgradeCount);
```

An Agent Skill runbook for pre-import review is in [`skills/sap-import-guard/SKILL.md`](skills/sap-import-guard/SKILL.md). Sample exports with a planted overtaker and the generated report are in [`examples/`](examples/).

## Limitations

- Analysis is only as complete as the exports. A missing history export turns sequence checks into warnings, not proof — the report says so.
- Object identity is `PGMID + type + name (+ table key)`. It does not diff object content; version order is inferred from export timestamps.
- It recommends an order; a human still imports, verifies return codes, and owns the change.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) — a new check is one module rule plus a fixture and test. Fictional data only; never commit real customer exports.

## License

MIT. See [LICENSE](LICENSE).
