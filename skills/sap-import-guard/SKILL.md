---
name: sap-import-guard
description: Pre-import review of an SAP transport queue from offline exports. Use before a release import to detect overtakers, downgrades, urgent-import traps and skipped-system risks, and to produce a safe import plan. Read-only; never imports.
---

# SAP import guard — pre-import review

Use this skill when a BASIS consultant is about to import a transport queue (especially into PRD) and wants evidence it is safe.

## Inputs to request (exports only, anonymised)
- STMS import queue for the target system, SE16N E070 headers and E071/E071K object lists from DEV, STMS import history for QAS and PRD, landscape definition (DEV->QAS->PRD, clients).
- Never ask for SAP credentials, RFC destinations or GUI access. Never execute or instruct an import as if approved; the human owns the change.

## Procedure
1. Run `sap-import-guard analyze <exports> --target <SID> --anonymise` (clone-and-build if not installed).
2. Lead with the verdict (GO / GO-WITH-CAUTION / NO-GO) and every critical finding, naming the object, the winning/losing transports and the exact STMS/SE10 action from the report.
3. For any proposed shortcut ("import the urgent TR now"), run `simulate` with that order and show the downgrade result before agreeing.
4. Present the recommended plan: order, preliminary vs final, batches, and the checklist (queue freeze, RC check per batch, object version spot-check, urgent TR re-import).
5. State export limitations plainly: missing history/object exports mean sequence checks are warnings, not proof.

## Rules
- Do not invent transport numbers, return codes or object versions not in the exports/report.
- Keep SIDs, owners and TR numbers pseudonymised in anything shared outside the customer.
- A NO-GO verdict means stop and fix sequencing first; do not soften it to meet a deadline.
