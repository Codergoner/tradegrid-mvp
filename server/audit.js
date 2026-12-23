// Append-only application audit log. Rows can be inserted but never updated or deleted (DB triggers).
import { newId } from './http.js'
import { now, parseJson } from './db/index.js'

export function recordAudit(db, { organizationId = null, actorUserId = null, action, resourceType, resourceId = null, metadata = {} }) {
  const safeMetadata = redact(metadata)
  db.run('INSERT INTO audit_events (event_id, organization_id, actor_user_id, action, resource_type, resource_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    newId('evt'), organizationId, actorUserId, action, resourceType, resourceId, JSON.stringify(safeMetadata), now())
}

// Never log secrets or whole records; keep audit metadata to identifiers and summaries.
const SENSITIVE = /password|token|secret|cookie|authorization/i
function redact(value, depth = 0) {
  if (depth > 4) return '[truncated]'
  if (Array.isArray(value)) return value.slice(0, 50).map(item => redact(item, depth + 1))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, SENSITIVE.test(key) ? '[redacted]' : redact(item, depth + 1)]))
  if (typeof value === 'string' && value.length > 500) return value.slice(0, 500) + '…'
  return value
}

export function listAudit(db, { organizationId, resourceType, resourceId, limit = 50, offset = 0 }) {
  const where = ['organization_id = ?'], params = [organizationId]
  if (resourceType) { where.push('resource_type = ?'); params.push(resourceType) }
  if (resourceId) { where.push('resource_id = ?'); params.push(resourceId) }
  const rows = db.all(`SELECT a.*, u.name AS actor_name, u.email AS actor_email FROM audit_events a LEFT JOIN users u ON u.id = a.actor_user_id WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT ? OFFSET ?`, ...params, limit, offset)
  const total = db.get(`SELECT COUNT(*) AS n FROM audit_events WHERE ${where.join(' AND ')}`, ...params).n
  return { items: rows.map(presentAudit), total }
}

export const presentAudit = row => ({
  id: row.event_id, sequence: row.id, action: row.action, resourceType: row.resource_type, resourceId: row.resource_id,
  actor: row.actor_user_id ? { id: row.actor_user_id, name: row.actor_name, email: row.actor_email } : null,
  metadata: parseJson(row.metadata_json, {}), createdAt: row.created_at
})
