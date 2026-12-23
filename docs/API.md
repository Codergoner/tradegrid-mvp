# TradeGrid API

Base path: `/api`. All responses are JSON unless a file is returned. Every response carries `Cache-Control: no-store`.

## Conventions

- **Authentication**: session cookie `tg_session` (HttpOnly, SameSite=Lax, Secure in production) set by `/auth/register` and `/auth/login`. Sessions last 12 hours and are revoked by `/auth/logout`, password changes and member deactivation.
- **CSRF**: every state-changing request (POST/PUT/PATCH/DELETE) must send `X-Requested-With: TradeGrid`. Cross-origin `Origin` headers are refused unless listed in `TRADEGRID_ALLOWED_ORIGINS`.
- **Authorization**: enforced per route by role (see README). Objects belonging to another organisation return `404`, never `403`, so existence is not leaked.
- **Idempotency**: `POST /shipments`, `/shipments/:id/duplicate`, `/shipments/:id/submit`, `/shipments/:id/decision` and `/shipments/:id/documents` accept `Idempotency-Key` (8–200 chars). Same key + same body replays the stored response; same key + different body → `422`.
- **Concurrency**: `PUT /shipments/:id` requires `revision` in the body; a mismatch returns `409` with `currentRevision` and the current record.
- **Limits**: JSON bodies ≤ 512 KB (`413`), uploads ≤ 5 MB, 50 product lines, 20 charges, 10 attachments per requirement. Login/registration/reset are rate-limited per IP and per email (`429`).
- **Errors**: `{ "error": "message" }` plus, for validation, `"fields": [{ "path": "products[0].unitPrice", "message": "…", "kind": "structural" | "completeness" }]`. Server faults return `500` with a `reference` id and never include stack traces.

| Status | Meaning |
|---|---|
| 400 | Malformed request or invalid parameter |
| 401 | Not signed in / session expired |
| 403 | Role lacks permission, CSRF failure, invalid download link |
| 404 | Not found (including objects of other organisations) |
| 409 | Conflict: revision mismatch, duplicate reference, archived record, invalid state transition |
| 413 | Payload too large |
| 415 | Unsupported upload content |
| 422 | Validation failed / not ready (fields or readiness attached) |
| 429 | Rate limited |

## Reference & health

- `GET /health` → `{ ok, storage, rulesetVersion, time }`
- `GET /reference` → countries, destination coverage, currencies, modes, incoterms (with allowed modes), categories, units, package types, zero-value reasons, roles, limits, status labels
- `GET /regulations` → ruleset version, review date, notes, previous rulesets, destination coverage, countries, sources (each with the rules that cite it and how it was verified), rules (without evaluators), goods controls (without indicator tables), trade agreements, register statistics, Prohibition of Exports Order metadata and counts, registered ruleset versions
- `GET /billing/config` → Stripe-hosted plan links if configured (public data only)
- `GET /config` → public deployment settings: `{ operator: { name, supportEmail }, registration: { mode: "open" | "invite", canCreateOrganisation }, billing: { connected } }`. On an invite-only server `POST /auth/register` without an `inviteCode` returns 403 once the first organisation exists.

## Authentication

```http
POST /api/auth/register
Content-Type: application/json
X-Requested-With: TradeGrid

{ "email": "ops@example.com", "name": "Omar", "password": "at-least-ten-chars", "organizationName": "Contoh Exports (fictional)" }
```
Or join with `"inviteCode": "<code from an administrator>"` instead of `organizationName`. Response `201`:
```json
{ "user": { "id": "usr_…", "email": "ops@example.com", "name": "Omar" }, "organization": { "id": "org_…", "name": "…" }, "role": "admin", "permissions": ["shipments.read", "…"] }
```

- `POST /auth/login` `{ email, password }` → same shape, `200`
- `POST /auth/logout` → `204`
- `GET /auth/me` → current session or `401`
- `POST /auth/change-password` `{ currentPassword, newPassword }` → signs out all sessions
- `POST /auth/reset-password` `{ token, password }` → token issued by an administrator (see organisation)

## Organisation

- `GET /org/profile` → `{ organization, exporter, preferences, updatedAt }`
- `PUT /org/profile` (admin) `{ organizationName?, exporter: {…}, preferences: { referencePrefix, invoicePrefix, defaultCurrency, defaultIncoterm, defaultMode, invoiceNotes, packingNotes } }`
- `GET /org/members` → `{ members: [{ userId, name, email, role, active, joinedAt }], invites: [...] }` (invites visible to admins)
- `POST /org/invites` (admin) `{ email, role }` → `201 { id, email, role, code, expiresAt }` — the code is shown once; no email is sent
- `DELETE /org/invites/:id` (admin) → `204`
- `PATCH /org/members/:userId` (admin) `{ role?, active? }` — refuses to remove the last active administrator; deactivation revokes sessions
- `POST /org/members/:userId/password-reset` (admin) → `201 { token, email, expiresAt }` (1 hour, single use)
- `GET /org/audit?page=&pageSize=` → audit events for the organisation
- `GET /org/export` (administrator) → one JSON file with the organisation's settings, members, shipments, product lines, evaluations, evidence records, attachment and document metadata, review decisions and audit events. No password hashes, tokens or storage paths; file content is not included. The export is audited.

## Dashboard

`GET /dashboard` → `{ metrics: { total, active, draft, missingInformation, awaitingReview, changesRequested, approved, archived }, upcomingDepartures, outstanding, expiring, recent, recentActivity }` — all derived from stored records.

## Shipments

- `GET /shipments?q=&status=&destination=&mode=&from=&to=&archived=1&page=&pageSize=` → `{ items, page, pageSize, total }`. Archived shipments are hidden unless `status=archived` or `archived=1`.
- `POST /shipments` (operations/admin) body = shipment record (see below) → `201` full shipment
- `GET /shipments/:id` → full shipment with `requirements`, `documents`, `decisions`, `readiness`, `evaluation`
- `PUT /shipments/:id` body = shipment record + `revision` → `200`; material changes bump `materialRevision` and invalidate verifications/approvals
- `POST /shipments/:id/duplicate` → `201` new draft with new identifiers; evidence, documents, decisions and HS confirmations are not copied
- `POST /shipments/:id/archive`, `POST /shipments/:id/restore`
- `POST /shipments/:id/evaluate` `{ force?: true }` → re-runs the rules engine
- `POST /shipments/:id/submit` `{ comment? }` → `ready_for_review` (422 with `readiness` if not ready)
- `POST /shipments/:id/withdraw` → back to `draft`
- `POST /shipments/:id/decision` (reviewer/admin) `{ decision: "approved" | "changes_requested", comment }` → approval requires every applicable requirement verified or marked not applicable, no unresolved unknowns, both documents finalised at the current revision and a current evaluation
- `GET /shipments/:id/activity` → audit events for the shipment, its evidence and documents
- `GET /shipments/:id/explain` → deterministic explanation of each requirement, outstanding items and citations

### Shipment record

```json
{
  "reference": "", "invoiceNumber": "",
  "exporter": { "companyName": "", "registrationNumber": "", "address": "", "country": "Malaysia", "contactPerson": "", "email": "", "phone": "" },
  "buyer": { "companyName": "", "registrationNumber": "", "address": "", "country": "Singapore", "contactPerson": "", "email": "", "phone": "" },
  "consignee": { "sameAsBuyer": true },
  "shipment": {
    "originCountry": "Malaysia", "destinationCountry": "Singapore", "mode": "Sea", "incoterm": "FOB", "namedPlace": "FOB Port Klang", "currency": "USD",
    "departureDate": "2027-01-10", "arrivalDate": "2027-01-12", "departurePoint": "Port Klang", "arrivalPoint": "PSA Singapore",
    "productCategory": "General", "preferentialTariff": false, "paymentTerms": "", "notes": "",
    "screening": { "strategicGoods": "no", "restrictedGoodsChecked": "yes", "plantOrAnimalMaterial": "no", "endUserKnown": "yes" }
  },
  "charges": [{ "description": "Inland freight (as agreed)", "amount": "120.00" }],
  "zeroValueReason": "",
  "products": [{ "name": "Widget", "description": "Steel widget", "sku": "W1", "hsCode": "7326.90", "countryOfOrigin": "Malaysia", "quantity": "100", "unit": "pieces", "unitPrice": "12.50", "netWeight": "50", "grossWeight": "55", "packageCount": "5", "packageType": "Carton", "screening": { "hsConfirmed": true, "strategicItem": "no", "plantOrAnimalMaterial": "no" } }]
}
```

Weights and package counts are **totals per line**, never per unit. Numbers may be sent as strings or numbers; they are stored as decimal text and computed with scaled integers. Quantities and weights allow 3 decimals, prices and charges 2.

## Evidence

- `PUT /shipments/:id/evidence/:ruleId` (operations/admin) `{ reportedState, referenceNumber, issuedOn, expiresOn, note }` → evidence record (`pending_review`). `MY-COMMERCIAL-DOCUMENTS` is derived from finalised documents and cannot be edited by hand.
- `POST /shipments/:id/evidence/:ruleId/attachments` (operations/admin) — raw body with `Content-Type` (`application/pdf`, `image/png`, `image/jpeg`) and `X-File-Name` (URL-encoded). Content is sniffed; mismatches → `415`.
- `POST /shipments/:id/evidence/:ruleId/review` (reviewer/admin) `{ action: "verify" | "reject" | "not_applicable" | "reopen", comment?, reason? }`
- `DELETE /attachments/:id` → `204`
- `GET /attachments/:id/link` → `{ url, expiresAt }` short-lived signed link (5 minutes)
- `GET /attachments/:id/file?token=` → file (session of the same organisation or a valid link)

## Documents

- `GET /shipments/:id/documents/render` → data for on-screen preview (shipment, organisation name, preferences, ruleset)
- `POST /shipments/:id/documents` (operations/admin) `{ type: "commercial-invoice" | "packing-list" | "shipment-summary", finalize: false }` → `201 { id, type, version, state, sourceRevision, sourceMaterialRevision, generatedAt, sha256, size }`. `finalize: true` requires complete information and creates an immutable final version.
- `GET /documents/:id/pdf?inline=1` → PDF; header `X-TradeGrid-Superseded: 1` when the source material revision is older than the shipment's current one
- `GET /shipments/:id/documents/package` → ZIP with the latest final invoice and packing list at the current material revision plus `manifest.json` (`422` until both are finalised)

## Assistant

- `GET /assistant/library` → provider label (static), field guide, workflow guide, suggested questions, sources
- `GET /assistant/topic/:topic` → reviewed guidance for a field path, rule id or Incoterm code (`404` if none)

## Example session (curl)

```bash
H='-H "Content-Type: application/json" -H "X-Requested-With: TradeGrid" -c jar -b jar'
curl -s $H -X POST localhost:3001/api/auth/login -d '{"email":"ops@example.com","password":"tradegrid-demo-2026"}'
curl -s $H localhost:3001/api/shipments?pageSize=5
curl -s $H -X POST localhost:3001/api/shipments -H 'Idempotency-Key: demo-0001' -d @shipment.json
curl -s $H -X PUT localhost:3001/api/shipments/shp_123/evidence/MY-TRANSPORT-DOCUMENT -d '{"reportedState":"issued","referenceNumber":"BL-0001"}'
curl -s $H -X POST localhost:3001/api/shipments/shp_123/documents -d '{"type":"commercial-invoice","finalize":true}'
curl -s -b jar -o invoice.pdf localhost:3001/api/documents/doc_456/pdf
```
