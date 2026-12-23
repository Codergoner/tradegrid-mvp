# Validation studies

Two studies that only people outside the project can supply. Everything needed to run them is here; **no results exist yet**, and none may be written by hand. The scoring scripts refuse to produce a results file until real response files are present.

| Study | Question it answers | Who is needed | Time per person | Folder |
|---|---|---|---|---|
| Expert check | Does the engine raise the same requirements a practitioner would? | 1 to 3 people who handle Malaysian export paperwork: customs agent, freight forwarder, export executive | 60 to 90 minutes | `expert-labelling/` |
| Usability test | Can someone who has never seen TradeGrid complete the main tasks, and how do they rate it? | 5 to 8 people; at least some who work with shipments | 30 to 40 minutes | `usability/` |

Why both: the 50-scenario evaluation in `docs/EVALUATION.md` only shows that the engine does what its author specified. The expert check is the first independent look at whether that specification is right. The usability test covers the other half of the project's claim, that an SME employee can use it.

## Before recruiting anyone

1. **Ask your supervisor whether ethics approval is needed.** Both studies collect opinions from people. Many universities require approval, or a written exemption, before any data is collected, and data collected without it may be unusable in the report. This has not been checked for Sunway; it is the first thing to settle.
2. Give each person `PARTICIPANT-INFORMATION-AND-CONSENT.md` and keep the signed copy yourself. Signed forms are personal data: do not put them in this repository.
3. Give each person a code (E1, E2 for experts; P1, P2 for usability participants). Keep the list linking codes to names somewhere private, separate from the results.

## Where answers go

Returned sheets go in each study's `responses/` folder. That folder is excluded from git (see `.gitignore`) so raw answers are not published by accident. The generated `RESULTS.md` files contain only codes and totals and are meant to be committed.

## Commands

```bash
npm run validate:expert:sheet     # regenerate the expert sheet and scenario cards
npm run validate:expert           # score returned expert sheets -> expert-labelling/RESULTS.md
npm run validate:usability:pack   # regenerate the task card, answer key and questionnaire
npm run validate:usability        # score usability results -> usability/RESULTS.md
```

Regenerate a pack only before handing it out. A sheet that is already with an expert must be scored against the manifest it was generated with.

## Reporting the results honestly

- State the number of people, how they were recruited, and their roles. A classmate is not an export practitioner; say which each person was.
- One expert gives an opinion, not ground truth. Where the expert and the engine differ, read the disagreement list: sometimes the engine is wrong, sometimes the scenario card left out something the expert assumed. Report both kinds.
- With fewer than about five usability participants, report what happened to each person rather than averages.
- If a study was not run, say so in section 4.5 of the report. An unrun study described as planned work is acceptable; an invented one is academic misconduct.
