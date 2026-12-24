# Report map: CP2 final report

Where the evidence for each section of the Sunway CP2 Final Report template already exists in this repository, and what is still missing. It is a map, not a draft: **the report's words must be your own.** The template's declaration says so, and the similarity limit is under 20%.

Every number below comes from a generated file. Copy numbers from those files, not from this page, in case they have been regenerated since.

## Where the project stands

| | Status |
|---|---|
| Software | Built, tested (run `npm test`), deployed as a demonstration |
| Verification against the author's own labels | Done: `docs/EVALUATION.md` |
| Comparison with the two earlier versions | Done: `docs/BASELINE-COMPARISON.md` |
| Figures 3.1, 3.2, 4.1 and screenshots | Done: `figures/`, `screenshots/` |
| Validation by an export practitioner | **Not done.** Kit ready in `validation/expert-labelling/` |
| Usability test with users | **Not done.** Kit ready in `validation/usability/` |
| Literature review (≥ 10 peer-reviewed sources) | **Not started.** Nothing in this repository can supply it |
| CP1 objectives and changes since the proposal | **Unknown to this repository.** Only you have the CP1 proposal |
| Report text | **Not started** |

The report is marked out of 50: Abstract 5, Introduction 5, Literature Review 10, Methodology 10, Results and Discussion 10, Conclusion 5, References 5. Half the marks sit in chapters 2 to 4, and chapter 2 depends entirely on reading that has not been done yet.

## Chapter 1: Introduction (5 marks)

| Section | The template asks for | What exists | What you must supply |
|---|---|---|---|
| 1.1 Background (≥ 600 words) | Broad domain narrowing to the problem; 4 to 6 sources cited in this subsection alone | The scope of Malaysian export regulation is visible in `docs/LEGAL-REGISTER.md` (62 sources, 53 agencies and permit issuers) | Cited background on SME exporters and compliance burden. See the search themes under Chapter 2 |
| 1.2 Problem statement | A specific, evidenced problem | The baseline comparison quantifies one form of it: a generic checklist raised 34.5% of the requirements that applied across 50 shipments | A source showing the problem exists outside this project |
| 1.3 Research objectives | Numbered, measurable objectives | None recorded here | Your CP1 objectives, word for word, and any you changed, with the reason |
| 1.4 Scope and limitations | What is in and out | `docs/LIMITATIONS.md` (supported-scenario matrix and known limitations) | Selection and wording |
| 1.5 Significance | Who benefits; contribution to your discipline; any link to the UN Sustainable Development Goals | — | Yours |

## Chapter 2: Literature review (10 marks, ≥ 1,200 words)

Nothing here can be generated from the repository. The template expects at least ten peer-reviewed sources (15 to 20 for full marks on references), a comparison table (Table 2.1), a stated research gap, and in 2.1 the databases you searched. It recommends IEEE Xplore, Scopus, ACM Digital Library, SpringerLink and Google Scholar.

Search themes that match what the system actually does:

| Theme (a 2.2.x subsection each) | Search strings to start from |
|---|---|
| Rule-based representation of regulations ("rules as code") | `"rules as code"`, `legal knowledge-based system`, `computable regulation`, `regulatory compliance checking rule-based`, `legislation as logic program` |
| Trade facilitation and customs digitalisation | `national single window evaluation`, `trade facilitation SME`, `customs compliance SMEs developing countries`, `paperless trade ASEAN`, `export documentation burden` |
| Compliance decision support and its evaluation | `compliance decision support system evaluation`, `expert system validation domain expert`, `HS code classification` |
| Usability of business and government web systems | `System Usability Scale e-government`, `usability evaluation SME information system` |

For Table 2.1, record for each paper: authors and year, problem addressed, method, data or evaluation, main result, limitation, and how TradeGrid differs. The research gap in 2.4 should follow from the last two columns.

Papers behind the methods the evaluation scripts use. Find and read each before citing; the details below are from memory and have not been checked against the originals.

| Method used in this repository | Usual citation |
|---|---|
| System Usability Scale | Brooke (1996), "SUS: A quick and dirty usability scale", in *Usability Evaluation in Industry* |
| Adjective ratings for SUS scores | Bangor, Kortum and Miller (2009), *Journal of Usability Studies* 4(3) |
| Adjusted-Wald interval for completion rates | Agresti and Coull (1998), *The American Statistician* 52(2); applied to usability in Sauro and Lewis, *Quantifying the User Experience* |
| Cohen's kappa | Cohen (1960), *Educational and Psychological Measurement* 20(1) |
| Bootstrap intervals | Efron (1979), *The Annals of Statistics* 7(1) |
| An early statute encoded as rules | Sergot et al. (1986), "The British Nationality Act as a logic program", *Communications of the ACM* 29(5) |

Legal sources (Acts, orders, agency pages) are listed with URLs in `docs/LEGAL-REGISTER.md`. They belong in the reference list but do not count towards the ten peer-reviewed sources.

## Chapter 3: Methodology (10 marks, ≥ 800 words)

| Section | The template asks for | What exists |
|---|---|---|
| 3.1 System overview | **Figure 3.1, architecture diagram (compulsory)** | `figures/fig-3-1-architecture.png`. Also `figures/fig-3-2-review-workflow.png` for the shipment-to-approval process. Both are drawn by `scripts/make-diagrams.mjs`, which reads the counts from the code |
| 3.2 Data / input description | What goes in | Shipment record: `shared/shipment.js`. Rules and sources: `shared/rules.js`, `shared/sources.js`, `docs/LEGAL-REGISTER.md`. Evaluation scenarios: `evaluation/scenarios.js` (50 shipments, 2,750 labelled decisions) |
| 3.3 Methodological approach | How it works and why | Three-outcome rule evaluation (applies, not applicable, unknown), evidence records, review gate, invalidation after a material change: `README.md`, `docs/COMPLETION-REPORT.md`, `docs/API.md` |
| 3.4 Tools and technologies | **Table 3.1**, every tool justified by a capability requirement or benchmark; "popular" is explicitly not accepted | Facts in the table below; the justification is yours |
| 3.5 Evaluation criteria | Metrics and how they are computed | Defined in `docs/EVALUATION.md` ("What this measures"), `docs/BASELINE-COMPARISON.md` ("How credit is given"), `validation/expert-labelling/README.md` and `validation/usability/FACILITATOR-GUIDE.md` |

Facts for Table 3.1 (versions are in `package.json` and `.node-version`):

| Tool | Version | Used for | Facts relevant to a justification |
|---|---|---|---|
| Node.js | 24 (needs ≥ 22.13) | Server runtime, test runner | Built-in SQLite driver and test runner, so no native add-ons or test framework to install |
| Express | 5 | HTTP API (46 routes) | — |
| SQLite (`node:sqlite`) | bundled with Node | Storage (18 tables) | Single file, no database server; suits a single-company installation; limits concurrent writers |
| React | 19 | Browser interface | — |
| Vite | 8 | Build tool | — |
| PDFKit | 0.16 | Commercial invoice, packing list, summary PDFs | Runs on the server, no browser needed |
| Render | free tier | Public demonstration | Storage is erased on restart; see `docs/OPERATIONS.md` |
| Git, GitHub | — | Version control | The public history has 25 commits on two dates: 21 on 15 July 2026 and 4 on 23 December 2026. It does not show day-to-day progress; your logbook or supervisor meetings must |

The rules engine is shared code: the same `shared/rules.js` runs on the server and in the browser's HS-code lookup.

## Chapter 4: Results and discussion (10 marks)

| Section | The template asks for | What exists | Missing |
|---|---|---|---|
| 4.1 Experimental setup | Environment and procedure | Test harness `tests/helpers.js`; evaluation runner `evaluation/run.mjs`; commands in `README.md` | The machine you ran it on |
| 4.2 Results | **Figure 4.1** and **Table 4.1** (results against objectives) | `figures/fig-4-1-baseline-comparison.png`; tables in `docs/BASELINE-COMPARISON.md` and `docs/EVALUATION.md`; `screenshots/` | Table 4.1 needs your objectives. Use the inventory below to fill its evidence column |
| 4.3 Discussion | Interpretation, and **Table 4.2** comparison with previous research | The "this work" row: figures below | Every other row comes from your literature review |
| 4.4 Verification and validation | Both, kept distinct | Verification: the test suite and the 50-scenario evaluation. Validation: kits only | **Run the two studies**, or state plainly that validation was not carried out |
| 4.5 Limitations | Honest limits | List below; `docs/LIMITATIONS.md` | — |

Headline figures (ruleset `MY-EXPORT-2026.12.2`):

- Current engine against its labels: 2,750 of 2,750 decisions, 50 of 50 scenarios. This is verification. The same person wrote the rules and the labels, so it shows the engine implements its specification, not that the specification is right.
- Requirements that should be raised and were: July prototype 219 of 635 (34.5%), October engine 325 of 635 (51.2%), current engine 635 of 635.
- On shipment-specific requirements alone: 20, 25 and 135 of 135. Most of the difference between versions is here.
- Earlier versions missed requirements mainly because they had no rule for them (364 and 309 cases), not because their rules were wrong.
- Evaluation takes well under a millisecond per shipment (`docs/EVALUATION.md`).

Evidence inventory for Table 4.1. Match each of your objectives to the rows that support it:

| Capability | Evidence |
|---|---|
| Records a shipment and validates it | `tests/model.test.js`, `tests/api.test.js`; `screenshots/01-dashboard.jpg` |
| Decides which requirements apply, with a reason and a legal source | `docs/EVALUATION.md`; `tests/rules.test.js`; `screenshots/02…` and `03…` |
| Never treats missing information as a pass | Scenario 50 in `docs/EVALUATION.md`; `screenshots/08-unknown-destination-no-source.jpg` |
| Improves on the earlier versions | `docs/BASELINE-COMPARISON.md`; Figure 4.1 |
| Produces export documents | `tests/pdf.test.js`; `screenshots/04-documents-commercial-invoice.jpg` |
| Evidence, internal review and audit trail | `tests/workflow.test.js`; `screenshots/05-internal-review-and-audit-history.jpg` |
| Traceable legal register | `docs/LEGAL-REGISTER.md`; `screenshots/06-legal-register.jpg`, `07-hs-code-lookup.jpg` |
| Roles, organisations, security controls | `tests/api.test.js`, `tests/operations.test.js`; `docs/OPERATIONS.md` |
| Usable by the intended users | **No evidence until the usability test is run** |
| Agrees with practitioners | **No evidence until the expert check is run** |

Limitations to consider for 4.5:

1. No independent validation yet. All correctness figures rest on labels written by the developer.
2. The 50 scenarios were written to exercise the rules, and 49 of them target goods-, destination- or claim-specific rules that the earlier versions mostly lacked. They are not a sample of real trade, so the percentages describe a test set, not accuracy in use, and the gap between versions would be smaller on ordinary manufactured goods.
3. Three rules (Chemical Weapons Convention chemicals, heritage items, biological materials) have no scenario that should trigger them.
4. Licensing regimes are identified from HS-code indicators and the exporter's answers. An HS code is an indicator, not a legal determination.
5. Each source in the legal register states how it was checked. Some were confirmed only through secondary sources, and none has been reviewed by a customs agent or lawyer.
6. Only Singapore's import requirements were checked against the destination's own customs authority. Other destinations carry handoff profiles or are marked unsupported.
7. Nothing is submitted to any authority. Evidence states are what the user reports.
8. The baseline comparison credits each version only for requirements its own output names; the mapping is a judgement, documented in `docs/BASELINE-COMPARISON.md` with a sensitivity check.
9. The ruleset is dated 23 December 2026. Regulations change and nothing updates it automatically.
10. The public demonstration erases its data on restart. See `docs/OPERATIONS.md` for what a real installation needs.

## Chapter 5: Conclusion and future work (5 marks)

Yours to write. Unfinished items recorded in the repository that could inform future work: independent rule review, email delivery and password reset, multi-factor sign-in (`docs/COMPLETION-REPORT.md`); persistent hosting (`docs/OPERATIONS.md`); destinations beyond Singapore (`docs/LIMITATIONS.md`).

## Changes from the CP1 proposal

The template asks you to note these. The repository shows how the system changed; compare this with what CP1 promised.

| Version | Date | What it was |
|---|---|---|
| `MY-EXPORT-2026.07.2` | July 2026 | Prototype: a checklist of nine fixed items. First commit 15 July 2026 |
| `MY-EXPORT-2026.10.1` | October 2026 | Ten rules with three outcomes, per-rule evidence, review workflow. Kept on this laptop, not published |
| `MY-EXPORT-2026.12.1` / `.12.2` | December 2026 | 55 rules, 62 sources, legal register, HS-code lookup, 47 destination profiles; `.12.2` corrects one citation |

## Use of AI assistance

State this accurately in the report and check Sunway's and your supervisor's rules on AI tools before you submit. The facts:

- From release 3.0.0 onward, code, the legal register, tests, the evaluation, this evidence pack and the documentation under `docs/` were produced with an AI coding assistant (Claude Code) working under your direction. The commits from 23 December 2026 onwards carry a `Co-Authored-By: Claude` line in the public history, so this is visible to anyone who looks.
- This repository does not record how the July prototype or the October version were written. You know; say so accurately.
- Legal sources were located and read by the assistant and recorded with their verification status. No human with legal or customs training has reviewed them.
- Any AI assistance with the report text is to be declared in the report itself. This file and the other documents under `docs/` are project documentation; copying them into the report would count towards similarity and would not be your own writing.

## Format rules from the template

Times New Roman or Arial, used consistently; 1.5 line spacing (single inside tables); each chapter starts on a new page; figures and tables numbered by chapter (Figure 3.1, Table 4.1); IEEE or APA referencing, declared on the cover and used consistently, with every reference cited in the text; similarity below 20% as checked by Turnitin. Read the template itself for font sizes and margins.

## What only you can do

1. Send your supervisor two questions: is ethics approval needed for the two studies, and what must be declared about AI assistance.
2. Find your CP1 proposal and copy its objectives into 1.3.
3. Do the reading for chapter 2. This is the largest piece of remaining work.
4. Recruit one export practitioner and five or more test users, run the studies, and run the two `npm run validate:…` commands.
5. Write the report.
