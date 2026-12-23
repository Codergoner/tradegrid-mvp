// Running TradeGrid for a real company: sign-up policy, account recovery, housekeeping, backup and data export.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { startServer, registerOrg, inviteAndJoin, completeShipment } from './helpers.js'
import { openDatabase } from '../server/db/index.js'
import { deploymentConfig, assertSeedAllowed, purgeExpired, backup, issueOperatorReset, resolveLinkSecret } from '../server/maintenance.js'
import { spawn } from 'node:child_process'
import { runAdmin } from '../server/admin.js'

test('deployment settings default to an open shared service and ignore unsafe values', () => {
  assert.deepEqual(deploymentConfig({}), { registration: 'open', ephemeralStorage: false, operatorName: '', supportEmail: '' })
  const config = deploymentConfig({ TRADEGRID_REGISTRATION: 'invite', TRADEGRID_OPERATOR_NAME: ' Contoh <b>Exports</b> ', TRADEGRID_SUPPORT_EMAIL: 'not-an-email' })
  assert.equal(config.registration, 'invite')
  assert.equal(config.operatorName, 'Contoh bExports/b')
  assert.equal(config.supportEmail, '')
  assert.equal(deploymentConfig({ TRADEGRID_REGISTRATION: 'anything-else' }).registration, 'open')
})

test('the public config endpoint describes the deployment without secrets', async () => {
  const server = await startServer({ deployment: { registration: 'open', operatorName: 'Contoh Operator (fictional)', supportEmail: 'help@example.com' } })
  try {
    const res = await server.client().get('/api/config')
    assert.equal(res.status, 200)
    assert.deepEqual(res.data, { operator: { name: 'Contoh Operator (fictional)', supportEmail: 'help@example.com' }, registration: { mode: 'open', canCreateOrganisation: true }, storage: { ephemeral: false }, billing: { connected: false } })
  } finally { await server.close() }
})

test('an invite-only server lets the first organisation register and then accepts invited people only', async () => {
  const server = await startServer({ deployment: { registration: 'invite' } })
  try {
    const admin = server.client(), stranger = server.client(), colleague = server.client()
    assert.equal((await stranger.get('/api/config')).data.registration.canCreateOrganisation, true)
    await registerOrg(admin, { email: 'owner@example.com', organizationName: 'Only Company (fictional)' })
    assert.equal((await stranger.get('/api/config')).data.registration.canCreateOrganisation, false)
    const refused = await stranger.post('/api/auth/register', { email: 'stranger@example.com', name: 'Stranger', password: 'long-enough-passphrase', organizationName: 'Second Company' })
    assert.equal(refused.status, 403)
    assert.match(refused.data.error, /invite code/)
    assert.equal(server.db.get('SELECT COUNT(*) AS n FROM organizations').n, 1)
    assert.equal(server.db.get("SELECT COUNT(*) AS n FROM users WHERE email = 'stranger@example.com'").n, 0)
    const joined = await inviteAndJoin(admin, colleague, { email: 'colleague@example.com', role: 'operations' })
    assert.equal(joined.role, 'operations')
  } finally { await server.close() }
})

test('HTTPS deployments send Secure cookies and a Strict-Transport-Security header', async () => {
  const server = await startServer({ secureCookies: true })
  try {
    const res = await fetch(`${server.base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'TradeGrid' }, body: JSON.stringify({ email: 'tls@example.com', name: 'TLS', password: 'long-enough-passphrase', organizationName: 'TLS Org (fictional)' }) })
    assert.equal(res.status, 201)
    assert.match(res.headers.get('set-cookie'), /; Secure/)
    assert.match(res.headers.get('strict-transport-security'), /max-age=\d+/)
  } finally { await server.close() }
  const plain = await startServer()
  try { assert.equal((await fetch(`${plain.base}/api/health`)).headers.get('strict-transport-security'), null) } finally { await plain.close() }
})

test('the demonstration seed refuses to run in production', () => {
  assert.throws(() => assertSeedAllowed({ NODE_ENV: 'production' }, []), /Refusing to seed/)
  assert.doesNotThrow(() => assertSeedAllowed({ NODE_ENV: 'production' }, ['--allow-production']))
  assert.doesNotThrow(() => assertSeedAllowed({ NODE_ENV: 'development' }, []))
  assert.doesNotThrow(() => assertSeedAllowed({}, []))
})

test('a locked-out administrator recovers with an operator-issued token that works once', async () => {
  const server = await startServer()
  try {
    const admin = server.client()
    await registerOrg(admin, { email: 'locked@example.com', organizationName: 'Locked Org (fictional)', password: 'the-forgotten-passphrase' })
    assert.throws(() => issueOperatorReset(server.db, 'nobody@example.com'), /No account/)
    const lines = []
    const issued = runAdmin(['reset-password', '--email', 'Locked@Example.com'], { db: server.db, log: line => lines.push(line) })
    assert.match(lines.join('\n'), /Reset token for locked@example\.com/)
    const anon = server.client()
    assert.equal((await anon.post('/api/auth/reset-password', { token: issued.token, password: 'a-brand-new-passphrase' })).status, 200)
    assert.equal((await anon.post('/api/auth/reset-password', { token: issued.token, password: 'yet-another-passphrase' })).status, 400)
    assert.equal((await admin.get('/api/auth/me')).status, 401, 'old sessions are revoked')
    assert.equal((await anon.post('/api/auth/login', { email: 'locked@example.com', password: 'the-forgotten-passphrase' })).status, 401)
    assert.equal((await anon.post('/api/auth/login', { email: 'locked@example.com', password: 'a-brand-new-passphrase' })).status, 200)
    const audit = server.db.all("SELECT action FROM audit_events WHERE action LIKE 'user.password_reset%' ORDER BY id").map(row => row.action)
    assert.deepEqual(audit, ['user.password_reset_issued_by_operator', 'user.password_reset_completed'])
    assert.equal(server.db.get("SELECT COUNT(*) AS n FROM audit_events WHERE metadata_json LIKE '%' || ? || '%'", issued.token).n, 0, 'the token is never written to the audit log')
    assert.equal(runAdmin(['accounts'], { db: server.db, log: () => {} }).length, 1)
    assert.throws(() => runAdmin(['nonsense'], { db: server.db, log: () => {} }), /Usage/)
  } finally { await server.close() }
})

test('housekeeping removes only expired rows and never the audit log', async () => {
  const server = await startServer()
  try {
    const admin = server.client()
    await registerOrg(admin, { email: 'keep@example.com', organizationName: 'Keep Org (fictional)' })
    const { db } = server
    const user = db.get('SELECT id FROM users').id, org = db.get('SELECT id FROM organizations').id
    const old = new Date(Date.now() - 40 * 86400000).toISOString()
    db.run('INSERT INTO sessions (id, token_hash, user_id, organization_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)', 'ses_old', 'hash-old', user, org, old, old, old)
    db.run('INSERT INTO password_resets (id, user_id, token_hash, issued_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', 'rst_old', user, 'hash-reset-old', user, old, old)
    db.run('INSERT INTO rate_limits (bucket, count, window_start) VALUES (?, 3, ?)', 'login:old', old)
    db.run('INSERT INTO idempotency_keys (organization_id, key, request_hash, status_code, response_json, created_at) VALUES (?, ?, ?, 201, ?, ?)', org, 'old-key-12345', 'h', '{}', old)
    const auditBefore = db.get('SELECT COUNT(*) AS n FROM audit_events').n
    const removed = purgeExpired(db)
    assert.deepEqual(removed, { sessions: 1, passwordResets: 1, rateLimits: 1, idempotencyKeys: 1 })
    assert.equal((await admin.get('/api/auth/me')).status, 200, 'the live session survives')
    assert.equal(db.get('SELECT COUNT(*) AS n FROM audit_events').n, auditBefore)
    assert.deepEqual(purgeExpired(db), { sessions: 0, passwordResets: 0, rateLimits: 0, idempotencyKeys: 0 })
  } finally { await server.close() }
})

test('a backup taken while the app runs restores to the same records and files', async () => {
  const server = await startServer()
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tradegrid-backup-'))
  try {
    const admin = server.client()
    await registerOrg(admin, { email: 'backup@example.com', organizationName: 'Backup Org (fictional)' })
    const created = await admin.post('/api/shipments', completeShipment())
    assert.equal(created.status, 201)
    const generated = await admin.post(`/api/shipments/${created.data.id}/documents`, { type: 'commercial-invoice' })
    assert.equal(generated.status, 201, JSON.stringify(generated.data))
    const result = backup(server.db, server.storage.dir, out)
    assert.equal(result.shipments, 1); assert.equal(result.users, 1)
    assert.ok(result.storageFiles >= 1)
    const manifest = JSON.parse(fs.readFileSync(path.join(result.dir, 'manifest.json'), 'utf8'))
    assert.equal(manifest.databaseFile, 'tradegrid.sqlite')
    const restored = openDatabase(path.join(result.dir, 'tradegrid.sqlite'))
    try {
      assert.equal(restored.get('SELECT COUNT(*) AS n FROM shipments').n, 1)
      assert.equal(restored.get('SELECT email FROM users').email, 'backup@example.com')
      for (const doc of restored.all('SELECT storage_key, sha256 FROM documents')) {
        const copy = fs.readFileSync(path.join(result.dir, 'storage', doc.storage_key))
        assert.equal(crypto.createHash('sha256').update(copy).digest('hex'), doc.sha256)
      }
      assert.deepEqual(restored.appliedMigrations, [], 'the snapshot already carries every migration')
    } finally { restored.close() }
    assert.throws(() => backup(server.db, server.storage.dir, out, { stamp: path.basename(result.dir).replace('tradegrid-backup-', '') }), /already exists/)
  } finally { await server.close(); fs.rmSync(out, { recursive: true, force: true }) }
})

test('an administrator can export the organisation\'s data; it holds no secrets and no other organisation\'s records', async () => {
  const server = await startServer()
  try {
    const adminA = server.client(), opsA = server.client(), adminB = server.client()
    await registerOrg(adminA, { email: 'export-a@example.com', organizationName: 'Export A (fictional)' })
    await inviteAndJoin(adminA, opsA, { email: 'export-ops@example.com', role: 'operations' })
    await registerOrg(adminB, { email: 'export-b@example.com', organizationName: 'Export B (fictional)' })
    const mine = await adminA.post('/api/shipments', completeShipment())
    const theirs = await adminB.post('/api/shipments', completeShipment())
    assert.equal(mine.status, 201); assert.equal(theirs.status, 201)
    assert.equal((await opsA.get('/api/org/export')).status, 403)
    assert.equal((await server.client().get('/api/org/export')).status, 401)
    const res = await adminA.get('/api/org/export')
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-disposition'), /attachment; filename="tradegrid-export-\d{4}-\d{2}-\d{2}\.json"/)
    const data = res.data
    assert.equal(data.format, 'tradegrid-organisation-export')
    assert.equal(data.organization.name, 'Export A (fictional)')
    assert.deepEqual(data.members.map(m => m.email).sort(), ['export-a@example.com', 'export-ops@example.com'])
    assert.deepEqual(data.shipments.map(s => s.id), [mine.data.id])
    assert.ok(data.shipment_products.length >= 1)
    assert.ok(data.audit_events.length >= 2)
    const text = JSON.stringify(data)
    assert.ok(!text.includes(theirs.data.id), 'no records from another organisation')
    assert.ok(!/password_hash|token_hash|code_hash|storage_key|scrypt\$/.test(text), 'no credential material or storage paths')
    const logged = await adminA.get('/api/org/audit')
    assert.ok(logged.data.items.some(event => event.action === 'organization.data_exported'))
  } finally { await server.close() }
})

test('the dashboard tells a new company what is still missing from its profile', async () => {
  const server = await startServer()
  try {
    const admin = server.client()
    await registerOrg(admin, { email: 'setup@example.com', organizationName: 'Setup Org (fictional)' })
    assert.deepEqual((await admin.get('/api/dashboard')).data.setup.profileMissing, ['business registration number', 'address'])
    const saved = await admin.put('/api/org/profile', { exporter: { companyName: 'Setup Org (fictional)', registrationNumber: '000000-X (fictional)', address: '1 Jalan Contoh, 40000 Shah Alam', contactPerson: 'Test User', email: 'setup@example.com', phone: '' }, preferences: {} })
    assert.equal(saved.status, 200, JSON.stringify(saved.data))
    assert.deepEqual((await admin.get('/api/dashboard')).data.setup.profileMissing, [])
  } finally { await server.close() }
})

test('a host that erases local files is flagged, unless a data path is configured', () => {
  assert.equal(deploymentConfig({ RENDER: 'true' }).ephemeralStorage, true)
  assert.equal(deploymentConfig({ RENDER: 'true', TRADEGRID_DB_PATH: '/var/data/tradegrid.sqlite' }).ephemeralStorage, false)
  assert.equal(deploymentConfig({ RENDER: 'true', TRADEGRID_EPHEMERAL: '0' }).ephemeralStorage, false)
  assert.equal(deploymentConfig({ TRADEGRID_EPHEMERAL: '1' }).ephemeralStorage, true)
})

test('the link secret comes from the setting, else from a file beside the database that survives restarts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradegrid-secret-'))
  try {
    const dbPath = path.join(dir, 'data', 'tradegrid.sqlite')
    assert.deepEqual(resolveLinkSecret({ TRADEGRID_LINK_SECRET: 'from-the-environment' }, dbPath), { secret: 'from-the-environment', source: 'environment' })
    assert.equal(fs.existsSync(path.join(dir, 'data', '.link-secret')), false, 'no file is written when the setting exists')
    const first = resolveLinkSecret({}, dbPath)
    assert.equal(first.source, 'file'); assert.match(first.secret, /^[0-9a-f]{64}$/)
    assert.equal(fs.statSync(first.file).mode & 0o077, 0, 'the secret file is readable by its owner only')
    assert.equal(resolveLinkSecret({}, dbPath).secret, first.secret, 'the same secret is used after a restart')
    const memory = resolveLinkSecret({}, ':memory:')
    assert.equal(memory.source, 'temporary'); assert.notEqual(memory.secret, first.secret)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the server starts the way a host like Render starts it: production, a PORT, and no other settings', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradegrid-start-'))
  const port = 20000 + Math.floor(Math.random() * 20000)
  // Only PATH and the variables Render itself provides; the working directory is empty, as on a fresh deploy.
  const child = spawn(process.execPath, [path.resolve('server/index.js')], { cwd: dir, env: { PATH: process.env.PATH, NODE_ENV: 'production', PORT: String(port), RENDER: 'true', RENDER_EXTERNAL_URL: 'https://tradegrid-example.onrender.com' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk }); child.stderr.on('data', chunk => { output += chunk })
  const exited = new Promise(resolve => child.on('exit', code => resolve(code)))
  try {
    let health = null
    for (let attempt = 0; attempt < 50 && !health; attempt++) {
      if (child.exitCode !== null) break
      try { const res = await fetch(`http://127.0.0.1:${port}/api/health`); if (res.ok) health = await res.json() } catch { await new Promise(resolve => setTimeout(resolve, 100)) }
    }
    assert.ok(health?.ok, `server did not start. Output:\n${output}`)
    const config = await (await fetch(`http://127.0.0.1:${port}/api/config`)).json()
    assert.equal(config.storage.ephemeral, true, 'users are warned that this host erases data')
    assert.match(output, /erases local files/)
    assert.ok(fs.existsSync(path.join(dir, 'data', '.link-secret')))
    // The public address is accepted as the app's own origin even when the Host header differs (behind the host's proxy).
    const sameSite = await fetch(`http://127.0.0.1:${port}/api/auth/logout`, { method: 'POST', headers: { 'X-Requested-With': 'TradeGrid', Origin: 'https://tradegrid-example.onrender.com' } })
    assert.equal(sameSite.status, 204)
    const foreign = await fetch(`http://127.0.0.1:${port}/api/auth/logout`, { method: 'POST', headers: { 'X-Requested-With': 'TradeGrid', Origin: 'https://evil.example' } })
    assert.equal(foreign.status, 403)
  } finally { child.kill('SIGTERM'); await exited; fs.rmSync(dir, { recursive: true, force: true }) }
})

