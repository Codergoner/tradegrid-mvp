// End-to-end workflow through the API: create → save/resume draft → add products → correct errors → review requirements
// → upload evidence → finalise documents → submit → reviewer decision → edit approved shipment → approval invalidated.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startServer, registerOrg, inviteAndJoin, completeShipment, PDF_BYTES } from './helpers.js'
import { emptyShipment } from '../shared/shipment.js'

let server, admin, ops, reviewer
before(async () => {
  server = await startServer()
  admin = server.client(); ops = server.client(); reviewer = server.client()
  await registerOrg(admin, { email: 'admin@example.com', organizationName: 'Workflow Org (fictional)' })
  await inviteAndJoin(admin, ops, { email: 'ops@example.com', role: 'operations' })
  await inviteAndJoin(admin, reviewer, { email: 'reviewer@example.com', role: 'reviewer' })
})
after(async () => { await server.close() })

const evidenceFor = (shipment, ruleId) => shipment.requirements.find(r => r.ruleId === ruleId)?.evidence

test('full workflow with approval invalidation after a material edit', async () => {
  // 1. Save an incomplete draft and resume it.
  const draft = emptyShipment(); draft.buyer.companyName = 'Draft Buyer (fictional)'
  let res = await ops.post('/api/shipments', draft)
  assert.equal(res.status, 201)
  const id = res.data.id
  assert.equal(res.data.status, 'draft'); assert.equal(res.data.information.complete, false)
  res = await ops.get(`/api/shipments/${id}`)
  assert.equal(res.data.buyer.companyName, 'Draft Buyer (fictional)')
  assert.ok(res.data.requirements.some(r => r.evidence.status === 'information_missing'))

  // 2. Submission is refused while information is missing.
  res = await ops.post(`/api/shipments/${id}/submit`)
  assert.equal(res.status, 422)

  // 3. Correct validation errors, then complete the record with two product lines.
  const full = completeShipment()
  res = await ops.put(`/api/shipments/${id}`, { ...full, products: [{ ...full.products[0], unitPrice: '-3' }], revision: 1 })
  assert.equal(res.status, 422); assert.equal(res.data.fields[0].path, 'products[0].unitPrice')
  res = await ops.put(`/api/shipments/${id}`, { ...full, revision: 1 })
  assert.equal(res.status, 200)
  let shipment = res.data
  assert.equal(shipment.revision, 2); assert.equal(shipment.materialRevision, 2); assert.equal(shipment.products.length, 2)
  assert.equal(shipment.totals.goods, 1250.3); assert.equal(shipment.information.complete, true)
  assert.equal(evidenceFor(shipment, 'MY-CUSTOMS-K2-DECLARATION').status, 'action_required')
  assert.equal(evidenceFor(shipment, 'MY-STA-STRATEGIC-ITEMS').status, 'not_applicable')

  // 4. Record evidence, upload a file, finalise documents.
  const applies = shipment.requirements.filter(r => r.applicability === 'applies' && !r.advisory && r.ruleId !== 'MY-COMMERCIAL-DOCUMENTS')
  assert.ok(shipment.requirements.some(r => r.advisory && r.evidence === null), 'advisory obligations are listed without an evidence record')
  for (const r of applies) {
    res = await ops.put(`/api/shipments/${id}/evidence/${r.ruleId}`, { reportedState: 'issued', referenceNumber: `REF-${r.ruleId}`, issuedOn: '2026-10-01', expiresOn: r.evidenceSpec.expiry ? '2027-10-01' : '' })
    assert.equal(res.status, 200, JSON.stringify(res.data)); assert.equal(res.data.status, 'pending_review')
  }
  res = await ops.upload(`/api/shipments/${id}/evidence/MY-TRANSPORT-DOCUMENT/attachments`, PDF_BYTES, { 'Content-Type': 'application/pdf', 'X-File-Name': 'bill-of-lading.pdf' })
  assert.equal(res.status, 201); assert.equal(res.data.attachments.length, 1)
  res = await ops.post(`/api/shipments/${id}/submit`)
  assert.equal(res.status, 422, 'documents not finalised yet')
  for (const type of ['commercial-invoice', 'packing-list']) {
    res = await ops.post(`/api/shipments/${id}/documents`, { type, finalize: true })
    assert.equal(res.status, 201); assert.equal(res.data.state, 'final'); assert.equal(res.data.version, 1)
  }
  res = await ops.get(`/api/shipments/${id}`)
  shipment = res.data
  assert.equal(shipment.readiness.internalDocuments.complete, true)
  assert.equal(evidenceFor(shipment, 'MY-COMMERCIAL-DOCUMENTS').status, 'pending_review')
  assert.equal(shipment.readiness.canSubmit, true)
  const pdf = await ops.get(`/api/documents/${shipment.documents.find(d => d.type === 'commercial-invoice').id}/pdf`)
  assert.equal(pdf.status, 200); assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-')

  // 5. Submit; approval is blocked until the reviewer verifies everything.
  res = await ops.post(`/api/shipments/${id}/submit`, { comment: 'Please review' })
  assert.equal(res.status, 200); assert.equal(res.data.status, 'ready_for_review')
  res = await reviewer.post(`/api/shipments/${id}/decision`, { decision: 'approved' })
  assert.equal(res.status, 422)
  res = await ops.post(`/api/shipments/${id}/decision`, { decision: 'approved' })
  assert.equal(res.status, 403, 'operations cannot approve')
  res = await reviewer.post(`/api/shipments/${id}/evidence/MY-CUSTOMS-K2-DECLARATION/review`, { action: 'reject', comment: 'Reference looks wrong' })
  assert.equal(res.status, 200); assert.equal(res.data.status, 'rejected')
  res = await reviewer.post(`/api/shipments/${id}/evidence/MY-CUSTOMS-K2-DECLARATION/review`, { action: 'verify' })
  assert.equal(res.status, 200); assert.equal(res.data.status, 'verified'); assert.equal(res.data.reviewedBy.email, 'reviewer@example.com')
  for (const r of applies.filter(r => r.ruleId !== 'MY-CUSTOMS-K2-DECLARATION')) assert.equal((await reviewer.post(`/api/shipments/${id}/evidence/${r.ruleId}/review`, { action: 'verify' })).status, 200)
  assert.equal((await reviewer.post(`/api/shipments/${id}/evidence/MY-COMMERCIAL-DOCUMENTS/review`, { action: 'verify' })).status, 200)
  res = await reviewer.post(`/api/shipments/${id}/decision`, { decision: 'approved', comment: 'Looks complete' })
  assert.equal(res.status, 200, JSON.stringify(res.data)); assert.equal(res.data.status, 'approved')
  assert.equal(res.data.decisions[0].decidedBy.email, 'reviewer@example.com')
  const pack = await ops.get(`/api/shipments/${id}/documents/package`)
  assert.equal(pack.status, 200); assert.equal(pack.data.readUInt32LE(0), 0x04034b50)
  assert.ok(pack.data.includes(Buffer.from('manifest.json')))

  // 6. Edit an approved shipment: approval superseded, evidence back to pending review, documents superseded.
  shipment = (await ops.get(`/api/shipments/${id}`)).data
  const edited = { ...shipment, products: shipment.products.map((p, i) => (i === 0 ? { ...p, quantity: '150' } : p)), revision: shipment.revision }
  res = await ops.put(`/api/shipments/${id}`, edited)
  assert.equal(res.status, 200)
  assert.equal(res.data.status, 'draft'); assert.equal(res.data.materialRevision, shipment.materialRevision + 1)
  assert.equal(evidenceFor(res.data, 'MY-CUSTOMS-K2-DECLARATION').status, 'pending_review')
  assert.match(evidenceFor(res.data, 'MY-CUSTOMS-K2-DECLARATION').reviewerComment, /Invalidated by material change/)
  assert.ok(res.data.decisions.find(d => d.decision === 'approved').supersededAt)
  assert.ok(res.data.documents.every(d => d.superseded))
  assert.equal(res.data.readiness.internalDocuments.complete, false)
  assert.equal((await ops.get(`/api/shipments/${id}/documents/package`)).status, 422)

  // 7. Non-material edits (notes) do not invalidate anything.
  shipment = res.data
  res = await ops.put(`/api/shipments/${id}`, { ...shipment, shipment: { ...shipment.shipment, notes: 'Just a note' }, revision: shipment.revision })
  assert.equal(res.status, 200); assert.equal(res.data.materialRevision, shipment.materialRevision)

  // 8. Activity history is attributable.
  const activity = (await admin.get(`/api/shipments/${id}/activity`)).data.items
  assert.ok(activity.some(e => e.action === 'review.approved' && e.actor.email === 'reviewer@example.com'))
  assert.ok(activity.some(e => e.action === 'shipment.material_change'))
  assert.ok(activity.some(e => e.action === 'document.finalized'))
})

test('expired supporting records block verification and approval; unknown requirements must be resolved by a reviewer', async () => {
  // Mongolia has no destination profile, so the destination rule is unknown with nothing the user can fill in.
  const unknownShipment = completeShipment({ shipment: { destinationCountry: 'Mongolia' } })
  let res = await ops.post('/api/shipments', unknownShipment)
  const id = res.data.id
  assert.equal(res.data.requirements.find(r => r.ruleId === 'DEST-IMPORT-REQUIREMENTS').applicability, 'unknown')
  assert.equal(evidenceFor(res.data, 'DEST-IMPORT-REQUIREMENTS').status, 'action_required')
  assert.equal(res.data.readiness.requirements.unresolvedUnknown, 1)
  res = await ops.put(`/api/shipments/${id}/evidence/MY-PROHIBITED-RESTRICTED-SCREENING`, { reportedState: 'issued', referenceNumber: 'P-1', issuedOn: '2025-01-01', expiresOn: '2025-06-01' })
  assert.equal(res.status, 200); assert.equal(res.data.status, 'action_required'); assert.equal(res.data.expired, true)
  res = await reviewer.post(`/api/shipments/${id}/evidence/MY-PROHIBITED-RESTRICTED-SCREENING/review`, { action: 'verify' })
  assert.equal(res.status, 409)
  res = await reviewer.post(`/api/shipments/${id}/evidence/DEST-IMPORT-REQUIREMENTS/review`, { action: 'not_applicable' })
  assert.equal(res.status, 400, 'reason required')
  res = await reviewer.post(`/api/shipments/${id}/evidence/DEST-IMPORT-REQUIREMENTS/review`, { action: 'not_applicable', reason: 'Importer confirmed in writing that it holds the import licence (fictional).' })
  assert.equal(res.status, 200); assert.equal(res.data.status, 'not_applicable')
  const view = (await ops.get(`/api/shipments/${id}`)).data
  assert.equal(view.readiness.requirements.unresolvedUnknown, 0)
})

test('archived shipments are read-only, duplicates get new identifiers with reset evidence, and dashboard metrics reflect stored records', async () => {
  let res = await ops.post('/api/shipments', completeShipment())
  const id = res.data.id
  await ops.put(`/api/shipments/${id}/evidence/MY-TRANSPORT-DOCUMENT`, { reportedState: 'issued', referenceNumber: 'AWB-1' })
  res = await ops.post(`/api/shipments/${id}/duplicate`)
  assert.equal(res.status, 201)
  assert.notEqual(res.data.id, id); assert.notEqual(res.data.reference, (await ops.get(`/api/shipments/${id}`)).data.reference)
  assert.equal(res.data.status, 'draft'); assert.equal(res.data.documents.length, 0); assert.equal(res.data.decisions.length, 0)
  assert.equal(evidenceFor(res.data, 'MY-TRANSPORT-DOCUMENT').status, 'action_required')
  assert.equal(res.data.products[0].screening.hsConfirmed, false)
  res = await ops.post(`/api/shipments/${id}/archive`)
  assert.equal(res.status, 200); assert.equal(res.data.status, 'archived')
  assert.equal((await ops.put(`/api/shipments/${id}`, { ...res.data, revision: res.data.revision })).status, 409)
  assert.equal((await ops.put(`/api/shipments/${id}/evidence/MY-TRANSPORT-DOCUMENT`, { reportedState: 'issued' })).status, 409)
  const list = await ops.get('/api/shipments')
  assert.ok(!list.data.items.some(s => s.id === id))
  const archived = await ops.get('/api/shipments?status=archived')
  assert.ok(archived.data.items.some(s => s.id === id))
  const dashboard = (await ops.get('/api/dashboard')).data
  assert.equal(dashboard.metrics.archived, 1)
  assert.equal(dashboard.metrics.total, dashboard.metrics.active + dashboard.metrics.archived)
  assert.ok(dashboard.recentActivity.length > 0)
  res = await ops.post(`/api/shipments/${id}/restore`)
  assert.equal(res.data.status, 'draft')
})

test('shipments list supports search, filters and pagination', async () => {
  for (let i = 0; i < 3; i++) await ops.post('/api/shipments', completeShipment({ shipment: { destinationCountry: 'Thailand', mode: 'Air', incoterm: 'FCA', departureDate: `2027-03-0${i + 1}`, arrivalDate: `2027-03-0${i + 2}` }, buyer: { companyName: `Pager ${i} (fictional)` } }))
  let res = await ops.get('/api/shipments?destination=Thailand&mode=Air&pageSize=2')
  assert.equal(res.data.total, 3); assert.equal(res.data.items.length, 2); assert.equal(res.data.pageSize, 2)
  res = await ops.get('/api/shipments?destination=Thailand&mode=Air&pageSize=2&page=2')
  assert.equal(res.data.items.length, 1)
  res = await ops.get('/api/shipments?q=Pager%201')
  assert.equal(res.data.total, 1)
  res = await ops.get('/api/shipments?from=2027-03-02&to=2027-03-03')
  assert.equal(res.data.total, 2)
})

test('company settings pre-fill new shipments and reference prefixes are honoured', async () => {
  let res = await admin.put('/api/org/profile', { organizationName: 'Workflow Org (fictional)', exporter: { companyName: 'Prefilled Exporter (fictional)', registrationNumber: '123456-X', address: '1 Jalan Ujian', contactPerson: 'Pre Fill', email: 'prefill@example.com', phone: '' }, preferences: { referencePrefix: 'EXP', invoicePrefix: 'CI', defaultCurrency: 'MYR', defaultIncoterm: 'FCA', defaultMode: 'Air' } })
  assert.equal(res.status, 200)
  assert.equal((await admin.put('/api/org/profile', { exporter: {}, preferences: { referencePrefix: 'bad prefix!' } })).status, 400)
  res = await ops.post('/api/shipments', completeShipment())
  assert.match(res.data.reference, /^EXP-\d{4}-\d{4}$/)
  assert.match(res.data.invoiceNumber, /^CI-/)
})
