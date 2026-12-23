// Local authentication provider: scrypt password hashes, opaque session tokens in an HttpOnly cookie,
// organisation membership resolution, CSRF defence and DB-backed rate limiting.
import crypto from 'node:crypto'
import { HttpError, badRequest, unauthorized, forbidden, newId, randomToken, sha256, str } from './http.js'
import { now } from './db/index.js'
import { recordAudit } from './audit.js'
import { ROLES } from '../shared/reference.js'

export const SESSION_COOKIE = 'tg_session'
const SESSION_TTL_MS = 12 * 60 * 60 * 1000 // 12 hours
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const RESET_TTL_MS = 60 * 60 * 1000
const MIN_PASSWORD = 10

// ---------- passwords ----------
export function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
  return `scrypt$16384$8$1$${salt.toString('base64')}$${hash.toString('base64')}`
}
export function verifyPassword(password, stored) {
  try {
    const [algorithm, N, r, p, salt, hash] = stored.split('$')
    if (algorithm !== 'scrypt') return false
    const expected = Buffer.from(hash, 'base64')
    const actual = crypto.scryptSync(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(N), r: Number(r), p: Number(p) })
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
  } catch { return false }
}
export function checkPasswordStrength(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw badRequest(`Use a password of at least ${MIN_PASSWORD} characters.`)
  if (password.length > 200) throw badRequest('Password is too long.')
  if (/^(.)\1+$/.test(password) || /^(password|12345678|qwertyui)/i.test(password)) throw badRequest('Choose a less predictable password.')
}
export const normalizeEmail = value => str(value, { max: 200, required: true, label: 'Email' }).toLowerCase()
export const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

// ---------- cookies ----------
export function parseCookies(header = '') {
  const out = {}
  for (const part of String(header).split(';')) { const index = part.indexOf('='); if (index > 0) out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim()) }
  return out
}
export function sessionCookie(token, { secure, maxAgeMs = SESSION_TTL_MS } = {}) {
  const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(maxAgeMs / 1000)}`]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}
export const clearSessionCookie = ({ secure } = {}) => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`

// ---------- rate limiting (DB-backed fixed window) ----------
export function rateLimit(db, bucket, { limit, windowMs }) {
  const current = now()
  const row = db.get('SELECT count, window_start FROM rate_limits WHERE bucket = ?', bucket)
  if (!row || Date.parse(row.window_start) + windowMs < Date.now()) {
    db.run('INSERT INTO rate_limits (bucket, count, window_start) VALUES (?, 1, ?) ON CONFLICT(bucket) DO UPDATE SET count = 1, window_start = excluded.window_start', bucket, current)
    return
  }
  if (row.count >= limit) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.')
  db.run('UPDATE rate_limits SET count = count + 1 WHERE bucket = ?', bucket)
}

// ---------- sessions ----------
export function createSession(db, { userId, organizationId }) {
  const token = randomToken(32)
  const timestamp = now()
  db.run('INSERT INTO sessions (id, token_hash, user_id, organization_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    newId('ses'), sha256(token), userId, organizationId, timestamp, new Date(Date.now() + SESSION_TTL_MS).toISOString(), timestamp)
  return token
}
export function revokeSession(db, token) { if (token) db.run('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', now(), sha256(token)) }
export function revokeUserSessions(db, userId) { db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', now(), userId) }

export function resolveSession(db, token) {
  if (!token || typeof token !== 'string' || token.length > 200) return null
  const row = db.get(`SELECT s.id AS session_id, s.expires_at, s.last_seen_at, u.id AS user_id, u.email, u.name, u.active AS user_active, m.role, m.active AS member_active, o.id AS organization_id, o.name AS organization_name
    FROM sessions s JOIN users u ON u.id = s.user_id JOIN organizations o ON o.id = s.organization_id
    LEFT JOIN memberships m ON m.user_id = u.id AND m.organization_id = o.id
    WHERE s.token_hash = ? AND s.revoked_at IS NULL`, sha256(token))
  if (!row || Date.parse(row.expires_at) < Date.now() || !row.user_active || !row.member_active || !row.role) return null
  if (Date.now() - Date.parse(row.last_seen_at) > 60_000) db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', now(), row.session_id)
  return { sessionId: row.session_id, userId: row.user_id, email: row.email, name: row.name, role: row.role, organizationId: row.organization_id, organizationName: row.organization_name }
}

/** Express middleware: attaches req.auth when a valid session cookie is present. */
export const attachSession = db => (req, _res, next) => {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE]
  req.sessionToken = token || null
  req.auth = resolveSession(db, token)
  next()
}
export const requireAuth = (req, _res, next) => (req.auth ? next() : next(unauthorized()))

/** CSRF defence: state-changing requests need the custom header (cannot be sent cross-site without CORS approval) and a same-origin Origin when present. */
export const csrfGuard = ({ allowedOrigins = [] } = {}) => (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (req.headers['x-requested-with'] !== 'TradeGrid') return next(forbidden('Missing X-Requested-With header.'))
  const origin = req.headers.origin
  if (origin) {
    const host = req.headers.host
    const sameHost = (() => { try { return new URL(origin).host === host } catch { return false } })()
    if (!sameHost && !allowedOrigins.includes(origin)) return next(forbidden('Cross-origin request blocked.'))
  }
  next()
}

// ---------- registration, login, invites, password reset ----------
export function registerUser(db, { email, name, password, organizationName, inviteCode }, { ip = 'unknown' } = {}) {
  rateLimit(db, `register:${ip}`, { limit: 20, windowMs: 15 * 60 * 1000 })
  const cleanEmail = normalizeEmail(email)
  if (!validEmail(cleanEmail)) throw badRequest('Enter a valid email address.')
  const cleanName = str(name, { max: 200, required: true, label: 'Name' })
  checkPasswordStrength(password)
  const code = inviteCode ? str(inviteCode, { max: 200, label: 'Invite code' }) : ''
  const orgName = organizationName ? str(organizationName, { max: 200, label: 'Organisation name' }) : ''
  if (!code && !orgName) throw badRequest('Enter an organisation name to create a new workspace, or an invite code to join one.')
  return db.tx(() => {
    if (db.get('SELECT id FROM users WHERE email = ?', cleanEmail)) throw new HttpError(409, 'An account with this email already exists. Sign in instead.')
    const timestamp = now()
    const userId = newId('usr')
    db.run('INSERT INTO users (id, email, name, password_hash, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)', userId, cleanEmail, cleanName, hashPassword(password), timestamp, timestamp)
    let organizationId, role
    if (code) {
      const invite = db.get('SELECT * FROM invites WHERE code_hash = ?', sha256(code))
      if (!invite || invite.accepted_at || Date.parse(invite.expires_at) < Date.now()) throw badRequest('This invite code is invalid or has expired.')
      if (invite.email !== cleanEmail) throw badRequest('This invite was issued for a different email address.')
      organizationId = invite.organization_id; role = invite.role
      db.run('UPDATE invites SET accepted_at = ?, accepted_by = ? WHERE id = ?', timestamp, userId, invite.id)
    } else {
      organizationId = newId('org'); role = 'admin'
      db.run('INSERT INTO organizations (id, name, created_at) VALUES (?, ?, ?)', organizationId, orgName, timestamp)
      db.run('INSERT INTO company_profiles (organization_id, exporter_json, preferences_json, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)', organizationId, JSON.stringify({ companyName: orgName, registrationNumber: '', address: '', country: 'Malaysia', contactPerson: cleanName, email: cleanEmail, phone: '' }), JSON.stringify(defaultPreferences()), userId, timestamp)
      recordAudit(db, { organizationId, actorUserId: userId, action: 'organization.created', resourceType: 'organization', resourceId: organizationId, metadata: { name: orgName } })
    }
    db.run('INSERT INTO memberships (id, organization_id, user_id, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)', newId('mem'), organizationId, userId, role, timestamp, timestamp)
    recordAudit(db, { organizationId, actorUserId: userId, action: 'user.registered', resourceType: 'user', resourceId: userId, metadata: { role, viaInvite: Boolean(code) } })
    const token = createSession(db, { userId, organizationId })
    return { token, auth: resolveSession(db, token) }
  })
}

export function loginUser(db, { email, password }, { ip = 'unknown' } = {}) {
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
  rateLimit(db, `login:${ip}`, { limit: 30, windowMs: 15 * 60 * 1000 })
  if (cleanEmail) rateLimit(db, `login:${cleanEmail}`, { limit: 10, windowMs: 15 * 60 * 1000 })
  const user = cleanEmail ? db.get('SELECT * FROM users WHERE email = ?', cleanEmail) : null
  const ok = user && user.active && typeof password === 'string' && verifyPassword(password, user.password_hash)
  if (!ok) {
    // Burn comparable time when the user does not exist so timing does not reveal valid emails.
    if (!user) verifyPassword(String(password || ''), hashPassword('dummy-password'))
    throw unauthorized('Email or password is incorrect.')
  }
  const membership = db.get('SELECT organization_id FROM memberships WHERE user_id = ? AND active = 1 ORDER BY created_at ASC LIMIT 1', user.id)
  if (!membership) throw forbidden('Your account is not an active member of any organisation.')
  const token = createSession(db, { userId: user.id, organizationId: membership.organization_id })
  recordAudit(db, { organizationId: membership.organization_id, actorUserId: user.id, action: 'user.signed_in', resourceType: 'user', resourceId: user.id })
  return { token, auth: resolveSession(db, token) }
}

export function changePassword(db, auth, { currentPassword, newPassword }) {
  const user = db.get('SELECT * FROM users WHERE id = ?', auth.userId)
  if (!verifyPassword(String(currentPassword || ''), user.password_hash)) throw badRequest('Current password is incorrect.')
  checkPasswordStrength(newPassword)
  db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(newPassword), now(), user.id)
  revokeUserSessions(db, user.id)
  recordAudit(db, { organizationId: auth.organizationId, actorUserId: user.id, action: 'user.password_changed', resourceType: 'user', resourceId: user.id })
}

export function createInvite(db, auth, { email, role }) {
  const cleanEmail = normalizeEmail(email)
  if (!validEmail(cleanEmail)) throw badRequest('Enter a valid email address.')
  if (!ROLES.includes(role)) throw badRequest('Choose a valid role.')
  const existing = db.get('SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? AND u.email = ?', auth.organizationId, cleanEmail)
  if (existing) throw new HttpError(409, 'That person is already a member of this organisation.')
  const code = randomToken(18)
  const timestamp = now()
  const id = newId('inv')
  db.run('INSERT INTO invites (id, organization_id, email, role, code_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, auth.organizationId, cleanEmail, role, sha256(code), auth.userId, timestamp, new Date(Date.now() + INVITE_TTL_MS).toISOString())
  recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'invite.created', resourceType: 'invite', resourceId: id, metadata: { email: cleanEmail, role } })
  // The code is shown once to the administrator, who passes it on. No email delivery is configured.
  return { id, email: cleanEmail, role, code, expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString() }
}

export function issuePasswordReset(db, auth, userId) {
  const member = db.get('SELECT u.id, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? AND m.user_id = ?', auth.organizationId, userId)
  if (!member) throw new HttpError(404, 'Member not found.')
  const token = randomToken(24)
  const id = newId('rst')
  db.run('INSERT INTO password_resets (id, user_id, token_hash, issued_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', id, member.id, sha256(token), auth.userId, now(), new Date(Date.now() + RESET_TTL_MS).toISOString())
  recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'user.password_reset_issued', resourceType: 'user', resourceId: member.id })
  return { token, email: member.email, expiresAt: new Date(Date.now() + RESET_TTL_MS).toISOString() }
}

export function completePasswordReset(db, { token, password }, { ip = 'unknown' } = {}) {
  rateLimit(db, `reset:${ip}`, { limit: 10, windowMs: 15 * 60 * 1000 })
  const row = typeof token === 'string' && token.length < 200 ? db.get('SELECT * FROM password_resets WHERE token_hash = ?', sha256(token)) : null
  if (!row || row.used_at || Date.parse(row.expires_at) < Date.now()) throw badRequest('This reset link is invalid or has expired.')
  checkPasswordStrength(password)
  db.tx(() => {
    db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(password), now(), row.user_id)
    db.run('UPDATE password_resets SET used_at = ? WHERE id = ?', now(), row.id)
    revokeUserSessions(db, row.user_id)
    recordAudit(db, { actorUserId: row.user_id, action: 'user.password_reset_completed', resourceType: 'user', resourceId: row.user_id })
  })
}

export const defaultPreferences = () => ({ referencePrefix: 'TG', invoicePrefix: 'INV', defaultCurrency: 'USD', defaultIncoterm: 'FOB', defaultMode: 'Sea', invoiceNotes: '', packingNotes: '' })
export const presentAuth = (auth, permissions) => ({ user: { id: auth.userId, email: auth.email, name: auth.name }, organization: { id: auth.organizationId, name: auth.organizationName }, role: auth.role, permissions })
