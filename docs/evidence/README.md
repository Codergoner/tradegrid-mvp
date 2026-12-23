# Evidence pack

Material for the CP2 final report, generated from the code so it cannot drift from the software. Start with `REPORT-MAP.md`.

| Item | File | Regenerate with |
|---|---|---|
| Map of evidence to report sections, and what is still missing | `REPORT-MAP.md` | written by hand |
| Figure 3.1, system architecture | `figures/fig-3-1-architecture.png` (`.svg` for editing) | `npm run figures` |
| Figure 3.2, shipment review workflow | `figures/fig-3-2-review-workflow.png` | `npm run figures` |
| Figure 4.1, requirements raised by each version | `figures/fig-4-1-baseline-comparison.png` | `npm run figures` |
| Comparison with the July prototype and October engine | `../BASELINE-COMPARISON.md` | `npm run evaluate:baseline` |
| Verification on 50 labelled scenarios | `../EVALUATION.md` | `npm run evaluate` |
| Screenshots of the running system (fictional data) | `screenshots/` | captured by hand from `npm run seed` data |
| Expert check: kit and scoring | `validation/expert-labelling/` | `npm run validate:expert:sheet`, `npm run validate:expert` |
| Usability test: kit and scoring | `validation/usability/` | `npm run validate:usability:pack`, `npm run validate:usability` |

The earlier engines used for the comparison are stored unmodified in `evaluation/baselines/`, with their origin recorded in the README there.

Neither validation study has been run. Their `RESULTS.md` files do not exist until real response sheets are placed in the `responses/` folders, and tests check that the scoring scripts write nothing without them.
