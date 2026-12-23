// Small HTTP helpers shared by routes: typed errors, ids, pagination, hashing.
import crypto from 'node:crypto'

export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra }
}
export const badRequest = (message, extra) => new HttpError(400, message, extra)
export const unauthorized = (message = 'Sign in to continue.') => new HttpError(401, message)
export const forbidden = (message = 'You do not have permission to do that.') => new HttpError(403, message)
export const notFound = (message = 'Not found.') => new HttpError(404, message)
export const conflict = (message, extra) => new HttpError(409, message, extra)
export const validationError = (issues, message = 'Some fields need attention.') => new HttpError(422, message, { fields: issues.map(i => ({ path: i.path, message: i.label, kind: i.kind || 'structural' })) })

export const newId = (prefix = '') => (prefix ? `${prefix}_` : '') + crypto.randomUUID().replace(/-/g, '').slice(0, 20)
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex')
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url')
export const stableHash = value => sha256(JSON.stringify(value))

/** Wraps an async route handler so thrown errors reach the error middleware. */
export const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)

export function pagination(query, { defaultSize = 20, maxSize = 100 } = {}) {
  const page = Math.max(1, Math.min(10000, parseInt(query.page, 10) || 1))
  const pageSize = Math.max(1, Math.min(maxSize, parseInt(query.pageSize, 10) || defaultSize))
  return { page, pageSize, offset: (page - 1) * pageSize }
}

export const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const requireObject = (value, label = 'Request body') => { if (!isPlainObject(value)) throw badRequest(`${label} must be a JSON object.`); return value }
export const str = (value, { max = 1000, required = false, label = 'value' } = {}) => {
  if (value === undefined || value === null || value === '') { if (required) throw badRequest(`${label} is required.`); return '' }
  if (typeof value !== 'string') throw badRequest(`${label} must be text.`)
  if (value.length > max) throw badRequest(`${label} must be at most ${max} characters.`)
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw badRequest(`${label} contains invalid control characters.`)
  return value.trim()
}
export const isoDate = (value, label = 'date') => {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw badRequest(`${label} must be a valid date (YYYY-MM-DD).`)
  return value
}
