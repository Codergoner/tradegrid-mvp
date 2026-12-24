# TradeGrid

TradeGrid is an export-documentation and compliance-workflow workspace for Malaysian SME exporters. One structured shipment record powers commercial invoices, packing lists, a shipment summary, a versioned rules-based requirements checklist, evidence records, an internal review workflow and an append-only audit trail.

**Status: ready for a supervised pilot with a real company, not a production-certified compliance platform.** TradeGrid assists with preparation and record-keeping. It does not submit customs declarations, issue permits, certify origin, calculate duties or guarantee legal compliance. See [docs/LIMITATIONS.md](docs/LIMITATIONS.md) and [docs/COMPLETION-REPORT.md](docs/COMPLETION-REPORT.md) before relying on it.

A demonstration instance runs at <https://tradegrid-mvp.onrender.com>. It is on a free host that erases all data whenever it restarts, so create an account there only to look around.

## What it does

Workflow: **Create shipment → enter products → evaluate requirements → prepare documents → record supporting evidence → internal review → export document package**

- **Shipments** with exporter, buyer, consignee, route, trade term (Incoterms® 2020, mode-compatibility checked), currency, dates, ports, category, screening answers, up to 50 product lines, explicit charges/adjustments and zero-value reasons. Drafts can be saved incomplete; required fields only block review and finalisation.
- **Validation** on the client and, authoritatively, on the server: decimal-safe money (scaled integers, half-up per line), finite/range checks, integer package counts, gross ≥ net, arrival ≥ departure, HS-code *syntax* (not classification), unsupported values rejected, field-level errors with entered data preserved.
- **Rules engine** (`shared/rules.js`, ruleset `MY-EXPORT-2026.12.2`, reviewed 2026-12-23): 55 deterministic rules (50 Malaysian, 5 destination) with three-way applicability (*applies / not applicable / unknown*), required inputs, evidence expectations, severity, source, review dates, notes and limitations. Unknown never counts as a pass. Snapshots are stored per material revision; changes between evaluations are explained.
- **Legal register** (`shared/sources.js`): 62 Acts, orders and official procedures across customs, strategic trade, commodity boards, plants and animals, health products, environment, minerals, heritage, transport, origin and finance, each with the responsible agency, what it requires of an exporter, how it was checked (official text or secondary source) and what was not confirmed. See [docs/LEGAL-REGISTER.md](docs/LEGAL-REGISTER.md).
- **Goods controls** (`shared/controls.js`): 28 licensing regimes (palm oil, rubber and gloves, timber, cocoa, pepper, pineapple, kenaf, rice, controlled supplies, animal products, fish, fresh produce, CITES, medicines and cosmetics, precursors and mercury, medical devices, pesticides, chemical weapons chemicals, scheduled waste, scrap, HCFC/HFC gases, radioactive material, arms, rough diamonds, minerals, heritage, biological resources, excise goods). Each product line's HS code is checked against indicators: a specific code makes the rule apply, a possible code makes it unknown until the exporter answers, and an answer that contradicts a specific code goes to a reviewer.
- **Customs (Prohibition of Exports) Order 2023** held as data (`shared/prohibition-order.js`: 349 entries, 746 tariff codes, amending orders to P.U.(A) 8/2026 applied). Every line's tariff code is matched against the Order, and the items that print it are shown with the licence needed and the body that issues it.
- **Trade agreements** (`shared/fta.js`): 19 agreements with partners, proof of origin and issuer; a preferential claim is checked against the destination. **Destination profiles** for 47 countries, with specific rules for Singapore import permits, EU deforestation and carbon-border rules, US FDA food and China GACC food registration.
- **HS code lookup** on the Regulations page: enter a tariff code and destination to see the rules and Order items it points to before creating a shipment.
- **Evidence and readiness** kept separate: information completeness → internal document preparation → user-reported external filing/issuance → reviewer-verified evidence. Statuses: not assessed, information missing, action required, evidence uploaded, pending review, verified, rejected, not applicable (with reason). Submitter, reviewer, timestamps, reference numbers, expiry dates, comments and private attachments are recorded. Material changes invalidate verifications and approvals.
- **Documents**: PDF commercial invoice, packing list and shipment summary with draft/final states, version numbers, generation timestamp, source revision, Unicode font, multipage tables and page numbers; on-screen preview; document package (ZIP with manifest). Nothing is styled as an official permit or certificate.
- **Review**: submit for internal review → reviewer verifies evidence, approves the *document package* or requests changes. Status wording is "Ready for internal review" / "Document package approved", never "cleared".
- **Multi-user**: local email+password accounts (scrypt), HttpOnly sessions, CSRF defence, organisations, roles (administrator, operations, reviewer, read-only) enforced server-side on every request, organisation-scoped data, invites, admin-issued password resets, rate limiting, request-size limits, idempotency keys, optimistic concurrency.
- **Persistence**: SQLite through Node's built-in `node:sqlite` with SQL migrations, transactions, private file storage with content sniffing and short-lived signed download links, append-only audit events (database triggers refuse update/delete).
- **Guidance assistant**: static, reviewed guidance plus deterministic explanations of why each rule applies and what is outstanding, with citations and source review dates. No AI provider is configured and the UI says so.

## Quick start

Requires **Node.js 22.13 or newer** (uses the built-in SQLite module; a `ExperimentalWarning` about SQLite is expected on Node 22).

```bash
npm install
cp .env.example .env            # set TRADEGRID_LINK_SECRET (any long random string)
npm run seed                    # fictional organisation, four users, five shipments
npm run dev                     # API on http://localhost:3001, UI on http://localhost:5173
```

Sign in with `admin@example.com`, `ops@example.com`, `reviewer@example.com` or `viewer@example.com` and the password `tradegrid-demo-2026` (seed data only; all names, companies and references are fictional).

Production-style run:

```bash
npm run build && NODE_ENV=production npm start   # serves dist/ and the API on PORT (default 3001)
```

Tests: `npm test` runs 108 automated tests (data model and arithmetic, rules and register, API and security, workflow, operations, PDF, baseline comparison, validation instruments) in a few seconds. PDF text assertions are stronger when `pdftotext` is on PATH. In a copy without git history (a source archive, not a clone) one test is skipped: it compares the frozen July baseline with the commit it came from.

Import prototype data (`server/data/shipments.json` or a `tradegrid-workspace-v1` backup) into an organisation:

```bash
npm run import:legacy -- --file server/data/shipments.json --user ops@example.com
```

## Reproducing the evaluation

Every figure in [docs/EVALUATION.md](docs/EVALUATION.md) and [docs/BASELINE-COMPARISON.md](docs/BASELINE-COMPARISON.md) comes from these commands. They need no database, no network and no seed data.

```bash
npm test                    # 108 tests; includes the scenario regression and the baseline check
npm run evaluate            # 50 labelled shipments x 55 rules = 2,750 decisions; rewrites docs/EVALUATION.md
npm run evaluate:baseline   # the same shipments through the July prototype and the October engine
npm run register            # regenerates docs/LEGAL-REGISTER.md from shared/sources.js and shared/rules.js
```

Expected: the current engine returns the labelled outcome for 2,750 of 2,750 decisions; the July prototype raises 219 and the October engine 325 of the 635 requirements the labels expect. Only the timing lines change between runs. The labels were written by the developer, so this shows that the engine does what was specified, not that the specification is legally correct; [docs/evidence/](docs/evidence/README.md) holds the kits for an independent check, which has not been run.

## Running it for a real company

The seed data is for demonstrations. For real use, start from an empty database:

1. **Host it.** Any machine with Node.js 22.13+ and a persistent disk, behind HTTPS. A free Render service runs it but erases all data on every restart, so that is for demonstration only (the app says so on screen). `docker compose up -d --build` builds and runs it with its data in a volume; [docs/OPERATIONS.md](docs/OPERATIONS.md) has the systemd and reverse-proxy steps.
2. **Configure it** in `.env`: a long random `TRADEGRID_LINK_SECRET`, `NODE_ENV=production`, `TRADEGRID_REGISTRATION=invite` if the server is for one company, and `TRADEGRID_OPERATOR_NAME` / `TRADEGRID_SUPPORT_EMAIL` so users know who to ask.
3. **Create the company.** Open the site, choose *Create an account*, and register: the first person becomes the administrator. Fill in **Company settings** once, then invite colleagues from **Team & access** as operations, reviewer or read-only users.
4. **Keep it safe.** Schedule `npm run backup -- --out /backups` daily and copy the result off the server. `npm run admin -- reset-password --email …` recovers a locked-out administrator; `npm run admin -- accounts` lists who has access.
5. **Let the company leave with its data.** Administrators can download everything stored for their organisation from **Company settings → Download organisation data**.

Before a company relies on the checklist, have a customs agent or other qualified person review the rules that apply to its goods: the ruleset is a careful reading of the published law, not legal advice (see [docs/LIMITATIONS.md](docs/LIMITATIONS.md)).

## Project layout

```
server/            Express app (app.js), entry (index.js), auth, permissions, audit, storage, PDF, zip, seed, legacy import,
                   operator maintenance (maintenance.js) and command line (admin.js)
server/db/         node:sqlite wrapper and SQL migrations
server/services/   shipments (revisions, evaluation, evidence, review) and documents (versions, package)
shared/            Code that runs in both browser and server: shipment model, validation and money math (shipment.js),
                   rules engine (rules.js, rule-logic.js), legal register (sources.js), goods controls (controls.js),
                   Prohibition of Exports Order data and matcher, trade agreements (fta.js), destination profiles, guidance
src/               React UI (pages/, components/), api client, styles
tests/             node:test suites (model, rules, ruleset, pdf, api/security, workflow, operations, baseline, validation kits)
evaluation/        50 labelled scenarios (scenarios.js), the evaluation and baseline runners, frozen copies of the two
                   earlier versions (baselines/), and the expert-check and usability-test kits (validation/)
scripts/           Generators for the legal register and the diagrams
docs/              API, operations/deployment, legal register, evaluation, baseline comparison, limitations, completion report,
                   and the evidence pack (evidence/: figures, screenshots, validation kits)
assets/fonts/      Noto Sans (OFL) embedded in PDFs
```

The server needs no build step and no external service: `server/` and `shared/` run as written on Node.js, and `npm run build` only bundles the browser application into `dist/`.

## Roles

| Permission | admin | operations | reviewer | readonly |
|---|---|---|---|---|
| View shipments, documents, history | ✓ | ✓ | ✓ | ✓ |
| Create / edit / duplicate / archive shipments, record evidence, generate & finalise documents, submit for review | ✓ | ✓ | | |
| Verify / reject evidence, mark not applicable, approve or request changes | ✓ | | ✓ | |
| Company settings, members, invites, password resets | ✓ | | | |

## Documentation

- [docs/LEGAL-REGISTER.md](docs/LEGAL-REGISTER.md) — every source, rule, goods-control indicator, Order item, agreement and destination (generated: `npm run register`)
- [docs/EVALUATION.md](docs/EVALUATION.md) — 50 labelled scenarios, confusion matrix, timing and the basis for each label (generated: `npm run evaluate`)
- [docs/BASELINE-COMPARISON.md](docs/BASELINE-COMPARISON.md) — the same 50 scenarios run through the July prototype and the October engine (generated: `npm run evaluate:baseline`)
- [docs/evidence/](docs/evidence/README.md) — figures, screenshots, and the kits for an expert check and a usability test (neither has been run yet)
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md) — supported-scenario matrix and known limitations
- [docs/API.md](docs/API.md) — endpoints, request/response examples, error format
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — configuration, deployment, backups and restore, migrations, PostgreSQL path
- [docs/COMPLETION-REPORT.md](docs/COMPLETION-REPORT.md) — what is implemented, mocked, unverified and deferred; audit findings; test results

## Regulatory scope

The ruleset covers the export side of Malaysian law: the Customs Act 1967 and its orders, the Strategic Trade Act 2010, the commodity-board Acts, quarantine, food, medicines, poisons, pesticides, environmental, mineral, heritage and wildlife law, rules of origin, export proceeds and e-invoicing. 56 of the 62 sources were read on the official site; 6 rest on a secondary source because the official text could not be reached, and are marked. Review dates record when a source was last read; they are not proof it is still current.

TradeGrid tells an exporter which regimes a shipment touches and what evidence to collect. It does not classify goods, decide whether a licence will be granted, calculate duty, screen names against sanctions lists or file anything with an authority. Always confirm the goods, tariff code, end-user, licence and importing-country requirements with the responsible authority or an appointed customs agent.
