import test from 'node:test'
import assert from 'node:assert/strict'
import { shipmentIssues, structuralIssues, completenessIssues, lineTotal, goodsTotal, invoiceTotal, packingTotals, normalizeShipmentInput, materialFingerprint, emptyShipment } from '../shared/shipment.js'
import { legacyToShipment, legacyRecords } from '../shared/legacy.js'
import { completeShipment } from './helpers.js'

test('a complete shipment has no structural or completeness issues', () => {
  assert.deepEqual(shipmentIssues(completeShipment(), { level: 'complete' }), [])
})

test('drafts can be structurally valid while incomplete; completeness lists every required field', () => {
  const empty = emptyShipment()
  assert.equal(structuralIssues(empty).length, 0)
  const missing = completenessIssues(empty).map(i => i.path)
  for (const path of ['exporter.companyName', 'buyer.email', 'shipment.departureDate', 'products[0].hsCode', 'products[0].quantity']) assert.ok(missing.includes(path), path)
})

test('whitespace-only required values do not count as meaningful', () => {
  const s = completeShipment({ exporter: { companyName: '   ' } })
  assert.ok(completenessIssues(s).some(i => i.path === 'exporter.companyName'))
})

test('rejects negative prices and weights, zero quantities, non-integer package counts and gross < net', () => {
  const s = completeShipment()
  s.products[0].unitPrice = '-1'; s.products[0].netWeight = '-5'; s.products[0].quantity = '0'; s.products[0].packageCount = '1.5'
  s.products[1].grossWeight = '1'; s.products[1].netWeight = '2'
  const paths = structuralIssues(s).map(i => i.path)
  for (const path of ['products[0].unitPrice', 'products[0].netWeight', 'products[0].quantity', 'products[0].packageCount', 'products[1].grossWeight']) assert.ok(paths.includes(path), path)
})

test('non-finite and out-of-range numbers are rejected', () => {
  const s = completeShipment()
  s.products[0].quantity = 'Infinity'; s.products[1].unitPrice = '1e12'
  const paths = structuralIssues(s).map(i => i.path)
  assert.ok(paths.includes('products[0].quantity')); assert.ok(paths.includes('products[1].unitPrice'))
})

test('zero-value goods need an explicit supported reason', () => {
  const s = completeShipment(); s.products[0].unitPrice = '0'
  assert.ok(structuralIssues(s).some(i => i.path === 'zeroValueReason'))
  s.zeroValueReason = 'sample'
  assert.ok(!structuralIssues(s).some(i => i.path === 'zeroValueReason'))
  s.zeroValueReason = 'because'
  assert.ok(structuralIssues(s).some(i => i.path === 'zeroValueReason'))
})

test('arrival before departure, unsupported currency/country/mode and sea-only incoterms on air are rejected', () => {
  const s = completeShipment({ shipment: { arrivalDate: '2026-12-31', currency: 'XXX', destinationCountry: 'Narnia', mode: 'Air', incoterm: 'FOB' } })
  const paths = structuralIssues(s).map(i => i.path)
  for (const path of ['shipment.arrivalDate', 'shipment.currency', 'shipment.destinationCountry', 'shipment.incoterm']) assert.ok(paths.includes(path), path)
  const ok = completeShipment({ shipment: { mode: 'Air', incoterm: 'FCA' } })
  assert.ok(!structuralIssues(ok).some(i => i.path === 'shipment.incoterm'))
})

test('HS code syntax is checked separately from classification confirmation', () => {
  const s = completeShipment(); s.products[0].hsCode = '12ab'
  assert.ok(structuralIssues(s).some(i => i.path === 'products[0].hsCode'))
  s.products[0].hsCode = '2101.12'; s.products[0].screening.hsConfirmed = false
  assert.ok(!structuralIssues(s).some(i => i.path === 'products[0].hsCode'))
  assert.equal(normalizeShipmentInput(s).products[0].hsCode, '210112')
})

test('every product line is validated individually', () => {
  const s = completeShipment(); s.products.push({ ...s.products[0], name: '', quantity: 'abc' })
  const paths = shipmentIssues(s, { level: 'complete' }).map(i => i.path)
  assert.ok(paths.includes('products[2].name')); assert.ok(paths.includes('products[2].quantity'))
  assert.ok(!paths.some(p => p.startsWith('products[0]')))
})

test('monetary rounding is decimal half-up and totals never use float accumulation', () => {
  assert.equal(lineTotal({ quantity: '1.005', unitPrice: '1' }), 1.01)
  assert.equal(lineTotal({ quantity: '3', unitPrice: '0.1' }), 0.3)
  const s = { products: [{ quantity: '3', unitPrice: '0.1' }, { quantity: '1.005', unitPrice: '1' }], charges: [{ amount: '-0.05' }, { amount: '0.10' }] }
  assert.equal(goodsTotal(s), 1.31)
  assert.equal(invoiceTotal(s), 1.36)
  assert.deepEqual(packingTotals({ products: [{ packageCount: '1', netWeight: '0.1', grossWeight: '0.2' }, { packageCount: '2', netWeight: '0.2', grossWeight: '0.4' }] }), { packages: 3, cartons: 3, net: 0.3, gross: 0.6 })
})

test('fifty product lines sum correctly', () => {
  const s = { products: Array.from({ length: 50 }, () => ({ quantity: '2.5', unitPrice: '19.99', packageCount: '3', netWeight: '1.111', grossWeight: '1.222' })) }
  assert.equal(goodsTotal(s), 2499) // each line rounds half-up to 49.98 before summing (documented per-line convention)
  assert.deepEqual(packingTotals(s), { packages: 150, cartons: 150, net: 55.55, gross: 61.1 })
})

test('excess precision makes totals NaN instead of silently rounding', () => {
  assert.ok(Number.isNaN(lineTotal({ quantity: '1', unitPrice: '0.004' })))
  assert.ok(Number.isNaN(packingTotals({ products: [{ packageCount: '1', netWeight: '0.0004', grossWeight: '1' }] }).net))
})

test('material fingerprint ignores notes and payment terms but tracks parties, goods, charges and route', () => {
  const a = completeShipment(), b = completeShipment({ shipment: { notes: 'hello', paymentTerms: 'net 30' } })
  assert.equal(materialFingerprint(a), materialFingerprint(b))
  const c = completeShipment({ shipment: { destinationCountry: 'Thailand' } })
  assert.notEqual(materialFingerprint(a), materialFingerprint(c))
  const d = completeShipment(); d.products[0].quantity = '101'
  assert.notEqual(materialFingerprint(a), materialFingerprint(d))
})

test('normalisation strips unknown keys and trims text', () => {
  const s = completeShipment(); s.exporter.companyName = '  Trim Me  '; s.exporter.secret = 'x'; s.products[0].extra = 'y'
  const n = normalizeShipmentInput(s)
  assert.equal(n.exporter.companyName, 'Trim Me'); assert.equal(n.exporter.secret, undefined); assert.equal(n.products[0].extra, undefined)
})

test('prototype records convert into structurally valid shipments with user-reported hints', () => {
  const legacy = { id: 'TG-1', invoiceNumber: 'INV-1', createdAt: '2026-07-12T09:20:00.000Z', exporter: { companyName: 'A', registrationNumber: '1', address: 'Shah Alam', contactPerson: 'A', email: 'a@example.com' }, buyer: { companyName: 'B', address: 'Singapore 408732', contactPerson: 'B', email: 'b@example.com' }, shipment: { originCountry: 'Malaysia', destinationCountry: 'Singapore', mode: 'Land', incoterm: 'DAP', currency: 'SGD', departureDate: '2026-07-18', arrivalDate: '2026-07-19', preferentialTariff: true, productCategory: 'Food', customsDeclarationStatus: 'Filed / accepted', originDocumentStatus: 'Issued' }, products: [{ name: 'Coffee', description: 'Coffee', hsCode: '2101.12', quantity: 480, unitPrice: 6.8, netWeight: 172.8, grossWeight: 196.5, cartonCount: 40 }] }
  const { shipment, reportedEvidence } = legacyToShipment(legacy)
  assert.equal(structuralIssues(shipment).length, 0)
  assert.equal(shipment.products[0].packageCount, '40')
  assert.equal(reportedEvidence['MY-CUSTOMS-K2-DECLARATION'].reportedState, 'accepted')
  assert.equal(legacyRecords({ format: 'tradegrid-workspace-v1', shipments: [legacy] }).length, 1)
  assert.throws(() => legacyRecords({ nope: true }))
})
