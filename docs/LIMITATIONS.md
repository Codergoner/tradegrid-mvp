# Supported scenarios and known limitations

TradeGrid is a preparation and record-keeping workspace. It never grants customs clearance, issues permits, certifies origin or guarantees legal compliance. This page states exactly what is and is not covered.

## Supported-scenario matrix

| Dimension | Supported | Partially supported | Unsupported / manual review |
|---|---|---|---|
| Exporting country | Malaysia only | — | Any other origin is rejected by validation |
| Destination | Singapore (import-permit rule reviewed against Singapore Customs) | 46 further destinations have a handoff profile telling the exporter what the importer will need; the EU (deforestation and carbon-border rules), the United States (FDA food) and China (GACC food) have specific rules | Every other country is recorded, `DEST-IMPORT-REQUIREMENTS` evaluates as *unknown*, and a reviewer must resolve it before approval |
| Goods | 28 licensing regimes identified from each line's HS code and the exporter's answers; every line's code is also matched against the Prohibition of Exports Order | Goods identified by description and not by code (military-pattern clothing, CITES species in finished goods, plastic and textile waste) are raised only as hints on the screening rule, or when the exporter declares them | Classification itself: TradeGrid checks HS-code syntax, not whether the code is right |
| Transport mode | Air, Sea, Land, Courier (carrier document rule and Incoterm compatibility) | — | — |
| Trade terms | All 11 Incoterms® 2020 rules; FAS/FOB/CFR/CIF restricted to sea | — | — |
| Currencies | MYR, USD, SGD, THB, IDR, VND, PHP, EUR, GBP, AUD, JPY, CNY | — | Others rejected |
| Origin | 19 agreements: the claim is checked against the destination and the proof of origin and issuer are named; non-preferential certificates of origin | Lines of non-Malaysian origin evaluate as unknown (cumulation is not assessed) | Whether the goods meet the product-specific rule of origin is not assessed |
| Strategic trade | Self-declared screening; permit evidence recorded; destinations needing heightened end-user screening are flagged | — | Classification against the Strategic Items List and screening of names against restricted end-user lists are not performed |
| Prohibited and restricted goods | The schedules of P.U.(A) 122/2023 are held as data with amendments to P.U.(A) 8/2026; each line's code is matched and the items found are listed with the document and issuing body | Six-digit codes that the Order prints at eight or ten digits are reported as depending on the full tariff code | Later amendments are not picked up automatically; 18 rows carry a transcription note where the gazette print is ambiguous |
| Documents | Commercial invoice, packing list, shipment summary (PDF, draft/final, versions, package ZIP) | — | Certificates of origin, permits, K2 forms, transport documents are **not** generated |
| Languages in PDFs | Latin scripts incl. Vietnamese (Noto Sans) | — | CJK, Arabic, Thai scripts rejected with a clear error (transliterate for the PDF) |

## What "verified" means

| State | Who sets it | Meaning |
|---|---|---|
| Information complete | Engine | Every required field has a meaningful value |
| Internal documents finalised | Operations user | Invoice and packing list PDFs locked at the current material revision |
| User-reported (filed / issued / accepted) | Operations user | What the user says happened externally; **not** checked with any authority |
| Verified | Reviewer or administrator in the same organisation | A colleague checked the record and attachments |
| Document package approved | Reviewer or administrator | Internal sign-off that the package is ready to hand to the agent/forwarder |
| Customs clearance | — | **Never represented in TradeGrid** |

## Known limitations

### Regulatory content
- The ruleset (`MY-EXPORT-2026.12.2`) was reviewed on 2026-12-23. Rules and lists change; the review date is metadata, not assurance. A responsible person should re-review before and during a pilot.
- Six sources rest on a secondary source because the official text could not be reached: the Malaysian Cocoa Board, the Malaysian Pepper Board, plant quarantine, halal certification, non-preferential certificates of origin and China's GACC registration. They are marked in the register.
- The MITI website could not be reached during the review, so Strategic Trade Act detail rests on the Act and its orders as published by the Attorney General's Chambers, not on MITI's guidance pages.
- HS indicators are a screening aid. A "specific" indicator means the Order or the Act prints that code for the regime; it does not decide the legal question, and the absence of an indicator does not mean no licence is needed.
- The evaluation has no scenario that should trigger three of the rules (Chemical Weapons Convention chemicals, heritage items and biological materials), so for those it only shows that the rule stays silent when it should. No rule has yet been checked by an export practitioner; the kit for that is in `docs/evidence/validation/`.
- The export-duty indicators come from an automated scan of the Customs Duties Order 2025 and should be spot-checked. No duty is calculated.
- The tariff codes assigned to the First Schedule (absolute prohibitions) are TradeGrid's own, because the Order prints none for those goods.
- Many items of the Order apply to one territory only, and Sabah and Sarawak often have their own authority. The Order table shows this, but the rules do not ask which territory the goods leave from.
- Quantity thresholds in the Order (for example more than 3 kg of fresh fruit per consignment) are stated in the rule but not computed from the line weights.
- Destination profiles other than Singapore are handoff notes for the importer, not a statement of the importing country's law.
- The evaluation in [EVALUATION.md](EVALUATION.md) compares the engine with labels written by the developer. It has not been checked by a customs agent or against real declarations.
- No sanctions or denied-party name screening, no licence determination, no filing with any authority.

### Platform
- **SQLite, single process.** Suitable for a pilot; not for multi-node deployment. PostgreSQL is a documented migration path, not implemented.
- **Local file storage** on the server disk with signed links; no object storage, virus scanning or quarantine. Uploads are limited to PDF/PNG/JPEG by content signature and 5 MB.
- **Local authentication only** (email + password, scrypt). No SSO, MFA or email delivery. Password resets are not self-service: an administrator issues a reset token from Team & access, and the server operator can issue one from the command line when the only administrator is locked out. Invite codes and reset tokens are passed on by hand.
- **A host without a persistent disk loses everything.** On Render's free tier, and similar hosts, local files are erased on each deploy, restart and idle spin-down. TradeGrid warns users with a "Demonstration server" notice there; it is not usable for real records until a disk is attached.
- **Someone has to run the server.** TradeGrid is not a hosted service: a company, or an operator acting for several companies, installs it, sets up HTTPS, schedules backups and answers support requests. The Docker files are provided but have not been built on a Docker host.
- **Sign-up is open by default.** Set `TRADEGRID_REGISTRATION=invite` on a company's own server, otherwise anyone who can reach it can create a separate organisation (they cannot see other organisations' data).
- **Data protection is the operator's duty.** The records hold names, email addresses and telephone numbers of staff and trading partners. TradeGrid provides organisation-scoped access, an audit log and a data export, but no privacy notice, retention schedule or deletion of an organisation is built in; an operator covered by the Personal Data Protection Act 2010 must supply those.
- **Audit log is append-only at the database level** (triggers). It is not tamper-proof against someone with write access to the database file or the server; there is no external anchoring or hash chaining.
- **Rate limiting** is per process in the database (fixed window); it is not a substitute for a WAF.
- **Search** is a simple `LIKE` over reference, invoice number and the JSON record; no full-text index.
- **Housekeeping** removes expired sessions, reset tokens and rate-limit rows, and idempotency keys older than 30 days, at start and every six hours.
- **Assistant** is static guidance plus deterministic explanations. No AI provider is integrated; adding one must keep deterministic checks authoritative and require confirmation before any data change.
- **Customs worksheet** (Tools) is the prototype's in-tab worksheet, kept for continuity. Its drafts are not stored on the server and are not part of evidence or review.
- **Plans page** is hidden until the operator configures Stripe payment links, and then shows those links only; no entitlement, webhook or payment enforcement exists.
- **Freight-forwarder collaboration**, notifications and email are not implemented.
- The browser UI has been exercised against the API through automated tests and manual checks; there is no browser-driven end-to-end test suite.

### Data conventions worth knowing
- Weights and package counts are totals **per line**; the UI and PDFs say so. Shared packages must be counted on one line.
- Monetary line totals round half-up to 2 decimals per line before summing (so 50 lines of 2.5 × 19.99 total 2,499.00, not 2,498.75).
- Non-material edits (notes, payment terms) do not invalidate approvals; everything else does.
