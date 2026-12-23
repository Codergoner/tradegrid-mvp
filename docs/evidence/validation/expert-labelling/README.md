# Expert check of the rules engine

An export practitioner marks which requirements 25 fictional shipments need, without seeing TradeGrid's answers. The script then compares their sheet with the engine.

## Files

| File | For | What it is |
|---|---|---|
| `INSTRUCTIONS-FOR-EXPERT.md` | the expert | How to fill in the sheet |
| `scenario-cards.md` | the expert | The 25 shipments, S01 to S25 |
| `labelling-sheet.csv` | the expert | The sheet to fill in; opens in Excel, Numbers or Google Sheets |
| `sheet-manifest.json` | the script | Which shipments and requirements the sheet covers, and the ruleset version |
| `responses/` | you | Put returned sheets here as `E1.csv`, `E2.csv`, … (not committed to git) |
| `RESULTS.md`, `results.json` | the report | Written by `npm run validate:expert` once a sheet is returned |

## Steps

1. Read `../README.md` first: ethics approval and consent come before any data.
2. Send the expert three files: the instructions, the scenario cards and the sheet. Do **not** send anything else from this repository, and do not show them the application first. The point is an independent answer.
3. When the sheet comes back, save it as CSV into `responses/` under the expert's code, for example `responses/E1.csv`.
4. Run `npm run validate:expert`. It prints the report and writes `RESULTS.md`.
5. Go through the disagreement list with the expert if they are willing. That conversation is usually the most valuable finding: record whether each difference was an engine error, a missing rule, or something the card did not say.

## What the report contains

- Agreement between the expert and the engine on the 45 shipment-specific requirements across 25 shipments, with Cohen's kappa. Kappa is reported because most cells are "not needed", which makes raw percentage agreement look better than it is.
- Of the requirements the expert says are needed, the share the engine raised (sensitivity); of those the engine raised, the share the expert agrees with (precision). Each has an interval from resampling shipments, since answers within one shipment are not independent.
- The ten requirements that apply to every export, asked once in the EVERY column.
- The same comparison for the two earlier versions of the engine, which shows whether the improvement in `docs/BASELINE-COMPARISON.md` holds against someone else's judgement.
- If two or more experts respond, how far they agree with each other. Where experts disagree among themselves, no software could match both.
- Requirements the expert wrote in that the engine does not have.

"Not sure" answers are counted as "needed" in the main figures, since the engine's "unknown" also demands action; a second set of figures leaves them out.

## Known gaps in the sheet

- The 25 shipments were chosen to exercise as many requirements as possible, not at random. Agreement on them says nothing about how often each requirement arises in real trade.
- Seven requirements have no shipment on the sheet that should trigger them; `sheet-manifest.json` lists them under `notExercised`. For those the check can only show that the engine stays silent when it should. Three of them (Chemical Weapons Convention chemicals, heritage items and biological materials) have no triggering shipment anywhere in the 50-scenario evaluation either, which is a gap in the evaluation itself.
- The cards give the exporter's own statements. An expert may reasonably assume facts the card does not state.

To cover all 48 usable scenarios instead of 25, run `node evaluation/validation/expert.mjs sheet --all`. Expect it to take an expert roughly twice as long.
