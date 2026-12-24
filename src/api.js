// Thin API client. Every state-changing call carries the CSRF header; errors are normalised to { status, message, fields }.
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `Request failed (${status})`)
    this.status = status; this.body = body || {}; this.fields = body?.fields || []; this.extra = body
  }
  fieldMessage(path) { return this.fields.find(f => f.path === path)?.message }
}

// A 401 from anywhere except the sign-in endpoints means the session ended (expired, revoked, or the server's data was reset).
// The app listens for this event and returns to the sign-in page instead of leaving the user on a page that cannot load;
// `write` tells it the user was saving something, so it keeps the page and what was typed.
export const SIGNED_OUT_EVENT = 'tradegrid:signed-out'
const announceSignedOut = (method, url) => { if (!String(url).startsWith('/api/auth/')) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: { write: method !== 'GET' } })) }

async function request(method, url, { body, raw, headers = {}, idempotencyKey } = {}) {
  const init = { method, headers: { 'X-Requested-With': 'TradeGrid', ...headers }, credentials: 'same-origin' }
  if (idempotencyKey) init.headers['Idempotency-Key'] = idempotencyKey
  if (raw !== undefined) init.body = raw
  else if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body) }
  let response
  try { response = await fetch(url, init) } catch { throw new ApiError(0, { error: 'Could not reach the server. Check your connection and try again; nothing you typed has been lost.' }) }
  const type = response.headers.get('content-type') || ''
  if (response.status === 204) return null
  if (type.includes('application/json')) {
    const data = await response.json()
    if (!response.ok) { if (response.status === 401) announceSignedOut(method, url); throw new ApiError(response.status, data) }
    return data
  }
  if (!response.ok) throw new ApiError(response.status, { error: `Request failed (${response.status}).` })
  return response
}

export const api = {
  get: url => request('GET', url),
  post: (url, body, options) => request('POST', url, { body: body ?? {}, ...options }),
  put: (url, body, options) => request('PUT', url, { body, ...options }),
  patch: (url, body, options) => request('PATCH', url, { body, ...options }),
  delete: url => request('DELETE', url),
  upload: (url, file) => request('POST', url, { raw: file, headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name || 'attachment') } }),
  async download(url, filename) {
    const response = await request('GET', url)
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a'); anchor.href = objectUrl; anchor.download = filename || ''; document.body.appendChild(anchor); anchor.click(); anchor.remove()
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    return response.headers
  },
  async openInNewTab(url) {
    const response = await request('GET', url)
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)
    window.open(objectUrl, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(objectUrl), 120_000)
  }
}

export const newIdempotencyKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
export const qs = params => { const search = new URLSearchParams(); for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') search.set(key, value); const text = search.toString(); return text ? `?${text}` : '' }
