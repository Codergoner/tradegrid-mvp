// Private file storage for evidence attachments and generated PDFs.
// Files live outside the web root under TRADEGRID_STORAGE_DIR, keyed by random ids, and are only served
// through authorised routes or short-lived signed links. Content is sniffed, not trusted by extension.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { badRequest, HttpError, newId, sha256 } from './http.js'
import { LIMITS } from '../shared/reference.js'

const SIGNATURES = [
  { type: 'application/pdf', ext: 'pdf', test: bytes => bytes.subarray(0, 5).toString('latin1') === '%PDF-' },
  { type: 'image/png', ext: 'png', test: bytes => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'image/jpeg', ext: 'jpg', test: bytes => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff }
]

export function createStorage({ dir = process.env.TRADEGRID_STORAGE_DIR || path.join(process.cwd(), 'data', 'storage'), secret = process.env.TRADEGRID_LINK_SECRET } = {}) {
  if (!secret) throw new Error('TRADEGRID_LINK_SECRET must be set to sign download links.')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const resolve = key => {
    if (!/^[a-z0-9_]+\/[a-z0-9_]+\/[a-zA-Z0-9_]+\.[a-z0-9]+$/.test(key)) throw new Error('Invalid storage key.')
    const target = path.join(dir, key)
    if (!target.startsWith(dir + path.sep)) throw new Error('Invalid storage key.')
    return target
  }
  return {
    dir,
    /** Validates and stores an upload. Returns metadata; throws 400/415/413 on bad input. */
    saveUpload(bytes, { organizationId, originalName, declaredType }) {
      if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw badRequest('The uploaded file is empty.')
      if (bytes.length > LIMITS.uploadBytes) throw new HttpError(413, `Attachments must be ${Math.round(LIMITS.uploadBytes / 1024 / 1024)} MB or smaller.`)
      const detected = SIGNATURES.find(signature => signature.test(bytes))
      if (!detected) throw new HttpError(415, 'Only PDF, PNG and JPEG files are accepted. The file content did not match a supported type.')
      if (declaredType && !declaredType.toLowerCase().startsWith(detected.type)) throw new HttpError(415, `The file content is ${detected.type} but was declared as ${declaredType}.`)
      const safeName = sanitizeFilename(originalName, detected.ext)
      const key = `${organizationId.replace(/[^a-z0-9_]/gi, '')}/${newId('att')}/${crypto.randomBytes(8).toString('hex')}.${detected.ext}`
      const target = resolve(key)
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
      fs.writeFileSync(target, bytes, { mode: 0o600 })
      return { storageKey: key, contentType: detected.type, size: bytes.length, sha256: sha256(bytes), originalName: safeName }
    },
    savePdf(bytes, { organizationId }) {
      const key = `${organizationId.replace(/[^a-z0-9_]/gi, '')}/${newId('doc')}/${crypto.randomBytes(8).toString('hex')}.pdf`
      const target = resolve(key)
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
      fs.writeFileSync(target, bytes, { mode: 0o600 })
      return { storageKey: key, size: bytes.length, sha256: sha256(bytes) }
    },
    read(key) { return fs.readFileSync(resolve(key)) },
    exists(key) { try { return fs.existsSync(resolve(key)) } catch { return false } },
    remove(key) { try { fs.rmSync(resolve(key), { force: true }) } catch { /* ignore */ } },
    /** Short-lived signed link token bound to the file id and organisation. */
    signLink({ fileId, organizationId, ttlMs = 5 * 60 * 1000 }) {
      const expires = Date.now() + ttlMs
      const payload = `${fileId}.${organizationId}.${expires}`
      const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url')
      return { token: `${expires}.${signature}`, expiresAt: new Date(expires).toISOString() }
    },
    verifyLink({ fileId, organizationId, token }) {
      if (typeof token !== 'string') return false
      const [expires, signature] = token.split('.')
      if (!expires || !signature || Number(expires) < Date.now()) return false
      const expected = crypto.createHmac('sha256', secret).update(`${fileId}.${organizationId}.${expires}`).digest('base64url')
      return expected.length === signature.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
    }
  }
}

export function sanitizeFilename(name, ext) {
  const base = String(name || 'attachment').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'attachment'
  return base.toLowerCase().endsWith(`.${ext}`) || (ext === 'jpg' && /\.jpe?g$/i.test(base)) ? base : `${base}.${ext}`
}
