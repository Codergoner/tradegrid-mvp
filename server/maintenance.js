// Operator-side maintenance: deployment settings, housekeeping, backups, organisation data export and
// account recovery. Used by the HTTP app (app.js), the entry point (index.js) and the operator CLI (admin.js).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { now, parseJson } from './db/index.js'
import { newId, randomToken, sha256 } from './http.js'
import { recordAudit } from './audit.js'

const DAY = 24 * 60 * 60 * 1000
const OPERATOR_RESET_TTL_MS = 60 * 60 * 1000

/**
 * Settings an operator chooses for one deployment.
 * registration: 'open' lets anyone create an organisation (shared service);
 *               'invite' lets the first organisation be created and then only accepts invite codes (one company's own server).
 */
export function deploymentConfig(env = process.env) {
  const text = (value, max) => String(value || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max)
  const supportEmail = text(env.TRADEGRID_SUPPORT_EMAIL, 200)
  return {
    registration: env.TRADEGRID_REGISTRATION === 'invite' ? 'invite' : 'open',
    // True when the host wipes local files on every restart or deploy (a Render service with no disk configured), so users must be told.
    ephemeralStorage: env.TRADEGRID_EPHEMERAL === '1' || (env.TRADEGRID_EPHEMERAL !== '0' && env.RENDER === 'true' && !env.TRADEGRID_DB_PATH),
    operatorName: text(env.TRADEGRID_OPERATOR_NAME, 120),
    supportEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail) ? supportEmail : ''
  }
}

/**
 * The secret that signs short-lived download links. Order: the TRADEGRID_LINK_SECRET setting; a secret file kept
 * beside the database (created on first start, so it lasts as long as the data does); a fresh random value when
 * nothing can be written. Links live five minutes, so losing the secret on a restart only expires open links.
 */
export function resolveLinkSecret(env = process.env, dbPath = '') {
  if (env.TRADEGRID_LINK_SECRET) return { secret: env.TRADEGRID_LINK_SECRET, source: 'environment' }
  const generated = crypto.randomBytes(32).toString('hex')
  if (!dbPath || dbPath === ':memory:') return { secret: generated, source: 'temporary' }
  const file = path.join(path.dirname(path.resolve(dbPath)), '.link-secret')
  try {
    const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : ''
    if (existing.length >= 32) return { secret: existing, source: 'file', file }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, generated + '\n', { mode: 0o600 })
    return { secret: generated, source: 'file', file }
  } catch { return { secret: generated, source: 'temporary' } }
}

/** True when a visitor without an invite code may create a new organisation. */
export function canCreateOrganisation(db, registration) {
  return registration !== 'invite' || db.get('SELECT COUNT(*) AS n FROM organizations').n === 0
}

/** The seed creates accounts with a published password, so it must never run against a live deployment. */
export function assertSeedAllowed(env = process.env, argv = []) {
  if (env.NODE_ENV === 'production' && !argv.includes('--allow-production')) {
    throw new Error('Refusing to seed: NODE_ENV is production. The seed creates demonstration accounts with a published password. Register the first administrator in the app instead.')
  }
}

/** Deletes rows that no longer serve a purpose. The audit log is never touched. Returns the number of rows removed per table. */
export function purgeExpired(db, { nowMs = Date.now() } = {}) {
  const before = ms => new Date(nowMs - ms).toISOString()
  return db.tx(() => ({
    sessions: db.run('DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)', before(7 * DAY), before(7 * DAY)).changes,
    passwordResets: db.run('DELETE FROM password_resets WHERE expires_at < ?', before(7 * DAY)).changes,
    rateLimits: db.run('DELETE FROM rate_limits WHERE window_start < ?', before(DAY)).changes,
    idempotencyKeys: db.run('DELETE FROM idempotency_keys WHERE created_at < ?', before(30 * DAY)).changes
  }))
}

/**
 * Writes a consistent snapshot of the database (VACUUM INTO, safe while the app runs) and a copy of the
 * storage directory into a new timestamped folder under outDir. Returns what was written.
 */
export function backup(db, storageDir, outDir, { stamp = new Date().toISOString().replace(/[:.]/g, '-') } = {}) {
  const target = path.resolve(outDir, `tradegrid-backup-${stamp}`)
  if (fs.existsSync(target)) throw new Error(`Backup folder already exists: ${target}`)
  fs.mkdirSync(target, { recursive: true, mode: 0o700 })
  const databaseFile = path.join(target, 'tradegrid.sqlite')
  db.exec(`VACUUM INTO '${databaseFile.replace(/'/g, "''")}'`)
  fs.chmodSync(databaseFile, 0o600)
  const storageTarget = path.join(target, 'storage')
  let files = 0
  if (storageDir && fs.existsSync(storageDir)) {
    fs.cpSync(storageDir, storageTarget, { recursive: true })
    files = countFiles(storageTarget)
  } else fs.mkdirSync(storageTarget, { recursive: true })
  const manifest = {
    createdAt: now(), databaseFile: 'tradegrid.sqlite', databaseBytes: fs.statSync(databaseFile).size, storageFiles: files,
    organisations: db.get('SELECT COUNT(*) AS n FROM organizations').n, users: db.get('SELECT COUNT(*) AS n FROM users').n, shipments: db.get('SELECT COUNT(*) AS n FROM shipments').n,
    migrations: db.all('SELECT name FROM schema_migrations ORDER BY name').map(row => row.name)
  }
  fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2))
  return { dir: target, ...manifest }
}
const countFiles = dir => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, entry) => n + (entry.isDirectory() ? countFiles(path.join(dir, entry.name)) : 1), 0)

// Tables that carry an organisation's own records. Sessions, invites and idempotency keys hold secrets or
// replay data and are left out; password hashes are never exported.
const EXPORT_TABLES = ['shipments', 'requirement_evaluations', 'evidence_records', 'attachments', 'documents', 'review_decisions', 'audit_events']

/** Everything one organisation has stored, as plain JSON an administrator can keep or take elsewhere. */
export function exportOrganization(db, organizationId) {
  const organization = db.get('SELECT id, name, created_at FROM organizations WHERE id = ?', organizationId)
  if (!organization) return null
  const expand = row => Object.fromEntries(Object.entries(row).map(([key, value]) => (key.endsWith('_json') ? [key.slice(0, -5), parseJson(value, null)] : [key, value])))
  const profile = db.get('SELECT exporter_json, preferences_json, updated_at FROM company_profiles WHERE organization_id = ?', organizationId)
  const out = {
    format: 'tradegrid-organisation-export', formatVersion: 1, exportedAt: now(),
    note: 'Attachments and generated PDFs are listed with their SHA-256 but their file content is not included; download them from each shipment.',
    organization, profile: profile ? expand(profile) : null,
    members: db.all('SELECT u.id, u.name, u.email, m.role, m.active, m.created_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? ORDER BY m.created_at', organizationId)
  }
  for (const table of EXPORT_TABLES) out[table] = db.all(`SELECT * FROM ${table} WHERE organization_id = ?`, organizationId).map(expand)
  const shipmentIds = new Set(out.shipments.map(row => row.id))
  out.shipment_products = db.all('SELECT p.* FROM shipment_products p JOIN shipments s ON s.id = p.shipment_id WHERE s.organization_id = ?', organizationId).filter(row => shipmentIds.has(row.shipment_id)).map(expand)
  for (const row of [...out.attachments, ...out.documents]) delete row.storage_key
  return out
}

/**
 * Account recovery by the person who runs the server, for when an organisation's only administrator is
 * locked out. Issues a one-hour, single-use token for the reset page; the password itself is never seen here.
 */
export function issueOperatorReset(db, email) {
  const user = db.get('SELECT id, email, active FROM users WHERE email = ?', String(email || '').trim().toLowerCase())
  if (!user) throw new Error('No account uses that email address.')
  if (!user.active) throw new Error('That account is deactivated.')
  const token = randomToken(24)
  const expiresAt = new Date(Date.now() + OPERATOR_RESET_TTL_MS).toISOString()
  db.tx(() => {
    db.run('INSERT INTO password_resets (id, user_id, token_hash, issued_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', newId('rst'), user.id, sha256(token), user.id, now(), expiresAt)
    for (const membership of db.all('SELECT organization_id FROM memberships WHERE user_id = ?', user.id)) {
      recordAudit(db, { organizationId: membership.organization_id, action: 'user.password_reset_issued_by_operator', resourceType: 'user', resourceId: user.id })
    }
  })
  return { token, email: user.email, expiresAt }
}

export function listAccounts(db) {
  return db.all(`SELECT o.name AS organization, u.email, u.name, m.role, m.active AS member_active, u.active AS user_active, m.created_at AS joined_at
    FROM memberships m JOIN users u ON u.id = m.user_id JOIN organizations o ON o.id = m.organization_id ORDER BY o.created_at, m.created_at`)
}
