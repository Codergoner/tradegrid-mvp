# TradeGrid completion report

Date: 2026-10-27. Scope: the "TradeGrid — Complete Product and Development Prompt" brief, applied to the `tradegrid-site` prototype.

## 0b. Release 3.1.1 (2026-12-24): submission housekeeping

No rule, source or label changed; `npm run evaluate` and `npm run evaluate:baseline` give the same outcomes as 3.1.0. The application's behaviour changed in one place, the first item below.

- **Expired sessions.** When a session ended while the application was open, pages showed "Something went wrong: Sign in to continue" with a retry button that could not work. The application now returns to the sign-in page and says the session has ended; if the user was saving or has unsaved input it stays on the page, keeps what was typed and explains how to sign in again without losing it. Checked by hand in the browser; there is no automated browser test.
- **Unused files removed.** The starter-template files left from the July prototype's hosting (`app/`, `worker/`, `db/`, `drizzle/`, `examples/`, `build/`, the Next.js, TypeScript, Drizzle and ESLint configuration, four unused images) and the prototype's stateless hosted-worker path (`server/api.js`, `server/sites-worker.js`, `vite.worker.config.js`, `scripts/preview-worker.mjs`, `shared/workspace.js`) were not reachable from the application, the tests or any script. The July prototype remains available unmodified at commit `a3c4e44` and as the frozen baseline under `evaluation/baselines/`.
- **Dependencies.** The hosting plug-in used only by that path was dropped, and development dependencies were updated within their declared ranges (`npm audit fix`); `npm audit` reported no known vulnerabilities on this date.
- **Code.** Four unused imports and one unused variable were removed after a lint pass.
- **Checked from a fresh clone.** `npm ci`, `npm test`, `npm run build`, both evaluation commands and `npm run seed` were run on a clean copy of the repository.

Tests: 108 pass (90 at release 3.1.0; the others were added by the later commits of 23 December 2026, mainly the baseline comparison and the two validation kits).

## 0a. Release 3.1.0 (2026-12-23): running it for a real company

The ruleset is unchanged. This release closes the gaps found by signing up as a new company on an empty database and asking what the person running the server would need.

- **Sign-up policy.** `TRADEGRID_REGISTRATION=invite` lets the first organisation register and then accepts invited people only; the sign-in page adapts. Default remains open.
- **No demonstration back door.** `npm run seed` refuses to run when `NODE_ENV=production`, and a production server warns at start if `@example.com` accounts exist.
- **Account recovery.** `npm run admin -- reset-password --email …` issues a one-hour, single-use token from the server, so an organisation whose only administrator forgets the password is not locked out for good.
- **Backups.** `npm run backup` writes a consistent database snapshot, the stored files and a manifest while the app runs; a test restores the snapshot and checks every document's checksum.
- **Data export.** Administrators can download everything stored for their organisation as JSON (no credentials, no other organisation's rows); the export is audited.
- **Housekeeping.** Expired sessions, reset tokens, rate-limit rows and old idempotency keys are removed at start and every six hours.
- **HTTPS.** A `Strict-Transport-Security` header is sent whenever cookies are marked `Secure`.
- **First-run help.** The dashboard tells a new company what is missing from its profile; the sign-in page and sidebar show the operator's name and support address when configured; the Plans page is hidden until payment links exist.
- **Deployment files.** `Dockerfile`, `docker-compose.yml` and a public `/api/config` endpoint. The Docker files have not been built on a Docker host.

Tests: 90 pass (10 new in `tests/operations.test.js`). Still not done: email delivery, self-service password reset, multi-factor sign-in, deletion of an organisation, a privacy notice, and an independent review of the rules by a customs agent.

## 0. Release 3.0.0 (ruleset MY-EXPORT-2026.12.1, 2026-12-23)

> Ruleset `MY-EXPORT-2026.12.2` (same date) corrects one citation: the destination import rule showed the Singapore Customs import-permit page as its legal basis for every destination. It is now shown only for Singapore; other destinations say that no official source has been reviewed. No requirement changed whether it applies. Shipments evaluated under the earlier version are flagged as out of date and offer "Re-evaluate now"; approval stays blocked until that is done.

This release widens the regulatory content from ten rules to the Malaysian export regime as a whole. Sections 1 to 7 below describe the 2.0.0 platform, which is unchanged apart from the points listed here.

**Added**
- Legal register of 62 sources (was 10), each with agency, requirement, verification status and caveats.
- 55 rules (was 10): 28 goods-licensing regimes, absolute prohibitions, the all-goods licence for Israel, export duty, special customs procedures, record keeping, end-user screening with heightened-risk destinations, dangerous goods, wood packaging, halal and health certificates, preferential and non-preferential origin for 19 agreements, export proceeds, e-invoicing, and destination rules for Singapore, the EU, the United States and China.
- The schedules of the Customs (Prohibition of Exports) Order 2023 as data (349 entries, 746 tariff codes), transcribed from the gazette and machine-checked against it, with a matcher that reports the items printing a line's tariff code.
- Per-line goods-control questions in the shipment form, shown only where the HS code suggests them; an HS code lookup and a browsable Order table on the Regulations page.
- Advisory rules (information only) that never gate submission or approval.
- A scenario evaluation (`npm run evaluate`): 50 labelled shipments, 2,750 rule decisions, confusion matrix and timing; and a generated legal register (`npm run register`).

**Corrected from the 2.0.0 content after reading the primary sources**
- Rubber gloves need a Malaysian Rubber Board licence; tobacco has no export licence category; pesticides are controlled by a letter of approval for listed pesticides; the petroleum Acts contain no export licence; the customs form for free zones and transhipment depends on the route; all goods to Israel need a MITI licence.

**Tests**: 80 automated tests pass (`npm test`), including register integrity, goods-control logic, Order matching, PDF rendering of every rule text and the scenario evaluation.

**Not done**: independent review of the rules or labels by a customs agent; name screening; duty calculation; automatic pick-up of future gazette amendments. `tradegrid-agent-desk` and `tradegrid-hybrid-intake` in the parent folder still carry the old ten-rule copy.

## 1. Audit of the prototype (Phase 1)

What the prototype actually did (code, not README):

| Area | Finding |
|---|---|
| Persistence | None on the server. `server/api.js` returned `405` for every shipment write; records lived only in React state in one browser tab, with JSON backup/import. `server/data/shipments.json` was unused. |
| Validation | Solid: shared client/server validation, decimal-safe BigInt money math, 50-line limit, precision checks. Kept and extended. |
| Rules | A fixed nine-item checklist driven by a few dropdowns on the shipment record. Status became "Ready" when the user selected "Filed / accepted" — user report and verification were the same thing. No applicability reasoning, no missing-input handling, no snapshots. |
| Evidence | Dropdown values on the shipment; no attachments, no reviewer, no timestamps, no reference numbers, no expiry. |
| Documents | Good PDFKit generator with an embedded Unicode font and glyph checking; stateless (no versions, no draft/final, no timestamps, no source revision). |
| Auth / orgs / roles / audit | None. |
| Extras | Customs worksheet (in-tab), file-name based "document validator" (mock), Stripe payment-link page. |
| Tests | 35 passing tests covering the above. |

Risks fixed: user-reported statuses presented as readiness; no server-side authority; no isolation; no history; approvals could not be invalidated because none existed.

## 2. Delivered (implemented and exercised by automated tests)

- **Transactional persistence**: SQLite via `node:sqlite` (built into Node 22.13+), SQL migrations with a `schema_migrations` table, `BEGIN IMMEDIATE` transactions around every multi-row write, WAL mode. Entities: users, organizations, memberships, invites, sessions, password_resets, company_profiles, shipments, shipment_products, ruleset_versions, requirement_evaluations, evidence_records, attachments, documents, review_decisions, audit_events, idempotency_keys, rate_limits.
- **Migration path** for prototype data (`npm run import:legacy`), mapping legacy statuses to user-reported evidence (never verified).
- **Authentication**: scrypt password hashes, HttpOnly/SameSite cookies (Secure in production), session revocation on logout/password change/deactivation, CSRF header + origin check, DB-backed rate limiting, invite codes bound to email and single-use, admin-issued single-use reset tokens.
- **Organisation isolation and roles**: every query is scoped by organisation; cross-organisation requests return 404; four roles enforced per route (`server/permissions.js`); last-administrator protection.
- **Shipments**: create/read/update/list (search, status/destination/mode/date filters, pagination)/duplicate (new identifiers, evidence and approvals reset)/archive/restore; references and invoice numbers from company preferences; optimistic concurrency via `revision`; `Idempotency-Key` replay for consequential POSTs.
- **Validation**: two levels (structural blocks saving; completeness blocks review and finalisation), per-line validation, incoterm/mode compatibility (ICC Incoterms® 2020), zero-value reasons, explicit charges/adjustments, per-line weight/package convention documented in UI and PDFs.
- **Rules engine**: `shared/rules.js`, ruleset `MY-EXPORT-2026.10.1` (10 rules), three-way applicability with reasons and missing inputs, per-rule official source with publication/effective/review dates, snapshots per material revision, explanation of changes between evaluations and ruleset versions, registered ruleset versions table.
- **Evidence**: statuses as specified; submitter/reviewer attribution with timestamps; reference numbers; issue/expiry dates (expired records block verification and approval); reviewer verify/reject/not-applicable (reason required)/reopen; attachments (content-sniffed PDF/PNG/JPEG ≤ 5 MB, private storage, safe filenames, signed 5-minute links).
- **Invalidation**: material changes (parties, consignee, products, charges, route/terms/dates/category/screening) bump `materialRevision`, return verified evidence to pending review with a note, supersede submitted/approved decisions, move approved/ready shipments back to draft and mark finalised documents as superseded. Notes and payment terms are non-material.
- **Documents**: commercial invoice, packing list, shipment summary PDFs; draft/final; versions; generated timestamp; source revision and material revision; ruleset version; Unicode font; multipage tables; page numbers; on-screen preview; individual download/inline view; ZIP document package with manifest.
- **Review**: submit (gated on completeness, finalised documents and evidence), withdraw, approve (gated on verified/not-applicable for every applicable rule, no unresolved unknowns, current evaluation), request changes with comment; decisions recorded with ruleset version and material revision.
- **Audit**: append-only `audit_events` (DB triggers refuse UPDATE/DELETE, verified by test) with actor, organisation, action, resource, metadata (secrets redacted); per-shipment activity view; organisation audit endpoint; dashboard recent activity.
- **Dashboard**: metrics derived from stored rows (total, active, drafts, missing information, awaiting review, changes requested, approved, archived), upcoming departures (30 days), outstanding actions, expiring records, recent activity.
- **Company settings** (exporter defaults, numbering prefixes, default currency/term/mode, standard notes) and **Team & access** (members, roles, deactivation, invites, reset tokens).
- **Regulatory sources page**: sources, coverage tiers, rules with inputs/evidence/limitations, ruleset versions.
- **Frontend**: React/Vite SPA with hash routing, auth screens, 6-tab shipment workspace (overview, parties & route, product lines, requirements & evidence, documents, review & history), loading/empty/error/validation states, field-level errors with entered data preserved, unsaved-changes guard, conflict recovery, status badges with symbols (not colour alone), responsive layout, keyboard-reachable controls, contextual help on export fields.
- **Security headers**: CSP, nosniff, frame-ancestors none, no-store; no secrets in the bundle.
- **Documentation**: README, `docs/API.md`, `docs/OPERATIONS.md` (deployment, backup/restore, migrations, PostgreSQL path), `docs/LIMITATIONS.md`, this report, `.env.example`.
- **Tests**: 63 automated tests (`npm test`) — model (15), rules (10), PDF/zip (6), API & security (14), end-to-end workflow (5), plus the retained prototype tests for the customs worksheet, billing links and packet classifier (13). Run time ≈ 4 s.

## 3. Mocked or simulated

- **Assistant**: static guidance library and deterministic explanations. The UI labels it "Static guidance library (no AI provider configured)". No language model is called.
- **Seed data**: entirely fictional (example.com, "(fictional)" suffixes, placeholder registration numbers, fictional references).
- **Plans page**: shows operator-configured Stripe payment links; no payment processing or entitlement exists.
- **Customs worksheet** (Tools): prototype in-tab worksheet retained for continuity; not connected to evidence or review.

## 4. Verified against official sources on 2026-10-27

Fetched and read: Royal Malaysian Customs export procedure page (K2/K8 CUSDEC, SMK permit validation, STA permits; page updated 2026-03-04); MITI Strategic Trade Act page (Strategic Items List 2025 effective 2 June 2025, ePermit STA, Form 5, catch-all, notices to 9 Oct 2026); MITI Preferential Certificate of Origin page (ePCO, Cost Analysis first, e-Form D via ASW, AWSC Certified Exporter); MAQIS Acts page (Act 728 and 2013 regulations); Singapore Customs import permit page (TradeNet, Declaring Agent, UEN, Customs Account; updated 2026-02-23); MITI copy of the Customs (Prohibition of Exports) Order 2023. ICC Incoterms® 2020 mode restrictions are standard reference material.

**Not re-verified**: destination handoff profiles for Thailand, Indonesia, Vietnam and the Philippines (carried from the September 2026 prototype worksheet and labelled as such); amendment orders to the Prohibition of Exports Order; MAQIS schedules of regulated articles; MATRADE guide URL content (used as practical guidance only).

## 5. Unverified or awaiting external access

- **Fresh installation on a clean machine** was verified in the development workspace (Node 22.23, `npm test`, seed, legacy import, PDF rendering checked with `pdftotext`). The Vite production build must run on a machine with the platform-specific bundler binaries (it runs on the author's Mac; see the delivery notes in the chat).
- **Browser end-to-end tests** are not automated; the UI was exercised manually against the API. A Playwright suite is the natural next step.
- **Load and concurrency beyond a handful of users** not measured.
- **Accessibility**: labels, roles, focus styles and non-colour status cues are implemented; a screen-reader audit has not been performed.

## 6. Deferred (explicitly out of the pilot MVP)

- PostgreSQL / object storage (documented path, not implemented).
- SSO/MFA, email delivery, self-service password reset.
- Virus scanning or quarantine of uploads.
- Live AI provider for the assistant.
- Freight-forwarder collaboration, notifications.
- Direct customs submission, permit issuance, certificates of origin, tariff/duty calculation, carrier booking, authoritative HS classification, payment processing — excluded by the brief.
- Tamper-evident (hash-chained or externally anchored) audit log.
- Full-text search; idempotency-key purge job.

## 7. Acceptance criteria check

| Criterion | Status |
|---|---|
| Create, save, reopen, edit, review a shipment | ✓ (workflow test) |
| Multiple product lines produce correct totals and document output | ✓ (model + PDF tests, 50-line pagination) |
| Invalid data rejected server-side | ✓ (api test: 422 with fields; 400/413 for malformed) |
| Unsupported or uncertain requirements clearly flagged | ✓ (unknown applicability, unsupported destination tier, chemicals rule) |
| Evidence and review decisions attributable to authorised users | ✓ (submitter/reviewer ids, role enforcement, audit) |
| Document preparation not confused with external clearance | ✓ (separate readiness states; wording "internal review", "document package approved") |
| Material changes invalidate affected approvals | ✓ (workflow test step 6) |
| Organisation data isolated | ✓ (cross-org test: 404 on every object endpoint, file access 403) |
| Documents accessible only to authorised users | ✓ (session + org scope; signed links expire) |
| Failures communicated without losing entered information | ✓ (client keeps draft on 4xx/5xx; server returns field paths) |
| Critical automated tests pass | ✓ 63/63 |
| Fresh installation works from the documented instructions | ✓ in the development workspace; build step to be confirmed on the target machine |
| Remaining limitations disclosed | ✓ (`docs/LIMITATIONS.md`) |

The application should be described as a **pilot-ready MVP** for internal document preparation and review, with the coverage and platform limitations above, not as a production-certified compliance platform.
