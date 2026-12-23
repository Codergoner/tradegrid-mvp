# Usability test: facilitator guide

One participant at a time, about 30 to 40 minutes. You read the tasks out, watch, time, and say as little as possible.

## Files

| File | For | What it is |
|---|---|---|
| `TASK-CARD.md` | the participant | The fictional order they will record. Print it or show it on a second screen. |
| `QUESTIONNAIRE.md` | the participant | Background questions and the rating scales, filled in at the end |
| `FACILITATOR-KEY.md` | you only | The eight tasks, the words to read out, and the correct answers |
| `results-template.csv` | you | One row per participant; copy it into `responses/` and fill it in |
| `RESULTS.md` | the report | Written by `npm run validate:usability` |

The answer key is generated from the rules engine by `npm run validate:usability:pack`, and `tests/validation-usability.test.js` performs all eight tasks against the application, so the key matches what participants will see. Regenerate it if the rules change before the sessions.

## Before the session

1. Ethics approval and consent first: see `../README.md`.
2. Use a laptop with a normal-sized screen. Start TradeGrid on it (`npm run build`, then `npm start`) rather than using the public demonstration site, which erases its data when it restarts.
3. Create a fresh organisation for each participant from the sign-up page, with a throwaway email such as `p3@example.com`, and leave them signed in on the dashboard. A fresh organisation means nobody sees another participant's shipment.
4. Have a stopwatch, the answer key and a copy of the results template in front of you.
5. Run the whole script once yourself, and once with a friend as a pilot. Do not count the pilot in the results.

## What to say at the start

> "Thank you for helping. I am testing this software, not you. Nothing you do is wrong, and if something is confusing, that is exactly what I need to find out. I will read out eight short tasks. Please say what you are thinking as you go. I can't help during a task, but I can repeat it. Tell me when you think you have finished each one, or if you want to give up and move on. Everything on the task card is made up."

Ask the three "About you" questions from the questionnaire, then give them the task card.

## During each task

- Read the task exactly as written in the key. Start the stopwatch when you finish reading; stop it when they say they are done or give up.
- Do not point, hint or explain. If they ask for help, say "What would you do if I were not here?" If they are stuck for about three minutes, give **one** neutral prompt ("Is there another part of the screen you could try?") and mark the task **P**. If they are still stuck, say "Let's move on" and mark it **N**.
- Mark **Y** only if they finished correctly with no prompt. Check their answer against the key.
- Straight after each task ask: "Overall, how easy or difficult was that, from 1, very difficult, to 7, very easy?" Write the number down.
- Note where they hesitated, what they clicked first, and anything they said. These notes are often more useful than the numbers.

If a task fails in a way that blocks the next one (for example the shipment was never saved in Task 1), fix it for them, say so, and carry on. The failed task stays **N**.

## After the tasks

Hand over the questionnaire for the ten standard statements and the three extra ones. Do not discuss the software until they have finished it. Then ask the three open questions and write down what they say.

## Recording results

Copy `results-template.csv` to `responses/session-1.csv` (any name ending in `.csv`) and add one row per participant:

| Column | What to enter |
|---|---|
| `participant` | Code only, such as P3 |
| `role`, `years_in_export_work` | From the questionnaire |
| `t1_done` … `t8_done` | Y, P or N |
| `t1_seconds` … | Seconds on the stopwatch |
| `t1_ease` … | 1 to 7 |
| `sus1` … `sus10` | 1 to 5, in the order printed |
| `extra1` … `extra3` | 1 to 5, statements A to C |
| `comment` | The most important thing they said, in their words |

Then run `npm run validate:usability`.

## What the report contains

- The System Usability Scale score for each participant and the group mean with a 95% interval. The scale is Brooke's (1996) ten statements, used unchanged.
- For each task: how many completed it unaided, with an adjusted-Wald interval; the median time of those who did; and the mean ease rating.
- The three extra statements. The third ("I would act on this checklist without confirming it…") is a check on over-trust: a high score there is a warning, not a success.

## Limits to state in the report

- Who the participants were. Results from classmates do not generalise to export staff.
- The tasks use one shipment. They cover the main path, not everything the system does.
- You built the software and ran the sessions, so participants may have been kinder than they would be to a stranger. Say so.
