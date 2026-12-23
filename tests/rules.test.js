import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateShipment, explainEvaluationChanges, rules, regulationSources, RULESET_VERSION } from '../shared/rules.js'
import { buildComplianceChecklist } from '../shared/compliance.js'
import { completeShipment } from './helpers.js'

const result = (shipment, ruleId) => evaluateShipment(shipment).results.find(r => r.ruleId === ruleId)

test('every rule carries the metadata the brief requires', () => {
  for (const rule of rules) {
    for (const key of ['id', 'title', 'jurisdiction', 'scope', 'severity', 'requiredInputs', 'evidence', 'sourceId', 'lastReviewed', 'notes', 'limitations', 'evaluate']) assert.ok(rule[key] !== undefined, `${rule.id} missing ${key}`)
    const source = regulationSources.find(s => s.id === rule.sourceId)
    assert.ok(source?.url.startsWith('https://'), `${rule.id} needs an official source URL`)
    assert.ok(source.reviewed, `${source.id} needs a review date`)
  }
  assert.ok(new Set(rules.map(r => r.id)).size === rules.length, 'rule ids must be unique')
})

test('a complete Singapore shipment: K2, screening, transport, HS and destination apply; STA, MAQIS, ATIGA not applicable', () => {
  const ev = evaluateShipment(completeShipment())
  assert.equal(ev.version, RULESET_VERSION)
  assert.equal(ev.coverage.tier, 'reviewed')
  assert.ok(ev.information.complete)
  const by = Object.fromEntries(ev.results.map(r => [r.ruleId, r.applicability]))
  assert.equal(by['MY-CUSTOMS-K2-DECLARATION'], 'applies'); assert.equal(by['MY-TRANSPORT-DOCUMENT'], 'applies'); assert.equal(by['DEST-IMPORT-REQUIREMENTS'], 'applies')
  assert.equal(by['MY-STA-STRATEGIC-ITEMS'], 'not_applicable'); assert.equal(by['MY-MAQIS-PLANT-ANIMAL'], 'not_applicable'); assert.equal(by['MY-PREFERENTIAL-ORIGIN'], 'not_applicable'); assert.equal(by['MY-CHEMICALS-SCREENING'], 'not_applicable')
})

test('missing screening answers produce unknown, never a pass', () => {
  const s = completeShipment({ shipment: { screening: { strategicGoods: 'unknown' } } })
  assert.equal(result(s, 'MY-STA-STRATEGIC-ITEMS').applicability, 'unknown')
  assert.ok(result(s, 'MY-STA-STRATEGIC-ITEMS').missing.includes('shipment.screening.strategicGoods'))
  const food = completeShipment({ shipment: { productCategory: 'Food', screening: { plantOrAnimalMaterial: 'unknown' } } })
  assert.equal(result(food, 'MY-MAQIS-PLANT-ANIMAL').applicability, 'unknown')
})

test('strategic items apply when any line or the shipment says yes', () => {
  const s = completeShipment(); s.products[1].screening.strategicItem = 'yes'
  assert.equal(result(s, 'MY-STA-STRATEGIC-ITEMS').applicability, 'applies')
})

test('missing HS codes are reported as missing inputs on dependent rules', () => {
  const s = completeShipment(); s.products[0].hsCode = ''
  assert.ok(result(s, 'MY-HS-CLASSIFICATION').missing.includes('products[0].hsCode'))
  assert.ok(result(s, 'MY-PROHIBITED-RESTRICTED-SCREENING').missing.includes('products[0].hsCode'))
})

test('preferential origin: ATIGA by default for ASEAN, the selected agreement elsewhere, unknown when it does not fit', () => {
  const rule = 'MY-PREFERENTIAL-ORIGIN'
  // Records from the previous ruleset only carry the flag; for ASEAN destinations that meant ATIGA.
  assert.equal(result(completeShipment({ shipment: { preferentialTariff: true } }), rule).applicability, 'applies')
  assert.match(result(completeShipment({ shipment: { preferentialTariff: true } }), rule).reason, /ATIGA.*Form D/)
  // Japan is not an ASEAN member: the flag alone cannot pick an agreement.
  const flagOnly = result(completeShipment({ shipment: { preferentialTariff: true, destinationCountry: 'Japan' } }), rule)
  assert.equal(flagOnly.applicability, 'unknown'); assert.ok(flagOnly.missing.includes('shipment.originClaim')); assert.match(flagOnly.reason, /AJCEP|RCEP|CPTPP|MJEPA/)
  assert.equal(result(completeShipment({ shipment: { originClaim: 'RCEP', destinationCountry: 'Japan' } }), rule).applicability, 'applies')
  assert.match(result(completeShipment({ shipment: { originClaim: 'RCEP', destinationCountry: 'Japan' } }), rule).reason, /Form RCEP/)
  // An agreement that does not cover the destination, or is not in force, never applies silently.
  assert.equal(result(completeShipment({ shipment: { originClaim: 'ATIGA', destinationCountry: 'Japan' } }), rule).applicability, 'unknown')
  assert.equal(result(completeShipment({ shipment: { originClaim: 'MEEPA', destinationCountry: 'Switzerland' } }), rule).applicability, 'unknown')
  const foreign = completeShipment({ shipment: { preferentialTariff: true } }); foreign.products[0].countryOfOrigin = 'China'
  assert.equal(result(foreign, rule).applicability, 'unknown')
  assert.equal(result(completeShipment({ shipment: { originClaim: 'NON_PREFERENTIAL' } }), 'MY-NON-PREFERENTIAL-ORIGIN').applicability, 'applies')
  assert.equal(result(completeShipment({ shipment: { originClaim: 'NON_PREFERENTIAL' } }), rule).applicability, 'not_applicable')
})

test('destinations without a profile are flagged as coverage limitations requiring manual review', () => {
  const ev = evaluateShipment(completeShipment({ shipment: { destinationCountry: 'Mongolia' } }))
  assert.equal(ev.coverage.tier, 'unsupported')
  assert.equal(ev.results.find(r => r.ruleId === 'DEST-IMPORT-REQUIREMENTS').applicability, 'unknown')
  const handoff = evaluateShipment(completeShipment({ shipment: { destinationCountry: 'Thailand' } }))
  assert.equal(handoff.coverage.tier, 'handoff')
  assert.equal(evaluateShipment(completeShipment({ shipment: { destinationCountry: 'Japan' } })).coverage.tier, 'handoff')
})

test('chemicals are never cleared by HS code alone', () => {
  assert.equal(result(completeShipment({ shipment: { productCategory: 'Chemicals' } }), 'MY-CHEMICALS-SCREENING').applicability, 'applies')
  const byHs = completeShipment(); byHs.products[0].hsCode = '2915.21'
  assert.equal(result(byHs, 'MY-CHEMICALS-SCREENING').applicability, 'applies')
})

test('rule changes between snapshots are explained', () => {
  const before = evaluateShipment(completeShipment())
  const after = evaluateShipment(completeShipment({ shipment: { preferentialTariff: true } }))
  const changes = explainEvaluationChanges(before, after)
  assert.ok(changes.some(c => c.ruleId === 'MY-PREFERENTIAL-ORIGIN' && /not_applicable → applies/.test(c.message)))
  const olderVersion = { ...before, version: 'MY-EXPORT-2026.10.1', results: [...before.results.filter(r => r.ruleId !== 'MY-CHEMICALS-SCREENING'), { ruleId: 'MY-CHEMICALS-COVERAGE', title: 'Chemical products: additional controls not covered by this ruleset', applicability: 'not_applicable' }] }
  const versionChanges = explainEvaluationChanges(olderVersion, after)
  assert.ok(versionChanges.some(c => c.type === 'ruleset'))
  assert.ok(versionChanges.some(c => c.type === 'rule-added' && c.ruleId === 'MY-CHEMICALS-SCREENING'))
  assert.ok(versionChanges.some(c => c.type === 'rule-removed' && c.ruleId === 'MY-CHEMICALS-COVERAGE'))
})

test('the legacy checklist view still works for prototype-shaped and current records', () => {
  const legacy = { id: 'TG-1', exporter: { companyName: 'A', registrationNumber: '1', address: 'x', contactPerson: 'a', email: 'a@example.com' }, buyer: { companyName: 'B', address: 'Singapore', contactPerson: 'b', email: 'b@example.com' }, shipment: { destinationCountry: 'Singapore', mode: 'Air', incoterm: 'FCA', currency: 'USD', departureDate: '2026-08-01', arrivalDate: '2026-08-02', productCategory: 'Food' }, products: [{ name: 'Coffee', description: 'x', hsCode: '', quantity: 10, unitPrice: 5, cartonCount: 2, netWeight: 7, grossWeight: 8 }] }
  const checklist = buildComplianceChecklist(legacy)
  assert.ok(checklist.items.length >= 9)
  assert.ok(checklist.items.some(i => i.status === 'Review Required'))
  assert.equal(buildComplianceChecklist(completeShipment()).items.length, rules.length)
})

test('the destination rule cites Singapore Customs only for shipments to Singapore', () => {
  const to = country => { const s = completeShipment(); s.shipment.destinationCountry = country; s.buyer.country = country; return evaluateShipment(s).results.find(r => r.ruleId === 'DEST-IMPORT-REQUIREMENTS') }
  const singapore = to('Singapore'), australia = to('Australia')
  assert.equal(singapore.source.id, 'sg-import-permit'); assert.ok(singapore.sources.length >= 1); assert.equal(singapore.effective, '2026-02-23')
  assert.equal(australia.applicability, 'applies')
  assert.equal(australia.source, null, 'a source reviewed for Singapore is not shown as the legal basis for Australia')
  assert.deepEqual(australia.sources, []); assert.equal(australia.effective, null)
  // Every other rule still carries its source.
  const all = evaluateShipment((() => { const s = completeShipment(); s.shipment.destinationCountry = 'Australia'; return s })()).results
  assert.ok(all.filter(r => r.ruleId !== 'DEST-IMPORT-REQUIREMENTS').every(r => r.source && r.sources.length >= 1))
})

