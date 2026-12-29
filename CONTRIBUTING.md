# Contributing

Thanks for helping BASIS teams avoid production downgrades.

## Ground rules
- Fictional data only. Never commit real customer exports, SIDs, transport numbers, usernames or descriptions.
- Offline only: no SAP connections, RFC, GUI automation or import execution. This tool analyses exports.
- Honest verdicts: missing evidence is a warning/UNKNOWN, never silently OK.

## Add a check (good first issue shape)
1. Add the rule in `src/analyze.ts` with a stable `check` id, severity, evidence and the exact STMS/SE10 action.
2. Add a fixture case in `test/guard.test.mjs` proving it fires, and one proving it does not false-positive.
3. Document it in the README checks table.
4. `npm test` must pass on Node 20/22/24.

## Develop
```bash
npm install
npm test
node dist/cli.js analyze examples/sample-exports --fail-on never
```
