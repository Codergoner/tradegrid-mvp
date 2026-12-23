# Frozen earlier versions used as baselines

These files are unmodified copies of the rule logic from two earlier versions of TradeGrid. They are used only by
`evaluation/baseline.mjs`, which runs the 50 evaluation scenarios through each version. Nothing in the application imports them.

| Folder | Version | Where the copy comes from |
|---|---|---|
| `v1-july/compliance.js` | July 2026 prototype, checklist `MY-EXPORT-2026.07.2` (9 checklist items, 6 sources) | This repository, `git show a3c4e44:shared/compliance.js` (the last commit of the prototype on GitHub) |
| `v2-october/rules.js`, `reference.js`, `shipment.js` | October 2026 rules engine, ruleset `MY-EXPORT-2026.10.1` (10 rules) | The developer's local working copy of that version (`tradegrid-agent-desk/shared/`), which was never pushed to GitHub |

To confirm the July copy is unmodified: `git show a3c4e44:shared/compliance.js | diff - evaluation/baselines/v1-july/compliance.js` prints nothing.
The October copy cannot be checked against a public commit; its SHA-256 checksums are recorded in `evaluation/baseline-results.json`.

Do not edit these files. A baseline that has been changed is no longer a baseline.
