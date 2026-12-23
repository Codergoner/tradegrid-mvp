// Express application factory. `createApp` is used by server/index.js and by the API tests.
import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDatabase, now, parseJson } from './db/index.js'
import { createStorage } from './storage.js'
import { HttpError, wrap, badRequest, notFound, pagination, requireObject, str, stableHash, newId, forbidden } from './http.js'
import { attachSession, requireAuth, csrfGuard, registerUser, loginUser, changePassword, createInvite, issuePasswordReset, completePasswordReset, revokeSession, sessionCookie, clearSessionCookie, presentAuth, defaultPreferences, normalizeEmail, validEmail } from './auth.js'
import { requirePermission, permissionsFor, can } from './permissions.js'
import { recordAudit, listAudit } from './audit.js'
import * as shipments from './services/shipments.js'
import * as documents from './services/documents.js'
import { rules, regulationSources, RULESET_VERSION, RULESET_REVIEWED, RULESET_NOTES, PREVIOUS_RULESETS, describeRule, registerStats } from '../shared/rules.js'
import { PROHIBITION_ORDER, prohibitionOrderStats } from '../shared/prohibition-match.js'
import { AGREEMENTS } from '../shared/fta.js'
import { CONTROLS } from '../shared/controls.js'
import { staticLibrary, explainShipment, answerTopic } from '../shared/assistant.js'
import { DESTINATION_COVERAGE, COUNTRIES, CURRENCIES, TRANSPORT_MODES, INCOTERMS, PRODUCT_CATEGORIES, UNITS, PACKAGE_TYPES, ZERO_VALUE_REASONS, ROLES, LIMITS, SHIPMENT_STATUS_LABELS, EVIDENCE_STATUS_LABELS, REPORTED_STATE_LABELS } from '../shared/reference.js'
import { billingConfig } from '../shared/billing.js'
import { deploymentConfig, canCreateOrganisation, exportOrganization } from './maintenance.js'
import { ORIGIN_COUNTRY } from '../shared/reference.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function createApp(options = {}) {
  const db = options.db || openDatabase(options.dbPath)
  const storage = options.storage || createStorage({ dir: options.storageDir, secret: options.linkSecret || process.env.TRADEGRID_LINK_SECRET })
  const fontBytes = options.fontBytes || new Uint8Array(fs.readFileSync(path.join(__dirname, '../assets/fonts/NotoSans-Regular.ttf')))
  const secureCookies = options.secureCookies ?? (process.env.TRADEGRID_SECURE_COOKIES === '1' || process.env.NODE_ENV === 'production')
  const allowedOrigins = (options.allowedOrigins || process.env.TRADEGRID_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
  // On Render the public address is known; accept it as this app's own origin even if the proxy rewrites the Host header.
  if (/^https:\/\/[a-z0-9.-]+$/i.test(process.env.RENDER_EXTERNAL_URL || '')) allowedOrigins.push(process.env.RENDER_EXTERNAL_URL)
  const deployment = { ...deploymentConfig(process.env), ...(options.deployment || {}) }
  shipments.ensureRulesetRegistered(db)

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', options.trustProxy ?? (process.env.TRADEGRID_TRUST_PROXY === '1'))
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('Cache-Control', 'no-store')
    if (secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'self' blob:; base-uri 'self'; form-action 'self'; frame-ancestors 'none'")
    next()
  })

  const api = express.Router()
  api.use(express.json({ limit: LIMITS.jsonBytes, strict: true, type: 'application/json' }))
  api.use(attachSession(db))
  api.use(csrfGuard({ allowedOrigins }))
  const ip = req => req.ip || req.socket?.remoteAddress || 'unknown'
  const setSession = (res, token) => res.setHeader('Set-Cookie', sessionCookie(token, { secure: secureCookies }))

  /** Idempotency for consequential POSTs: same key + same body replays the stored response; same key + different body is refused. */
  const idempotent = handler => wrap(async (req, res) => {
    const key = req.headers['idempotency-key']
    if (key === undefined) return handler(req, res)
    if (typeof key !== 'string' || key.length < 8 || key.length > 200) throw badRequest('Idempotency-Key must be 8–200 characters.')
    const requestHash = stableHash({ method: req.method, path: req.path, body: req.body ?? null })
    const existing = db.get('SELECT * FROM idempotency_keys WHERE organization_id = ? AND key = ?', req.auth.organizationId, key)
    if (existing) {
      if (existing.request_hash !== requestHash) throw new HttpError(422, 'This Idempotency-Key was already used with a different request.')
      return res.status(existing.status_code).json(parseJson(existing.response_json, {}))
    }
    const originalJson = res.json.bind(res)
    res.json = body => {
      if (res.statusCode < 500) db.run('INSERT OR IGNORE INTO idempotency_keys (organization_id, key, request_hash, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?)', req.auth.organizationId, key, requestHash, res.statusCode, JSON.stringify(body), now())
      return originalJson(body)
    }
    return handler(req, res)
  })

  // ---------- health & reference ----------
  api.get('/health', (_req, res) => res.json({ ok: true, storage: 'sqlite', rulesetVersion: RULESET_VERSION, time: now() }))
  api.get('/reference', (_req, res) => res.json({ originCountry: ORIGIN_COUNTRY, countries: COUNTRIES, destinationCoverage: DESTINATION_COVERAGE, currencies: CURRENCIES, modes: TRANSPORT_MODES, incoterms: INCOTERMS, productCategories: PRODUCT_CATEGORIES, units: UNITS, packageTypes: PACKAGE_TYPES, zeroValueReasons: ZERO_VALUE_REASONS, roles: ROLES, limits: LIMITS, shipmentStatusLabels: SHIPMENT_STATUS_LABELS, evidenceStatusLabels: EVIDENCE_STATUS_LABELS, reportedStateLabels: REPORTED_STATE_LABELS }))
  api.get('/regulations', (_req, res) => res.json({
    version: RULESET_VERSION, lastVerified: RULESET_REVIEWED, reviewed: RULESET_REVIEWED, notes: RULESET_NOTES, previous: PREVIOUS_RULESETS, coverage: DESTINATION_COVERAGE, countries: COUNTRIES,
    sources: regulationSources.map(source => ({ ...source, ruleIds: rules.filter(rule => [rule.sourceId, ...(rule.relatedSourceIds || [])].includes(source.id)).map(rule => rule.id) })),
    rules: rules.map(describeRule), agreements: AGREEMENTS, prohibitionOrder: { ...PROHIBITION_ORDER, ...prohibitionOrderStats() }, controls: CONTROLS.map(({ hs: _hs, ...control }) => control), stats: registerStats(),
    registered: db.all('SELECT version, reviewed_on, notes, first_seen_at FROM ruleset_versions ORDER BY first_seen_at')
  }))
  api.get('/billing/config', (_req, res) => res.json(billingConfig(process.env)))
  // Public, secret-free description of this deployment: who runs it, whether new organisations can sign up, whether plans are on sale.
  api.get('/config', (_req, res) => res.json({
    operator: { name: deployment.operatorName, supportEmail: deployment.supportEmail },
    registration: { mode: deployment.registration, canCreateOrganisation: canCreateOrganisation(db, deployment.registration) },
    storage: { ephemeral: Boolean(deployment.ephemeralStorage) },
    billing: { connected: billingConfig(process.env).connected }
  }))

  // ---------- auth ----------
  api.post('/auth/register', wrap((req, res) => {
    const body = requireObject(req.body)
    if (!body.inviteCode && !canCreateOrganisation(db, deployment.registration)) throw forbidden('New organisations cannot be created on this server. Ask your administrator for an invite code.')
    const { token, auth } = registerUser(db, body, { ip: ip(req) }); setSession(res, token); res.status(201).json(presentAuth(auth, permissionsFor(auth.role))) }))
  api.post('/auth/login', wrap((req, res) => { const { token, auth } = loginUser(db, requireObject(req.body), { ip: ip(req) }); setSession(res, token); res.json(presentAuth(auth, permissionsFor(auth.role))) }))
  api.post('/auth/logout', (req, res) => { if (req.sessionToken) revokeSession(db, req.sessionToken); res.setHeader('Set-Cookie', clearSessionCookie({ secure: secureCookies })); res.status(204).end() })
  api.get('/auth/me', (req, res) => (req.auth ? res.json(presentAuth(req.auth, permissionsFor(req.auth.role))) : res.status(401).json({ error: 'Not signed in.' })))
  api.post('/auth/change-password', requireAuth, wrap((req, res) => { changePassword(db, req.auth, requireObject(req.body)); res.setHeader('Set-Cookie', clearSessionCookie({ secure: secureCookies })); res.json({ ok: true, message: 'Password changed. Sign in again.' }) }))
  api.post('/auth/reset-password', wrap((req, res) => { completePasswordReset(db, requireObject(req.body), { ip: ip(req) }); res.json({ ok: true }) }))

  // ---------- organisation ----------
  api.get('/org/profile', requireAuth, wrap((req, res) => {
    const row = db.get('SELECT * FROM company_profiles WHERE organization_id = ?', req.auth.organizationId)
    res.json({ organization: { id: req.auth.organizationId, name: req.auth.organizationName }, exporter: parseJson(row?.exporter_json, {}), preferences: { ...defaultPreferences(), ...parseJson(row?.preferences_json, {}) }, updatedAt: row?.updated_at || null })
  }))
  api.put('/org/profile', requireAuth, requirePermission('org.settings'), wrap((req, res) => {
    const body = requireObject(req.body)
    const exporter = requireObject(body.exporter || {}, 'exporter')
    const cleanExporter = Object.fromEntries(['companyName', 'registrationNumber', 'address', 'contactPerson', 'email', 'phone'].map(key => [key, str(exporter[key], { max: key === 'address' ? LIMITS.text : LIMITS.shortText, label: key })]))
    cleanExporter.country = ORIGIN_COUNTRY
    if (cleanExporter.email && !validEmail(cleanExporter.email)) throw badRequest('Enter a valid exporter email.')
    const prefsIn = requireObject(body.preferences || {}, 'preferences')
    const preferences = { ...defaultPreferences() }
    for (const key of ['referencePrefix', 'invoicePrefix']) if (prefsIn[key] !== undefined) { const value = str(prefsIn[key], { max: 10, label: key }); if (!/^[A-Z0-9]{1,10}$/.test(value)) throw badRequest(`${key} must be 1–10 uppercase letters or digits.`); preferences[key] = value }
    if (prefsIn.defaultCurrency !== undefined) { if (!CURRENCIES.includes(prefsIn.defaultCurrency)) throw badRequest('Unsupported default currency.'); preferences.defaultCurrency = prefsIn.defaultCurrency }
    if (prefsIn.defaultIncoterm !== undefined) { if (!INCOTERMS[prefsIn.defaultIncoterm]) throw badRequest('Unsupported default trade term.'); preferences.defaultIncoterm = prefsIn.defaultIncoterm }
    if (prefsIn.defaultMode !== undefined) { if (!TRANSPORT_MODES.includes(prefsIn.defaultMode)) throw badRequest('Unsupported default transport mode.'); preferences.defaultMode = prefsIn.defaultMode }
    for (const key of ['invoiceNotes', 'packingNotes']) if (prefsIn[key] !== undefined) preferences[key] = str(prefsIn[key], { max: LIMITS.text, label: key })
    const organizationName = body.organizationName !== undefined ? str(body.organizationName, { max: 200, required: true, label: 'Organisation name' }) : null
    db.tx(() => {
      db.run('INSERT INTO company_profiles (organization_id, exporter_json, preferences_json, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(organization_id) DO UPDATE SET exporter_json = excluded.exporter_json, preferences_json = excluded.preferences_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at', req.auth.organizationId, JSON.stringify(cleanExporter), JSON.stringify(preferences), req.auth.userId, now())
      if (organizationName) db.run('UPDATE organizations SET name = ? WHERE id = ?', organizationName, req.auth.organizationId)
      recordAudit(db, { organizationId: req.auth.organizationId, actorUserId: req.auth.userId, action: 'organization.profile_updated', resourceType: 'organization', resourceId: req.auth.organizationId, metadata: { organizationName } })
    })
    res.json({ organization: { id: req.auth.organizationId, name: organizationName || req.auth.organizationName }, exporter: cleanExporter, preferences, updatedAt: now() })
  }))
  api.get('/org/members', requireAuth, wrap((req, res) => {
    const members = db.all('SELECT m.id AS membership_id, m.role, m.active, m.created_at, u.id, u.name, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? ORDER BY m.created_at', req.auth.organizationId)
      .map(m => ({ membershipId: m.membership_id, userId: m.id, name: m.name, email: m.email, role: m.role, active: Boolean(m.active), joinedAt: m.created_at }))
    const invites = can(req.auth.role, 'org.members') ? db.all('SELECT id, email, role, created_at, expires_at, accepted_at FROM invites WHERE organization_id = ? ORDER BY created_at DESC LIMIT 50', req.auth.organizationId).map(i => ({ id: i.id, email: i.email, role: i.role, createdAt: i.created_at, expiresAt: i.expires_at, acceptedAt: i.accepted_at, expired: !i.accepted_at && Date.parse(i.expires_at) < Date.now() })) : []
    res.json({ members, invites })
  }))
  api.post('/org/invites', requireAuth, requirePermission('org.members'), wrap((req, res) => res.status(201).json(createInvite(db, req.auth, requireObject(req.body)))))
  api.delete('/org/invites/:id', requireAuth, requirePermission('org.members'), wrap((req, res) => {
    const result = db.run('DELETE FROM invites WHERE id = ? AND organization_id = ? AND accepted_at IS NULL', req.params.id, req.auth.organizationId)
    if (!result.changes) throw notFound('Invite not found.')
    recordAudit(db, { organizationId: req.auth.organizationId, actorUserId: req.auth.userId, action: 'invite.revoked', resourceType: 'invite', resourceId: req.params.id })
    res.status(204).end()
  }))
  api.patch('/org/members/:userId', requireAuth, requirePermission('org.members'), wrap((req, res) => {
    const body = requireObject(req.body)
    const member = db.get('SELECT * FROM memberships WHERE organization_id = ? AND user_id = ?', req.auth.organizationId, req.params.userId)
    if (!member) throw notFound('Member not found.')
    const role = body.role !== undefined ? body.role : member.role
    const active = body.active !== undefined ? Boolean(body.active) : Boolean(member.active)
    if (!ROLES.includes(role)) throw badRequest('Choose a valid role.')
    const admins = db.get("SELECT COUNT(*) AS n FROM memberships WHERE organization_id = ? AND role = 'admin' AND active = 1", req.auth.organizationId).n
    if (member.role === 'admin' && member.active && (role !== 'admin' || !active) && admins <= 1) throw badRequest('An organisation needs at least one active administrator.')
    db.tx(() => {
      db.run('UPDATE memberships SET role = ?, active = ?, updated_at = ? WHERE id = ?', role, active ? 1 : 0, now(), member.id)
      if (!active) db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND organization_id = ? AND revoked_at IS NULL', now(), member.user_id, req.auth.organizationId)
      recordAudit(db, { organizationId: req.auth.organizationId, actorUserId: req.auth.userId, action: 'membership.updated', resourceType: 'user', resourceId: member.user_id, metadata: { role, active, previousRole: member.role } })
    })
    res.json({ userId: member.user_id, role, active })
  }))
  api.post('/org/members/:userId/password-reset', requireAuth, requirePermission('org.members'), wrap((req, res) => res.status(201).json(issuePasswordReset(db, req.auth, req.params.userId))))
  api.get('/org/export', requireAuth, requirePermission('org.settings'), wrap((req, res) => {
    const data = exportOrganization(db, req.auth.organizationId)
    recordAudit(db, { organizationId: req.auth.organizationId, actorUserId: req.auth.userId, action: 'organization.data_exported', resourceType: 'organization', resourceId: req.auth.organizationId, metadata: { shipments: data.shipments.length } })
    res.setHeader('Content-Disposition', `attachment; filename="tradegrid-export-${new Date().toISOString().slice(0, 10)}.json"`)
    res.json(data)
  }))
  api.get('/org/audit', requireAuth, requirePermission('audit.read'), wrap((req, res) => { const { page, pageSize, offset } = pagination(req.query, { defaultSize: 50 }); const result = listAudit(db, { organizationId: req.auth.organizationId, limit: pageSize, offset }); res.json({ ...result, page, pageSize }) }))

  // ---------- dashboard ----------
  api.get('/dashboard', requireAuth, requirePermission('shipments.read'), wrap((req, res) => {
    const data = shipments.dashboard(db, req.auth)
    const activity = listAudit(db, { organizationId: req.auth.organizationId, limit: 12, offset: 0 }).items
    const exporter = parseJson(db.get('SELECT exporter_json FROM company_profiles WHERE organization_id = ?', req.auth.organizationId)?.exporter_json, {})
    const profileMissing = [['registrationNumber', 'business registration number'], ['address', 'address']].filter(([key]) => !String(exporter[key] || '').trim()).map(([, label]) => label)
    res.json({ ...data, recentActivity: activity, setup: { profileMissing } })
  }))

  // ---------- shipments ----------
  api.get('/shipments', requireAuth, requirePermission('shipments.read'), wrap((req, res) => res.json(shipments.listShipments(db, req.auth, req.query, pagination(req.query)))))
  api.post('/shipments', requireAuth, requirePermission('shipments.write'), idempotent((req, res) => res.status(201).json(shipments.createShipment(db, req.auth, requireObject(req.body)))))
  api.get('/shipments/:id', requireAuth, requirePermission('shipments.read'), wrap((req, res) => res.json(shipments.getShipment(db, req.auth, req.params.id))))
  api.put('/shipments/:id', requireAuth, requirePermission('shipments.write'), wrap((req, res) => { const body = requireObject(req.body); res.json(shipments.updateShipment(db, req.auth, req.params.id, body, { expectedRevision: body.revision })) }))
  api.post('/shipments/:id/duplicate', requireAuth, requirePermission('shipments.write'), idempotent((req, res) => res.status(201).json(shipments.duplicateShipment(db, req.auth, req.params.id))))
  api.post('/shipments/:id/archive', requireAuth, requirePermission('shipments.archive'), wrap((req, res) => res.json(shipments.archiveShipment(db, req.auth, req.params.id))))
  api.post('/shipments/:id/restore', requireAuth, requirePermission('shipments.archive'), wrap((req, res) => res.json(shipments.archiveShipment(db, req.auth, req.params.id, { restore: true }))))
  api.post('/shipments/:id/evaluate', requireAuth, requirePermission('shipments.read'), wrap((req, res) => { shipments.evaluate(db, req.auth, req.params.id, { force: req.body?.force === true }); res.json(shipments.getShipment(db, req.auth, req.params.id)) }))
  api.post('/shipments/:id/submit', requireAuth, requirePermission('shipments.submit'), idempotent((req, res) => res.json(shipments.submitForReview(db, req.auth, req.params.id, req.body || {}))))
  api.post('/shipments/:id/withdraw', requireAuth, requirePermission('shipments.submit'), wrap((req, res) => res.json(shipments.withdrawFromReview(db, req.auth, req.params.id))))
  api.post('/shipments/:id/decision', requireAuth, requirePermission('review.decide'), idempotent((req, res) => res.json(shipments.recordDecision(db, req.auth, req.params.id, requireObject(req.body)))))
  api.get('/shipments/:id/activity', requireAuth, requirePermission('audit.read'), wrap((req, res) => {
    const shipment = shipments.getShipment(db, req.auth, req.params.id)
    const evidenceIds = shipment.requirements.map(r => r.evidence?.id).filter(Boolean)
    const documentIds = shipment.documents.map(d => d.id)
    const rows = db.all(`SELECT a.*, u.name AS actor_name, u.email AS actor_email FROM audit_events a LEFT JOIN users u ON u.id = a.actor_user_id WHERE a.organization_id = ? AND ((a.resource_type = 'shipment' AND a.resource_id = ?) OR (a.resource_type = 'evidence' AND a.resource_id IN (${evidenceIds.map(() => '?').join(',') || 'NULL'})) OR (a.resource_type = 'document' AND a.resource_id IN (${documentIds.map(() => '?').join(',') || 'NULL'}))) ORDER BY a.id DESC LIMIT 200`, req.auth.organizationId, shipment.id, ...evidenceIds, ...documentIds)
    res.json({ items: rows.map(row => ({ id: row.event_id, action: row.action, resourceType: row.resource_type, resourceId: row.resource_id, actor: row.actor_user_id ? { id: row.actor_user_id, name: row.actor_name, email: row.actor_email } : null, metadata: parseJson(row.metadata_json, {}), createdAt: row.created_at })) })
  }))
  api.get('/shipments/:id/explain', requireAuth, requirePermission('shipments.read'), wrap((req, res) => res.json(explainShipment(shipments.getShipment(db, req.auth, req.params.id)))))

  // ---------- evidence ----------
  api.put('/shipments/:id/evidence/:ruleId', requireAuth, requirePermission('evidence.submit'), wrap((req, res) => res.json(shipments.submitEvidence(db, req.auth, req.params.id, req.params.ruleId, requireObject(req.body)))))
  api.post('/shipments/:id/evidence/:ruleId/review', requireAuth, requirePermission('evidence.review'), wrap((req, res) => res.json(shipments.reviewEvidence(db, req.auth, req.params.id, req.params.ruleId, requireObject(req.body)))))
  api.post('/shipments/:id/evidence/:ruleId/attachments', requireAuth, requirePermission('evidence.submit'), express.raw({ type: () => true, limit: LIMITS.uploadBytes + 1024 }), wrap((req, res) => {
    const name = str(req.headers['x-file-name'] ? decodeURIComponent(String(req.headers['x-file-name'])) : 'attachment', { max: 200, label: 'File name' })
    res.status(201).json(shipments.addAttachment(db, req.auth, storage, req.params.id, req.params.ruleId, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), { originalName: name, declaredType: String(req.headers['content-type'] || '').split(';')[0] }))
  }))
  api.delete('/attachments/:id', requireAuth, requirePermission('evidence.submit'), wrap((req, res) => { shipments.removeAttachment(db, req.auth, storage, req.params.id); res.status(204).end() }))
  api.get('/attachments/:id/link', requireAuth, requirePermission('documents.read'), wrap((req, res) => {
    const attachment = db.get('SELECT id FROM attachments WHERE id = ? AND organization_id = ? AND deleted_at IS NULL', req.params.id, req.auth.organizationId)
    if (!attachment) throw notFound('Attachment not found.')
    const link = storage.signLink({ fileId: attachment.id, organizationId: req.auth.organizationId })
    res.json({ url: `/api/attachments/${attachment.id}/file?token=${encodeURIComponent(link.token)}`, expiresAt: link.expiresAt })
  }))
  api.get('/attachments/:id/file', wrap((req, res) => {
    const attachment = db.get('SELECT * FROM attachments WHERE id = ? AND deleted_at IS NULL', req.params.id)
    if (!attachment) throw notFound('Attachment not found.')
    const viaSession = req.auth && req.auth.organizationId === attachment.organization_id && can(req.auth.role, 'documents.read')
    const viaLink = storage.verifyLink({ fileId: attachment.id, organizationId: attachment.organization_id, token: req.query.token })
    if (!viaSession && !viaLink) throw forbidden('This download link is invalid or has expired.')
    if (!storage.exists(attachment.storage_key)) throw new HttpError(503, 'The stored file is unavailable.')
    recordAudit(db, { organizationId: attachment.organization_id, actorUserId: req.auth?.userId || null, action: 'evidence.attachment_downloaded', resourceType: 'evidence', resourceId: attachment.evidence_id, metadata: { attachmentId: attachment.id, viaLink: !viaSession } })
    res.setHeader('Content-Type', attachment.content_type); res.setHeader('Content-Disposition', `attachment; filename="${attachment.original_name.replace(/["\\]/g, '')}"`)
    res.send(storage.read(attachment.storage_key))
  }))

  // ---------- documents ----------
  api.get('/shipments/:id/documents/render', requireAuth, requirePermission('documents.read'), wrap((req, res) => res.json(documents.renderData(db, req.auth, req.params.id))))
  api.post('/shipments/:id/documents', requireAuth, requirePermission('documents.generate'), idempotent(async (req, res) => {
    const body = requireObject(req.body)
    if (body.finalize === true && !can(req.auth.role, 'documents.finalize')) throw forbidden('Your role cannot finalise documents.')
    res.status(201).json(await documents.generate(db, req.auth, storage, fontBytes, req.params.id, { type: body.type, finalize: body.finalize === true }))
  }))
  api.get('/shipments/:id/documents/package', requireAuth, requirePermission('documents.read'), wrap((req, res) => {
    const { bytes, filename } = documents.buildPackage(db, req.auth, storage, req.params.id)
    res.setHeader('Content-Type', 'application/zip'); res.setHeader('Content-Disposition', `attachment; filename="${filename}"`); res.send(bytes)
  }))
  api.get('/documents/:id/pdf', requireAuth, requirePermission('documents.read'), wrap((req, res) => {
    const { bytes, filename, superseded } = documents.readDocument(db, req.auth, storage, req.params.id)
    res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${filename}"`); res.setHeader('X-TradeGrid-Superseded', superseded ? '1' : '0'); res.send(Buffer.from(bytes))
  }))

  // ---------- assistant ----------
  api.get('/assistant/library', requireAuth, (_req, res) => res.json(staticLibrary()))
  api.get('/assistant/topic/:topic', requireAuth, (req, res) => { const answer = answerTopic(req.params.topic); answer ? res.json(answer) : res.status(404).json({ error: 'No reviewed guidance exists for that topic.' }) })

  api.use((_req, res) => res.status(404).json({ error: 'This API endpoint does not exist.' }))
  api.use((error, req, res, _next) => {
    if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' })
    if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) return res.status(400).json({ error: 'The request body is not valid JSON.' })
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message, ...error.extra })
    const reference = newId('err')
    console.error(`[${reference}] ${req.method} ${req.originalUrl}`, error) // eslint-disable-line no-console
    res.status(500).json({ error: 'Something went wrong on the server. Your entered information is still in the form; please try again.', reference })
  })
  app.use('/api', api)

  if (options.serveStatic !== false) {
    const dist = path.join(__dirname, '..', 'dist')
    app.use(express.static(dist, { index: false, setHeaders: res => res.setHeader('Cache-Control', 'public, max-age=3600') }))
    app.use((req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).end()
      if (!fs.existsSync(path.join(dist, 'index.html'))) return res.status(503).send('The frontend has not been built. Run "npm run build" first, or use "npm run dev".')
      res.setHeader('Cache-Control', 'no-store'); res.sendFile(path.join(dist, 'index.html'))
    })
  }
  return Object.assign(app, { db, storage, close: () => db.close() })
}
