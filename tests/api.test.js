// API and security tests: authentication, role enforcement, cross-organisation isolation, malformed requests,
// duplicate submissions, concurrent edits, upload restrictions and storage failures.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { startServer, registerOrg, inviteAndJoin, completeShipment, PDF_BYTES, PNG_BYTES } from './helpers.js'

let server, orgA, orgB
before(async () => {
  server = await startServer()
  orgA = { admin: server.client(), ops: server.client(), reviewer: server.client(), viewer: server.client() }
  orgB = { admin: server.client() }
  await registerOrg(orgA.admin, { email: 'admin-a@example.com', organizationName: 'Org A (fictional)' })
  await inviteAndJoin(orgA.admin, orgA.ops, { email: 'ops-a@example.com', role: 'operations' })
  await inviteAndJoin(orgA.admin, orgA.reviewer, { email: 'rev-a@example.com', role: 'reviewer' })
  await inviteAndJoin(orgA.admin, orgA.viewer, { email: 'view-a@example.com', role: 'readonly' })
  await registerOrg(orgB.admin, { email: 'admin-b@example.com', organizationName: 'Org B (fictional)' })
})
after(async () => { await server.close() })

test('unauthenticated requests are refused and the CSRF header is required', async () => {
  const anon = server.client()
  assert.equal((await anon.get('/api/shipments')).status, 401)
  assert.equal((await anon.get('/api/auth/me')).status, 401)
  const noHeader = await fetch(`${server.base}/api/shipments`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: orgA.ops.cookie }, body: '{}' })
  assert.equal(noHeader.status, 403)
  const crossOrigin = await fetch(`${server.base}/api/shipments`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: orgA.ops.cookie, 'X-Requested-With': 'TradeGrid', Origin: 'https://evil.example' }, body: '{}' })
  assert.equal(crossOrigin.status, 403)
})

test('registration validates input, rejects weak passwords and duplicate emails; login rate-limits and never leaks user existence', async () => {
  const c = server.client()
  assert.equal((await c.post('/api/auth/register', { email: 'not-an-email', name: 'x', password: 'long-enough-pass', organizationName: 'X' })).status, 400)
  assert.equal((await c.post('/api/auth/register', { email: 'weak@example.com', name: 'x', password: 'short', organizationName: 'X' })).status, 400)
  assert.equal((await c.post('/api/auth/register', { email: 'admin-a@example.com', name: 'x', password: 'long-enough-pass', organizationName: 'X' })).status, 409)
  const wrong = await c.post('/api/auth/login', { email: 'admin-a@example.com', password: 'nope-nope-nope' })
  const unknown = await c.post('/api/auth/login', { email: 'nobody@example.com', password: 'nope-nope-nope' })
  assert.equal(wrong.status, 401); assert.equal(unknown.status, 401); assert.equal(wrong.data.error, unknown.data.error)
  let last
  for (let i = 0; i < 12; i++) last = await c.post('/api/auth/login', { email: 'limited@example.com', password: 'nope-nope-nope' })
  assert.equal(last.status, 429)
})

test('invite codes are bound to the email and single-use', async () => {
  const invite = await orgA.admin.post('/api/org/invites', { email: 'bound@example.com', role: 'readonly' })
  assert.equal(invite.status, 201)
  const other = server.client()
  assert.equal((await other.post('/api/auth/register', { email: 'different@example.com', name: 'x', password: 'long-enough-pass', inviteCode: invite.data.code })).status, 400)
  assert.equal((await other.post('/api/auth/register', { email: 'bound@example.com', name: 'x', password: 'long-enough-pass', inviteCode: invite.data.code })).status, 201)
  const again = server.client()
  assert.equal((await again.post('/api/auth/register', { email: 'bound@example.com', name: 'x', password: 'long-enough-pass', inviteCode: invite.data.code })).status, 409)
})

test('roles are enforced server-side regardless of the UI', async () => {
  assert.equal((await orgA.viewer.post('/api/shipments', completeShipment())).status, 403)
  assert.equal((await orgA.reviewer.post('/api/shipments', completeShipment())).status, 403)
  const created = await orgA.ops.post('/api/shipments', completeShipment())
  assert.equal(created.status, 201)
  const id = created.data.id
  assert.equal((await orgA.ops.post(`/api/shipments/${id}/evidence/MY-CUSTOMS-K2-DECLARATION/review`, { action: 'verify' })).status, 403)
  assert.equal((await orgA.viewer.put(`/api/shipments/${id}/evidence/MY-CUSTOMS-K2-DECLARATION`, { reportedState: 'filed' })).status, 403)
  assert.equal((await orgA.reviewer.put(`/api/shipments/${id}`, { ...created.data, revision: created.data.revision })).status, 403)
  assert.equal((await orgA.ops.put('/api/org/profile', { exporter: {}, preferences: {} })).status, 403)
  assert.equal((await orgA.ops.post('/api/org/invites', { email: 'x@example.com', role: 'readonly' })).status, 403)
  assert.equal((await orgA.viewer.get(`/api/shipments/${id}`)).status, 200)
  assert.equal((await orgA.reviewer.get(`/api/shipments/${id}/activity`)).status, 200)
})

test('organisation data is isolated: other organisations get 404 on every object endpoint', async () => {
  const created = await orgA.ops.post('/api/shipments', completeShipment())
  const id = created.data.id
  await orgA.ops.put(`/api/shipments/${id}/evidence/MY-TRANSPORT-DOCUMENT`, { reportedState: 'issued', referenceNumber: 'BL-1' })
  const upload = await orgA.ops.upload(`/api/shipments/${id}/evidence/MY-TRANSPORT-DOCUMENT/attachments`, PDF_BYTES, { 'Content-Type': 'application/pdf', 'X-File-Name': 'bl.pdf' })
  assert.equal(upload.status, 201)
  const attachmentId = upload.data.attachments[0].id
  const doc = await orgA.ops.post(`/api/shipments/${id}/documents`, { type: 'commercial-invoice' })
  assert.equal(doc.status, 201)
  for (const [method, url, body] of [
    ['get', `/api/shipments/${id}`], ['put', `/api/shipments/${id}`, { ...created.data, revision: 1 }], ['post', `/api/shipments/${id}/duplicate`, {}], ['post', `/api/shipments/${id}/archive`, {}],
    ['put', `/api/shipments/${id}/evidence/MY-TRANSPORT-DOCUMENT`, { reportedState: 'issued' }], ['post', `/api/shipments/${id}/evidence/MY-TRANSPORT-DOCUMENT/review`, { action: 'verify' }],
    ['get', `/api/shipments/${id}/documents/render`], ['post', `/api/shipments/${id}/documents`, { type: 'packing-list' }], ['get', `/api/documents/${doc.data.id}/pdf`], ['get', `/api/attachments/${attachmentId}/link`], ['delete', `/api/attachments/${attachmentId}`], ['get', `/api/shipments/${id}/activity`], ['get', `/api/shipments/${id}/explain`]
  ]) {
    const res = await orgB.admin[method](url, body)
    assert.equal(res.status, 404, `${method.toUpperCase()} ${url} should be 404 for another organisation, got ${res.status}`)
  }
  const list = await orgB.admin.get('/api/shipments')
  assert.equal(list.data.total, 0)
  const file = await fetch(`${server.base}/api/attachments/${attachmentId}/file`, { headers: { Cookie: orgB.admin.cookie } })
  assert.equal(file.status, 403)
  const members = await orgB.admin.get('/api/org/members')
  assert.ok(members.data.members.every(m => m.email.endsWith('-b@example.com')))
})

test('signed download links expire and are bound to the file', async () => {
  const created = await orgA.ops.post('/api/shipments', completeShipment())
  const upload = await orgA.ops.upload(`/api/shipments/${created.data.id}/evidence/MY-TRANSPORT-DOCUMENT/attachments`, PNG_BYTES, { 'Content-Type': 'image/png', 'X-File-Name': 'photo.png' })
  const attachmentId = upload.data.attachments[0].id
  const link = await orgA.viewer.get(`/api/attachments/${attachmentId}/link`)
  assert.equal(link.status, 200)
  const anonymous = await fetch(`${server.base}${link.data.url}`)
  assert.equal(anonymous.status, 200); assert.equal(anonymous.headers.get('content-type'), 'image/png')
  const tampered = await fetch(`${server.base}${link.data.url.replace(/token=.*/, 'token=9999999999999.bogus')}`)
  assert.equal(tampered.status, 403)
  const expired = server.storage.signLink({ fileId: attachmentId, organizationId: 'x', ttlMs: -1000 })
  assert.equal((await fetch(`${server.base}/api/attachments/${attachmentId}/file?token=${encodeURIComponent(expired.token)}`)).status, 403)
})

test('malformed requests return 400/413/422 with field-level detail and never 500', async () => {
  const badJson = await fetch(`${server.base}/api/shipments`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: orgA.ops.cookie, 'X-Requested-With': 'TradeGrid' }, body: '{not json' })
  assert.equal(badJson.status, 400)
  assert.equal((await orgA.ops.post('/api/shipments', [1, 2, 3])).status, 400)
  const invalid = await orgA.ops.post('/api/shipments', completeShipment({ shipment: { mode: 'Air', incoterm: 'FOB', arrivalDate: '2020-01-01' } }))
  assert.equal(invalid.status, 422)
  assert.ok(invalid.data.fields.some(f => f.path === 'shipment.incoterm'))
  assert.ok(invalid.data.fields.some(f => f.path === 'shipment.arrivalDate'))
  const huge = await fetch(`${server.base}/api/shipments`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: orgA.ops.cookie, 'X-Requested-With': 'TradeGrid' }, body: JSON.stringify({ x: 'y'.repeat(600000) }) })
  assert.equal(huge.status, 413)
  assert.equal((await orgA.ops.get('/api/shipments?status=bogus')).status, 400)
  assert.equal((await orgA.ops.get('/api/nope')).status, 404)
  const sqlish = await orgA.ops.get(`/api/shipments?q=${encodeURIComponent("' OR 1=1 --")}`)
  assert.equal(sqlish.status, 200)
})

test('duplicate submissions with the same Idempotency-Key replay the first response', async () => {
  const key = 'test-key-' + Date.now()
  const first = await orgA.ops.post('/api/shipments', completeShipment(), { headers: { 'Idempotency-Key': key } })
  const second = await orgA.ops.post('/api/shipments', completeShipment(), { headers: { 'Idempotency-Key': key } })
  assert.equal(first.status, 201); assert.equal(second.status, 201)
  assert.equal(first.data.id, second.data.id)
  const changed = await orgA.ops.post('/api/shipments', completeShipment({ shipment: { notes: 'different body' } }), { headers: { 'Idempotency-Key': key } })
  assert.equal(changed.status, 422)
  const count = (await orgA.ops.get(`/api/shipments?q=${first.data.reference}`)).data.total
  assert.equal(count, 1)
})

test('concurrent edits are detected with optimistic concurrency', async () => {
  const created = await orgA.ops.post('/api/shipments', completeShipment())
  const base = created.data
  const edit1 = await orgA.ops.put(`/api/shipments/${base.id}`, { ...base, shipment: { ...base.shipment, notes: 'first' }, revision: base.revision })
  assert.equal(edit1.status, 200)
  const edit2 = await orgA.admin.put(`/api/shipments/${base.id}`, { ...base, shipment: { ...base.shipment, notes: 'second' }, revision: base.revision })
  assert.equal(edit2.status, 409)
  assert.equal(edit2.data.currentRevision, edit1.data.revision)
  const { revision: _omit, ...withoutRevision } = base
  assert.equal((await orgA.ops.put(`/api/shipments/${base.id}`, withoutRevision)).status, 400)
})

test('uploads are validated by content, size and count; filenames are sanitised', async () => {
  const created = await orgA.ops.post('/api/shipments', completeShipment())
  const url = `/api/shipments/${created.data.id}/evidence/MY-TRANSPORT-DOCUMENT/attachments`
  const fake = await orgA.ops.upload(url, Buffer.from('<script>alert(1)</script>'), { 'Content-Type': 'application/pdf', 'X-File-Name': 'evil.pdf' })
  assert.equal(fake.status, 415)
  const mismatch = await orgA.ops.upload(url, PDF_BYTES, { 'Content-Type': 'image/png', 'X-File-Name': 'x.png' })
  assert.equal(mismatch.status, 415)
  const empty = await orgA.ops.upload(url, Buffer.alloc(0), { 'Content-Type': 'application/pdf', 'X-File-Name': 'x.pdf' })
  assert.equal(empty.status, 400)
  const big = await orgA.ops.upload(url, Buffer.concat([PDF_BYTES, Buffer.alloc(6 * 1024 * 1024)]), { 'Content-Type': 'application/pdf', 'X-File-Name': 'big.pdf' })
  assert.equal(big.status, 413)
  const ok = await orgA.ops.upload(url, PDF_BYTES, { 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent('../../etc/passwd\r\n.pdf') })
  assert.equal(ok.status, 201)
  assert.ok(!/[\/\\\r\n]/.test(ok.data.attachments[0].name) && ok.data.attachments[0].name.endsWith('.pdf'), ok.data.attachments[0].name)
  assert.ok(!fs.existsSync(`${server.storage.dir}/etc`))
})

test('storage failures surface as 503 without losing the record', async () => {
  const created = await orgA.ops.post('/api/shipments', completeShipment())
  const doc = await orgA.ops.post(`/api/shipments/${created.data.id}/documents`, { type: 'packing-list' })
  const row = server.db.get('SELECT storage_key FROM documents WHERE id = ?', doc.data.id)
  fs.rmSync(`${server.storage.dir}/${row.storage_key}`)
  const res = await orgA.ops.get(`/api/documents/${doc.data.id}/pdf`)
  assert.equal(res.status, 503)
  assert.equal((await orgA.ops.get(`/api/shipments/${created.data.id}`)).status, 200)
})

test('database refuses tampering with the audit log', () => {
  assert.throws(() => server.db.run('DELETE FROM audit_events'), /append-only/)
  assert.throws(() => server.db.run("UPDATE audit_events SET action = 'x'"), /append-only/)
})

test('member management keeps at least one administrator and revokes sessions on deactivation', async () => {
  const members = (await orgA.admin.get('/api/org/members')).data.members
  const adminId = members.find(m => m.email === 'admin-a@example.com').userId
  const viewerId = members.find(m => m.email === 'view-a@example.com').userId
  assert.equal((await orgA.admin.patch(`/api/org/members/${adminId}`, { role: 'readonly' })).status, 400)
  assert.equal((await orgA.admin.patch(`/api/org/members/${viewerId}`, { active: false })).status, 200)
  assert.equal((await orgA.viewer.get('/api/shipments')).status, 401)
  assert.equal((await orgA.admin.patch(`/api/org/members/${viewerId}`, { active: true })).status, 200)
  const reset = await orgA.admin.post(`/api/org/members/${viewerId}/password-reset`)
  assert.equal(reset.status, 201)
  const fresh = server.client()
  assert.equal((await fresh.post('/api/auth/reset-password', { token: reset.data.token, password: 'brand-new-passphrase' })).status, 200)
  assert.equal((await fresh.post('/api/auth/login', { email: 'view-a@example.com', password: 'brand-new-passphrase' })).status, 200)
  assert.equal((await fresh.post('/api/auth/reset-password', { token: reset.data.token, password: 'brand-new-passphrase' })).status, 400)
})

test('logout revokes the session and security headers are present', async () => {
  const c = server.client()
  await c.post('/api/auth/login', { email: 'ops-a@example.com', password: 'another-strong-passphrase' })
  assert.equal((await c.get('/api/auth/me')).status, 200)
  const cookie = c.cookie
  await c.post('/api/auth/logout')
  const reused = await fetch(`${server.base}/api/auth/me`, { headers: { Cookie: cookie } })
  assert.equal(reused.status, 401)
  const health = await fetch(`${server.base}/api/health`)
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(health.headers.get('cache-control'), 'no-store')
  assert.ok(health.headers.get('content-security-policy'))
})
