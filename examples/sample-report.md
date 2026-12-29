# SAP import guard — SID-003

**Verdict: NO-GO** · critical 4 · high 5 · medium 2 · low 0
Generated 2026-12-29T19:20:08.182Z. Queue order analysed: TR-004 -> TR-005 -> TR-006 -> TR-007 -> TR-008

## Findings

### [CRITICAL] TR-008 failed in SID-002 (RC>=8) but is queued for SID-003
- Check: `landscape-sequence` · Transports: TR-008
- Evidence: Import history shows only RC>=8 in SID-002; promoting an unproven TR to SID-003 risks importing a broken/incomplete change.
- Action: Import and verify TR-008 in SID-002 first (STMS import history, RC check), or document an approved emergency bypass in the change record.

### [CRITICAL] Overtaker: R3TR PROG ZFI_REPORT downgraded by queue order
- Check: `overtaker` · Transports: TR-004, TR-005
- Evidence: Queue imports TR-004 before TR-005, but TR-005 was exported earlier. Final winner would be TR-005; the newer version in TR-004 is overwritten. Sequence: TR-004 -> TR-005.
- Action: In STMS, do not import-all in queue order. Import in export order (TR-005 -> TR-004) or re-export the object into a new TR after TR-004.

### [CRITICAL] Urgent-import trap: queued TR-005 will downgrade R3TR PROG ZFI_REPORT
- Check: `urgent-trap` · Transports: TR-005, TR-012
- Evidence: TR-012 was already finally imported into SID-003 out of sequence and carries the newer R3TR PROG ZFI_REPORT. Older TR-005 is still queued; a plain import-all now overwrites the urgent fix.
- Action: Import TR-005 only as preliminary (STMS: import with "preliminary" option) and then re-import TR-012 finally, or remove TR-005 from the SID-003 queue and re-export its remaining objects.

### [CRITICAL] Urgent-import trap: queued TR-004 will downgrade R3TR PROG ZFI_REPORT
- Check: `urgent-trap` · Transports: TR-004, TR-012
- Evidence: TR-012 was already finally imported into SID-003 out of sequence and carries the newer R3TR PROG ZFI_REPORT. Older TR-004 is still queued; a plain import-all now overwrites the urgent fix.
- Action: Import TR-004 only as preliminary (STMS: import with "preliminary" option) and then re-import TR-012 finally, or remove TR-004 from the SID-003 queue and re-export its remaining objects.

### [HIGH] Object collision in open transports: R3TR CLAS ZCL_PRICING
- Check: `collision` · Transports: TR-008, TR-015
- Evidence: R3TR CLAS ZCL_PRICING is being changed in parallel open/unreleased transports: TR-008, TR-015. Whichever releases/imports last silently wins.
- Action: Coordinate in SE10: lock the object to one TR, move objects (SE10 object list) or sequence releases explicitly before export.

### [HIGH] TR-006 queued for SID-003 with no SID-002 import evidence
- Check: `landscape-sequence` · Transports: TR-006
- Evidence: No SID-002 row in import history. Either the TR skipped SID-002 (untested in SID-003) or the history export is incomplete.
- Action: Import and verify TR-006 in SID-002 first (STMS import history, RC check), or document an approved emergency bypass in the change record.

### [HIGH] Transport of copies queued for SID-003: TR-007
- Check: `toc-to-prd` · Transports: TR-007
- Evidence: Transports of copies bypass the normal release/sequence controls and are not recorded like standard transports.
- Action: Do not import a transport of copies into SID-003 without an approved emergency procedure; create a standard TR from SID-001 instead.

### [HIGH] TR-008 queued with unreleased tasks
- Check: `unreleased-tasks` · Transports: TR-008
- Evidence: Header export says not all tasks are released; import may miss objects or fail.
- Action: In SE10, release all tasks, then the request, re-export, and refresh the queue (STMS) before importing.

### [HIGH] Customizing TR-006 targets client 200, expected 100
- Check: `wrong-client` · Transports: TR-006
- Evidence: Queue client 200 is not in the configured SID-003 client list (100). Customizing is client-dependent.
- Action: In STMS, check the target client of the queue entry; correct it or confirm the client is intentional with the functional owner.

### [MEDIUM] Missing predecessor TR-009 for R3TR PROG ZFI_REPORT
- Check: `missing-predecessor` · Transports: TR-009, TR-005, TR-004
- Evidence: TR-009 exported an earlier version of R3TR PROG ZFI_REPORT but is neither in the SID-003 queue nor in SID-003 import history. The queued version was likely tested on top of it.
- Action: Confirm in STMS whether TR-009 was imported under a different queue/client or withdrawn; if its change is still required, add it before TR-005, TR-004.

### [MEDIUM] Wildcard customizing key in TR-006: R3TR TABU T001W [100*]
- Check: `wildcard-key` · Transports: TR-006
- Evidence: Table key "100*" contains a wildcard and can overwrite rows maintained directly in SID-003.
- Action: In SE10, inspect the E071K keys; narrow to explicit keys or confirm the full-table overwrite with the functional owner.

## Object winners in queue order

| Object | Import sequence | Winner | Downgrades |
|---|---|---|---|
| R3TR CLAS ZCL_PRICING | TR-008 | TR-008 | — |
| R3TR PROG ZEMERGENCY | TR-007 | TR-007 | — |
| R3TR PROG ZFI_REPORT | TR-004 -> TR-005 | TR-005 | TR-004 overwritten by TR-005 |
| R3TR TABU T001W [100*] | TR-006 | TR-006 | — |

## Recommended import plan

| # | Batch | Transport | Mode | Reason |
|---|---|---|---|---|
| 1 | 1 | TR-005 | preliminary | preliminary so the urgent fix can be re-imported finally afterwards |
| 2 | 1 | TR-004 | preliminary | preliminary so the urgent fix can be re-imported finally afterwards |
| 3 | 1 | TR-006 | final | export-order sequence; final import |
| 4 | 2 | TR-007 | final | export-order sequence; final import |
| 5 | 2 | TR-008 | final | export-order sequence; final import |

## Checklist
- [ ] Freeze the SID-003 queue; export queue + history again immediately before import and re-run this check.
- [ ] Import batch by batch in plan order; after each batch check STMS return codes (RC 0/4 acceptable, RC>=8 stop).
- [ ] Spot-check winning object versions (SE10 object list / version management) for every object named in findings.
- [ ] Re-import any urgent TR flagged preliminary-trap finally, after the older queued TRs.
- [ ] Record actual import order, RCs and this report in the change record.

_Offline analysis of exports only. This tool never executes imports. Unofficial; not affiliated with SAP._
