// Development seed. Every record is clearly fictional: example.com emails, placeholder registration numbers,
// "fictional" in company names. Nothing implies real customers, government approval or actual trade.
// Usage: node server/seed.js   (honours TRADEGRID_DB_PATH / TRADEGRID_STORAGE_DIR / .env)
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { openDatabase } from './db/index.js'
import { createStorage } from './storage.js'
import { registerUser, hashPassword } from './auth.js'
import { newId } from './http.js'
import { now } from './db/index.js'
import { assertSeedAllowed } from './maintenance.js'
import * as shipments from './services/shipments.js'
import * as documents from './services/documents.js'
import { emptyShipment } from '../shared/shipment.js'

export const SEED_PASSWORD = 'tradegrid-demo-2026'
export const SEED_USERS = [
  { email: 'admin@example.com', name: 'Aisha Admin (fictional)', role: 'admin' },
  { email: 'ops@example.com', name: 'Omar Operations (fictional)', role: 'operations' },
  { email: 'reviewer@example.com', name: 'Rina Reviewer (fictional)', role: 'reviewer' },
  { email: 'viewer@example.com', name: 'Vikram Viewer (fictional)', role: 'readonly' }
]

export async function seed({ db, storage, fontBytes, log = () => {} }) {
  if (db.get('SELECT id FROM users WHERE email = ?', 'admin@example.com')) { log('Seed data already present; nothing to do.'); return summary(db) }
  const { auth: admin } = registerUser(db, { email: 'admin@example.com', name: SEED_USERS[0].name, password: SEED_PASSWORD, organizationName: 'Contoh Exports Sdn. Bhd. (fictional)' })
  const org = admin.organizationId
  db.run('UPDATE company_profiles SET exporter_json = ?, preferences_json = ? WHERE organization_id = ?', JSON.stringify({ companyName: 'Contoh Exports Sdn. Bhd. (fictional)', registrationNumber: '000000-X (fictional)', address: '1 Jalan Contoh, 40000 Shah Alam, Selangor', country: 'Malaysia', contactPerson: 'Aisha Admin (fictional)', email: 'exports@example.com', phone: '+60 3 0000 0000' }), JSON.stringify({ referencePrefix: 'TG', invoicePrefix: 'INV', defaultCurrency: 'USD', defaultIncoterm: 'FOB', defaultMode: 'Sea', invoiceNotes: 'Fictional seed data for demonstration only.', packingNotes: '' }), org)
  const auths = { admin }
  for (const user of SEED_USERS.slice(1)) {
    const timestamp = now(), id = newId('usr')
    db.run('INSERT INTO users (id, email, name, password_hash, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)', id, user.email, user.name, hashPassword(SEED_PASSWORD), timestamp, timestamp)
    db.run('INSERT INTO memberships (id, organization_id, user_id, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)', newId('mem'), org, id, user.role, timestamp, timestamp)
    auths[user.role] = { userId: id, email: user.email, name: user.name, role: user.role, organizationId: org, organizationName: admin.organizationName }
  }
  const ops = auths.operations, reviewer = auths.reviewer
  const exporter = { companyName: 'Contoh Exports Sdn. Bhd. (fictional)', registrationNumber: '000000-X (fictional)', address: '1 Jalan Contoh, 40000 Shah Alam, Selangor', country: 'Malaysia', contactPerson: 'Omar Operations (fictional)', email: 'exports@example.com', phone: '+60 3 0000 0000' }

  const CLEAN = { strategicGoods: 'no', restrictedGoodsChecked: 'yes', plantOrAnimalMaterial: 'no', endUserKnown: 'yes', dangerousGoods: 'no', woodPackaging: 'no', halalClaim: 'no', healthCertificateRequested: 'no' }
  const party = (companyName, address, country, contactPerson, email) => ({ companyName, registrationNumber: '', address, country, contactPerson, email, phone: '' })
  const item = (name, description, sku, hsCode, quantity, unit, unitPrice, netWeight, grossWeight, packageCount, packageType, screening = {}) => ({ name, description, sku, hsCode, countryOfOrigin: 'Malaysia', quantity, unit, unitPrice, netWeight, grossWeight, packageCount, packageType, screening: { hsConfirmed: Boolean(hsCode), strategicItem: 'no', plantOrAnimalMaterial: 'no', controls: {}, ...screening } })
  const build = ({ buyer, route, screening = {}, products, charges = [] }) => {
    const record = emptyShipment()
    Object.assign(record, { exporter, buyer, consignee: { sameAsBuyer: true, companyName: '', registrationNumber: '', address: '', country: '', contactPerson: '', email: '', phone: '' } })
    Object.assign(record.shipment, { destinationCountry: buyer.country, currency: 'USD', paymentTerms: 'Bank transfer within 30 days of invoice', ...route, screening: { ...CLEAN, ...screening } })
    record.products = products; record.charges = charges
    return record
  }
  // What the exporter reports for each requirement. Anything not listed gets the default for its evidence kind.
  const reported = (requirement, overrides) => overrides[requirement.ruleId] || (requirement.evidenceSpec?.kind === 'handoff'
    ? { reportedState: 'in_progress', referenceNumber: '', note: 'Importer confirmed it will handle this at destination (fictional seed).' }
    : requirement.evidenceSpec?.kind === 'screening' || requirement.evidenceSpec?.kind === 'internal'
      ? { reportedState: 'not_required', referenceNumber: '', issuedOn: pastDate(4), note: 'Checked and recorded by O. Operations (fictional seed).' }
      : { reportedState: 'issued', referenceNumber: `${requirement.ruleId.replace(/^(MY|DEST)-/, '')}-FICTIONAL-0001`, issuedOn: pastDate(3), expiresOn: futureDate(300), note: 'Reference recorded as reported by the exporter (fictional seed).' })
  const needsEvidence = view => view.requirements.filter(r => r.applicability === 'applies' && !r.advisory && r.ruleId !== 'MY-COMMERCIAL-DOCUMENTS')
  const finaliseDocuments = async id => {
    await documents.generate(db, ops, storage, fontBytes, id, { type: 'commercial-invoice', finalize: false })
    await documents.generate(db, ops, storage, fontBytes, id, { type: 'commercial-invoice', finalize: true })
    await documents.generate(db, ops, storage, fontBytes, id, { type: 'packing-list', finalize: true })
  }

  // 1. Complete shipment taken all the way to an internally approved document package (processed food to Singapore under ATIGA).
  let shipment = shipments.createShipment(db, ops, build({
    buyer: { ...party('Sample Fine Foods Pte. Ltd. (fictional)', '10 Example Road, Singapore 000000', 'Singapore', 'Lee Example', 'buyer@example.com'), phone: '+65 0000 0000' },
    route: { mode: 'Land', incoterm: 'DAP', namedPlace: 'DAP 10 Example Road, Singapore', currency: 'SGD', departureDate: futureDate(12), arrivalDate: futureDate(13), departurePoint: 'Sultan Iskandar Building, Johor Bahru', arrivalPoint: 'Tuas Checkpoint', productCategory: 'Food', originClaim: 'ATIGA', preferentialTariff: true },
    products: [
      item('Instant white coffee (3-in-1)', 'Instant white coffee sachets, 15 sachets per box, 36 boxes per carton', 'CF-001', '2101.12', '480', 'boxes', '6.80', '172.8', '196.5', '40', 'Carton'),
      item('Chocolate wafer biscuits', 'Chocolate-coated wafer biscuits, 150 g packs, 24 packs per carton', 'BS-014', '1905.32', '720', 'pieces', '2.10', '108', '131.4', '30', 'Carton')
    ],
    charges: [{ description: 'Inland transport to Johor Bahru (as agreed)', amount: '120.00' }]
  }))
  log(`Created ${shipment.reference}`)
  const approvedEvidence = {
    'MY-HS-CLASSIFICATION': { reportedState: 'not_required', referenceNumber: 'Agent advice EX-0001 (fictional)', note: 'Codes confirmed with the appointed agent.' },
    'MY-CUSTOMS-K2-DECLARATION': { reportedState: 'accepted', referenceNumber: 'K2-FICTIONAL-0001', issuedOn: pastDate(2), note: 'Lodged by the appointed agent; acceptance reference recorded as reported.' },
    'MY-PROHIBITED-RESTRICTED-SCREENING': { reportedState: 'not_required', referenceNumber: '', issuedOn: pastDate(5), note: 'Screened against the schedules of P.U.(A) 122/2023 by O. Operations; no item prints these codes.' },
    'MY-PREFERENTIAL-ORIGIN': { reportedState: 'issued', referenceNumber: 'EFORMD-FICTIONAL-0001', issuedOn: pastDate(3), expiresOn: futureDate(360), note: 'e-Form D approved in ePCO (fictional reference).' },
    'MY-TRANSPORT-DOCUMENT': { reportedState: 'issued', referenceNumber: 'CN-FICTIONAL-0001', issuedOn: pastDate(1), note: 'Road consignment note from the haulier.' },
    'DEST-IMPORT-REQUIREMENTS': { reportedState: 'in_progress', referenceNumber: '', note: 'Importer confirmed its Declaring Agent will apply for the TradeNet permit on arrival.' }
  }
  shipments.evaluate(db, ops, shipment.id)
  shipment = shipments.getShipment(db, ops, shipment.id)
  for (const requirement of needsEvidence(shipment)) shipments.submitEvidence(db, ops, shipment.id, requirement.ruleId, reported(requirement, approvedEvidence))
  await finaliseDocuments(shipment.id)
  shipment = shipments.submitForReview(db, ops, shipment.id, { comment: 'Ready for review (fictional seed).' })
  for (const requirement of needsEvidence(shipment)) shipments.reviewEvidence(db, reviewer, shipment.id, requirement.ruleId, { action: 'verify', comment: 'Checked against the recorded references (fictional).' })
  shipments.reviewEvidence(db, reviewer, shipment.id, 'MY-COMMERCIAL-DOCUMENTS', { action: 'verify', comment: 'Invoice and packing list match the record.' })
  shipments.recordDecision(db, reviewer, shipment.id, { decision: 'approved', comment: 'Internal document package approved (fictional seed). Not a customs clearance.' })
  log(`Approved ${shipment.reference}`)

  // 2. Licensed commodity waiting for a reviewer: crude palm oil to the Netherlands (MPOB licence, export duty, MAQIS, EU deforestation rules).
  shipment = shipments.createShipment(db, ops, build({
    buyer: party('Sample Oleo B.V. (fictional)', '1 Voorbeeldweg, 3011 Rotterdam', 'Netherlands', 'Jan Voorbeeld', 'oleo@example.com'),
    route: { mode: 'Sea', incoterm: 'FOB', namedPlace: 'FOB Port Klang', departureDate: futureDate(18), arrivalDate: futureDate(46), departurePoint: 'Port Klang (Westports)', arrivalPoint: 'Rotterdam', productCategory: 'Agriculture' },
    screening: { plantOrAnimalMaterial: 'yes' },
    products: [item('Crude palm oil', 'Crude palm oil in flexitank, FFA 5% max', 'CPO-FT', '1511.10', '21', 'tonnes', '905.00', '21000', '21350', '1', 'Other', { plantOrAnimalMaterial: 'yes' })]
  }))
  shipments.evaluate(db, ops, shipment.id)
  shipment = shipments.getShipment(db, ops, shipment.id)
  const palmEvidence = {
    'MY-MPOB-PALM-OIL': { reportedState: 'issued', referenceNumber: 'MPOB-FICTIONAL-0001', issuedOn: pastDate(120), expiresOn: futureDate(245), note: 'MPOB export licence held by the exporter (fictional reference).' },
    'MY-EXPORT-DUTY': { reportedState: 'in_progress', referenceNumber: '', note: 'Duty to be assessed on the gazetted value for the month of export.' },
    'DEST-EU-EUDR': { reportedState: 'in_progress', referenceNumber: '', note: 'Geolocation data for the supplying estates sent to the importer for its due diligence statement.' }
  }
  for (const requirement of needsEvidence(shipment)) shipments.submitEvidence(db, ops, shipment.id, requirement.ruleId, reported(requirement, palmEvidence))
  await finaliseDocuments(shipment.id)
  shipment = shipments.submitForReview(db, ops, shipment.id, { comment: 'Licence and references recorded; export duty still to be assessed (fictional seed).' })
  log(`Submitted ${shipment.reference} for review`)

  // 3. Draft with a goods licence the exporter has not dealt with yet: examination gloves to the United States.
  shipment = shipments.createShipment(db, ops, build({
    buyer: party('Sample Medical Supply Inc. (fictional)', '100 Example Avenue, Los Angeles, CA 90001', 'United States', 'Dana Example', 'medical@example.com'),
    route: { mode: 'Sea', incoterm: 'FOB', namedPlace: 'FOB Port Klang', departureDate: futureDate(25), arrivalDate: futureDate(50), departurePoint: 'Port Klang (Northport)', arrivalPoint: 'Long Beach', productCategory: 'General', originClaim: 'NON_PREFERENTIAL' },
    screening: { woodPackaging: 'yes' },
    products: [item('Nitrile examination gloves', 'Powder-free nitrile examination gloves, 100 pieces per box, 10 boxes per carton', 'GLV-N100', '4015.12', '2000', 'cartons', '21.50', '11200', '12400', '2000', 'Carton')]
  }))
  log(`Created ${shipment.reference}`)

  // 4. Draft with information missing and unknown requirements (sea freight to Thailand, electronics, no HS code yet).
  const draft = build({
    buyer: party('Sample Habitat Co., Ltd. (fictional)', '88 Example Road, Bangkok 10110', 'Thailand', 'Pim Example', 'importer@example.com'),
    route: { mode: 'Sea', incoterm: 'FOB', namedPlace: 'FOB Port Klang', departureDate: futureDate(20), arrivalDate: futureDate(26), departurePoint: '', arrivalPoint: 'Laem Chabang', productCategory: 'Electronics', paymentTerms: '' },
    screening: Object.fromEntries(Object.keys(CLEAN).map(key => [key, 'unknown'])),
    products: [item('Industrial sensor modules', 'Temperature and humidity sensor modules for HVAC control panels', 'SEN-200', '', '1200', 'pieces', '14.25', '96', '118', '12', 'Carton', { strategicItem: 'unknown', plantOrAnimalMaterial: 'unknown' })]
  })
  shipment = shipments.createShipment(db, ops, draft)
  log(`Created draft ${shipment.reference}`)

  // 5. Destination without an import-side profile: recorded, but flagged for manual review (air freight to Bangladesh).
  shipment = shipments.createShipment(db, ops, build({
    buyer: party('Sample Textiles Ltd. (fictional)', '1 Example Road, Dhaka 1212', 'Bangladesh', 'Rahim Example', 'textiles@example.com'),
    route: { mode: 'Air', incoterm: 'CPT', namedPlace: 'CPT Hazrat Shahjalal International Airport', departureDate: futureDate(8), arrivalDate: futureDate(9), departurePoint: 'KLIA', arrivalPoint: 'Dhaka', productCategory: 'Textiles' },
    products: [item('Batik cotton fabric', 'Hand-printed batik cotton fabric, 45 m rolls', 'BTK-45', '5208.52', '60', 'rolls', '85.00', '540', '575', '15', 'Bale')]
  }))
  log(`Created shipment to a destination without a profile ${shipment.reference}`)
  return summary(db)
}

const futureDate = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
const pastDate = days => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
const summary = db => ({ users: db.get('SELECT COUNT(*) AS n FROM users').n, shipments: db.get('SELECT COUNT(*) AS n FROM shipments').n })

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dotenv = path.join(process.cwd(), '.env')
  if (fs.existsSync(dotenv)) for (const line of fs.readFileSync(dotenv, 'utf8').split('\n')) { const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2') }
  try { assertSeedAllowed(process.env, process.argv.slice(2)) } catch (error) { console.error(error.message); process.exit(1) }
  process.env.TRADEGRID_LINK_SECRET ||= crypto.randomBytes(32).toString('hex')
  const db = openDatabase()
  const storage = createStorage()
  const fontBytes = new Uint8Array(fs.readFileSync(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url)))
  seed({ db, storage, fontBytes, log: console.log }).then(result => { console.log(`Seed complete: ${result.users} users, ${result.shipments} shipments. Sign in with any of ${SEED_USERS.map(u => u.email).join(', ')} and password "${SEED_PASSWORD}".`); db.close() }).catch(error => { console.error(error); process.exit(1) })
}
