// Test harness: boots the app on an ephemeral port with a temporary database and storage directory,
// and provides a tiny cookie-aware HTTP client.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../server/app.js'
import { openDatabase } from '../server/db/index.js'
import { createStorage } from '../server/storage.js'
import { emptyShipment } from '../shared/shipment.js'

export const fontBytes = new Uint8Array(fs.readFileSync(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url)))

export async function startServer(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradegrid-test-'))
  const db = openDatabase(path.join(dir, 'test.sqlite'))
  const storage = createStorage({ dir: path.join(dir, 'storage'), secret: 'test-secret-not-for-production' })
  const app = createApp({ db, storage, fontBytes, serveStatic: false, secureCookies: false, ...options })
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}`
  return {
    app, db, storage, dir, base,
    client: () => createClient(base),
    close: async () => { await new Promise(resolve => server.close(resolve)); db.close(); fs.rmSync(dir, { recursive: true, force: true }) }
  }
}

export function createClient(base) {
  let cookie = ''
  const request = async (method, url, { body, headers = {}, raw } = {}) => {
    const init = { method, headers: { 'X-Requested-With': 'TradeGrid', ...(cookie ? { Cookie: cookie } : {}), ...headers } }
    if (raw !== undefined) init.body = raw
    else if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body) }
    const response = await fetch(base + url, init)
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    const type = response.headers.get('content-type') || ''
    const data = type.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer())
    return { status: response.status, data, headers: response.headers }
  }
  return {
    get: (url, options) => request('GET', url, options), post: (url, body, options) => request('POST', url, { body, ...options }),
    put: (url, body, options) => request('PUT', url, { body, ...options }), patch: (url, body, options) => request('PATCH', url, { body, ...options }),
    delete: (url, options) => request('DELETE', url, options), upload: (url, bytes, headers) => request('POST', url, { raw: bytes, headers }),
    clearCookie: () => { cookie = '' }, get cookie() { return cookie }
  }
}

export async function registerOrg(client, { email, name = 'Test User', organizationName = 'Test Org (fictional)', password = 'correct-horse-battery' } = {}) {
  const res = await client.post('/api/auth/register', { email, name, password, organizationName })
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.data)}`)
  return res.data
}

export async function inviteAndJoin(adminClient, memberClient, { email, role, name = 'Member', password = 'another-strong-passphrase' }) {
  const invite = await adminClient.post('/api/org/invites', { email, role })
  if (invite.status !== 201) throw new Error(`invite failed: ${JSON.stringify(invite.data)}`)
  const res = await memberClient.post('/api/auth/register', { email, name, password, inviteCode: invite.data.code })
  if (res.status !== 201) throw new Error(`join failed: ${JSON.stringify(res.data)}`)
  return res.data
}

/** A complete, valid shipment to Singapore with two product lines. */
export function completeShipment(overrides = {}) {
  const s = emptyShipment()
  s.exporter = { companyName: 'Test Exporter Sdn. Bhd. (fictional)', registrationNumber: '000000-T', address: '1 Test Street, Shah Alam', country: 'Malaysia', contactPerson: 'Test Person', email: 'exporter@example.com', phone: '' }
  s.buyer = { companyName: 'Test Buyer Pte. Ltd. (fictional)', registrationNumber: '', address: '2 Test Road, Singapore', country: 'Singapore', contactPerson: 'Buyer Person', email: 'buyer@example.com', phone: '' }
  Object.assign(s.shipment, { destinationCountry: 'Singapore', mode: 'Sea', incoterm: 'FOB', namedPlace: 'FOB Port Klang', currency: 'USD', departureDate: '2027-01-10', arrivalDate: '2027-01-12', departurePoint: 'Port Klang', arrivalPoint: 'PSA Singapore', productCategory: 'General', preferentialTariff: false, screening: { strategicGoods: 'no', restrictedGoodsChecked: 'yes', plantOrAnimalMaterial: 'no', endUserKnown: 'yes', dangerousGoods: 'no', woodPackaging: 'no', halalClaim: 'no', healthCertificateRequested: 'no' } })
  s.products = [
    { name: 'Widget A', description: 'Steel widget, type A', sku: 'WA', hsCode: '7326.90', countryOfOrigin: 'Malaysia', quantity: '100', unit: 'pieces', unitPrice: '12.50', netWeight: '50', grossWeight: '55', packageCount: '5', packageType: 'Carton', screening: { hsConfirmed: true, strategicItem: 'no', plantOrAnimalMaterial: 'no' } },
    { name: 'Widget B', description: 'Steel widget, type B', sku: 'WB', hsCode: '7326.90', countryOfOrigin: 'Malaysia', quantity: '3', unit: 'pieces', unitPrice: '0.10', netWeight: '1.5', grossWeight: '2', packageCount: '1', packageType: 'Box', screening: { hsConfirmed: true, strategicItem: 'no', plantOrAnimalMaterial: 'no' } }
  ]
  return deepMerge(s, overrides)
}
function deepMerge(target, source) {
  for (const [key, value] of Object.entries(source)) target[key] = value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object' ? deepMerge(target[key], value) : value
  return target
}

export const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n')
export const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82])
