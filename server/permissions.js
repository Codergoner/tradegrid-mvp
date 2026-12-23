// Server-side permission matrix. Every mutating route checks one of these; UI buttons are never the authority.
import { forbidden } from './http.js'

export const PERMISSIONS = {
  'shipments.read': ['admin', 'operations', 'reviewer', 'readonly'],
  'shipments.write': ['admin', 'operations'],
  'shipments.submit': ['admin', 'operations'],
  'shipments.archive': ['admin', 'operations'],
  'evidence.submit': ['admin', 'operations'],
  'evidence.review': ['admin', 'reviewer'],
  'review.decide': ['admin', 'reviewer'],
  'documents.read': ['admin', 'operations', 'reviewer', 'readonly'],
  'documents.generate': ['admin', 'operations'],
  'documents.finalize': ['admin', 'operations'],
  'org.settings': ['admin'],
  'org.members': ['admin'],
  'audit.read': ['admin', 'operations', 'reviewer', 'readonly']
}

export const can = (role, permission) => Boolean(PERMISSIONS[permission]?.includes(role))
export const permissionsFor = role => Object.keys(PERMISSIONS).filter(permission => can(role, permission))
export const requirePermission = permission => (req, _res, next) => {
  if (!req.auth) return next(forbidden('Sign in to continue.'))
  if (!can(req.auth.role, permission)) return next(forbidden(`Your role (${req.auth.role}) cannot ${permission.replace('.', ' ')}.`))
  next()
}
