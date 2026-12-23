// Tests for the MY-EXPORT-2026.12 ruleset: register integrity, goods-control logic, the Prohibition of Exports Order
// matcher, new shipment fields, PDF safety of every rule text, and the labelled evaluation scenarios.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rules, regulationSources, evaluateShipment, screenHsCode, ruleById, describeRule, registerStats, HEIGHTENED_SCREENING, RULESET_VERSION } from '../shared/rules.js'
import { CONTROLS, CONTROL_IDS, controlById, indicator, lineControlState, hsControlHints, HS_INDICATORS } from '../shared/controls.js'
import { AGREEMENTS, agreementsFor, PREFERENTIAL_CODES, NON_PREFERENTIAL } from '../shared/fta.js'
import { COUNTRIES, DESTINATION_COVERAGE, EU_MEMBERS, EXPORT_PROCEDURES } from '../shared/reference.js'
import { matchProhibitionOrder, describeOrderHit, formatTariffCode, itemLabel, prohibitionOrderStats, PROHIBITION_ITEMS, PROHIBITION_ORDER } from '../shared/prohibition-match.js'
import { shipmentIssues, normalizeShipmentInput, emptyShipment } from '../shared/shipment.js'
import { generateDocument } from '../server/pdf.js'
import { scenarios, expectedFor } from '../evaluation/scenarios.js'
import { runEvaluation, coverage } from '../evaluation/run.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase } from '../server/db/index.js'
import { createStorage } from '../server/storage.js'
import { seed } from '../server/seed.js'
import { completeShipment, fontBytes } from './helpers.js'

const outcome = (shipment, ruleId) => evaluateShipment(shipment).results.find(r => r.ruleId === ruleId)
const withLine = (hsCode, controls = {}, extra = {}) => completeShipment({ products: [{ name: 'Item', description: 'Item', sku: '', hsCode, countryOfOrigin: 'Malaysia', quantity: '1', unit: 'pieces', unitPrice: '1', netWeight: '1', grossWeight: '1', packageCount: '1', packageType: 'Carton', screening: { hsConfirmed: true, strategicItem: 'no', plantOrAnimalMaterial: 'no', controls } }], ...extra })

// ---------- register integrity ----------
test('legal register: every source is well formed and every rule cites sources that exist', () => {
  const ids = regulationSources.map(s => s.id)
  assert.equal(new Set(ids).size, ids.length, 'source ids are unique')
  for (const source of regulationSources) {
    assert.match(source.url, /^https:\/\//, `${source.id} has an https url`)
    assert.ok(['official', 'secondary', 'unverified'].includes(source.verification), `${source.id} states how it was verified`)
    assert.match(source.reviewed, /^\d{4}-\d{2}-\d{2}$/, `${source.id} has a review date`)
    for (const field of ['agency', 'title', 'law', 'summary', 'category']) assert.ok(source[field]?.trim(), `${source.id} has ${field}`)
  }
  const ruleIds = rules.map(r => r.id)
  assert.equal(new Set(ruleIds).size, ruleIds.length, 'rule ids are unique')
  for (const rule of rules) {
    for (const id of [rule.sourceId, ...(rule.relatedSourceIds || [])]) assert.ok(ids.includes(id), `${rule.id} cites ${id}, which is not in the register`)
    for (const field of ['title', 'scope', 'category', 'notes', 'limitations', 'jurisdiction']) assert.ok(rule[field]?.trim(), `${rule.id} has ${field}`)
    assert.ok(['critical', 'high', 'medium', 'info'].includes(rule.severity), `${rule.id} severity`)
    assert.ok(['internal', 'screening', 'external_filing', 'external_permit', 'handoff', 'advisory'].includes(rule.evidence.kind), `${rule.id} evidence kind`)
    assert.equal(typeof rule.evaluate, 'function')
    assert.equal(describeRule(rule).evaluate, undefined)
  }
  // Only platform obligations may sit in the register without a rule.
  const cited = new Set(rules.flatMap(r => [r.sourceId, ...(r.relatedSourceIds || [])]))
  assert.deepEqual(ids.filter(id => !cited.has(id)), ['pdpa'])
  // No source may still be unverified in this release.
  assert.deepEqual(regulationSources.filter(s => s.verification === 'unverified').map(s => s.id), [])
  const stats = registerStats()
  assert.equal(stats.rules, rules.length); assert.equal(stats.sources, regulationSources.length); assert.equal(stats.controls, CONTROLS.length)
})

test('every goods control has exactly one rule, and reference tables use known country names', () => {
  for (const control of CONTROLS) {
    const rule = ruleById(control.ruleId)
    assert.ok(rule, `${control.id} points to a rule`)
    assert.equal(rule.controlId, control.id)
    for (const prefix of [...control.hs.strong, ...control.hs.weak, ...(control.hs.exclude || [])]) assert.match(prefix, /^\d{2,10}$/, `${control.id} prefix ${prefix}`)
  }
  assert.equal(rules.filter(r => r.controlId).length, CONTROLS.length)
  for (const country of [...Object.keys(HEIGHTENED_SCREENING), ...Object.keys(DESTINATION_COVERAGE), ...EU_MEMBERS, ...AGREEMENTS.flatMap(a => a.partners)]) assert.ok(COUNTRIES.includes(country), `${country} is a known country`)
  for (const agreement of AGREEMENTS.filter(a => a.status === 'in_force')) for (const field of ['proof', 'issuer', 'name', 'short', 'url']) assert.ok(agreement[field]?.trim(), `${agreement.code} has ${field}`)
  assert.ok(agreementsFor('Japan').some(a => a.code === 'RCEP'))
  assert.ok(agreementsFor('Indonesia').some(a => a.code === 'ATIGA'))
  assert.deepEqual(agreementsFor('Mongolia'), [])
  assert.ok(PREFERENTIAL_CODES.includes('ATIGA') && !PREFERENTIAL_CODES.includes(NON_PREFERENTIAL))
  for (const procedure of Object.values(EXPORT_PROCEDURES)) assert.ok(procedure.label && procedure.form)
})

// ---------- HS indicators and goods controls ----------
test('HS indicators: most specific prefix wins, strong beats weak on a tie, exclusions remove only less specific matches', () => {
  assert.deepEqual(indicator('1511.10', controlById('palm_oil').hs), { strength: 'strong', prefix: '1511' })
  assert.deepEqual(indicator('1516.20', controlById('palm_oil').hs), { strength: 'weak', prefix: '1516' })
  assert.equal(indicator('7326.90', controlById('palm_oil').hs), null)
  assert.equal(indicator('15', controlById('palm_oil').hs), null, 'fewer than six digits is not a code')
  const minerals = controlById('minerals_sand').hs
  assert.deepEqual(indicator('2609.00', minerals), { strength: 'strong', prefix: '26' })
  assert.equal(indicator('2523.29', minerals), null, 'cement is excluded from chapter 25')
  assert.equal(indicator('2620.19', minerals), null, 'slag and ash are excluded from chapter 26')
  assert.deepEqual(indicator('2620.99', minerals), { strength: 'weak', prefix: '262099' }, 'tin slag is more specific than the exclusion')
  assert.deepEqual(indicator('1511.10', HS_INDICATORS.exportDuty), { strength: 'strong', prefix: '151110' })
  assert.deepEqual(indicator('1511.90', HS_INDICATORS.exportDuty), { strength: 'weak', prefix: '1511' })
  assert.deepEqual(hsControlHints('4015.12').map(h => h.controlId).sort(), ['medical_device', 'rubber'])
})

test('goods control: declared, indicated, suggested, contradicted, no HS code and cleared', () => {
  const rule = 'MY-LGM-RUBBER'
  assert.equal(outcome(withLine('4001.22'), rule).applicability, 'applies', 'specific heading applies without an answer')
  assert.equal(outcome(withLine('7326.90', { rubber: 'yes' }), rule).applicability, 'applies', 'the exporter can declare a regime the code does not show')
  const contradicted = outcome(withLine('4001.22', { rubber: 'no' }), rule)
  assert.equal(contradicted.applicability, 'unknown'); assert.match(contradicted.reason, /reviewer must resolve/)
  const suggested = outcome(withLine('4003.00'), rule)
  assert.equal(suggested.applicability, 'unknown'); assert.deepEqual(suggested.missing, ['products[0].screening.controls.rubber'])
  assert.equal(outcome(withLine('4003.00', { rubber: 'no' }), rule).applicability, 'not_applicable')
  assert.equal(outcome(withLine('4003.00', { rubber: 'yes' }), rule).applicability, 'applies')
  const noHs = outcome(withLine(''), rule)
  assert.equal(noHs.applicability, 'unknown'); assert.deepEqual(noHs.missing, ['products[0].hsCode'])
  assert.equal(outcome(withLine('7326.90'), rule).applicability, 'not_applicable')
  assert.deepEqual(lineControlState({ hsCode: '4001.22', screening: { controls: { rubber: 'no' } } }, 'rubber'), { state: 'no', prefix: '4001', contradicts: true })
  assert.equal(lineControlState({ hsCode: '', screening: {} }, 'rubber').state, 'no_hs')
})

test('an unanswered or unclassified shipment is never cleared for a goods regime', () => {
  const draft = emptyShipment()
  const results = evaluateShipment(draft).results
  for (const rule of rules.filter(r => r.controlId)) assert.equal(results.find(r => r.ruleId === rule.id).applicability, 'unknown', `${rule.id} must be unknown without an HS code`)
  assert.equal(results.find(r => r.ruleId === 'MY-STA-STRATEGIC-ITEMS').applicability, 'unknown')
  assert.equal(results.find(r => r.ruleId === 'MY-DANGEROUS-GOODS-TRANSPORT').applicability, 'unknown')
  for (const result of results) { assert.ok(result.reason.trim(), `${result.ruleId} explains itself`); assert.ok(Array.isArray(result.hints) && Array.isArray(result.missing)) }
})

// ---------- rules added or corrected from the verified sources ----------
test('rules corrected against the Order: gloves, kenaf, cement, Israel, scrap, diamonds, absolute prohibition', () => {
  assert.equal(outcome(withLine('4015.19'), 'MY-LGM-RUBBER').applicability, 'applies', 'rubber gloves need the Rubber Board licence')
  assert.equal(outcome(withLine('2401.10'), 'MY-LKTN-TOBACCO-KENAF').applicability, 'unknown', 'tobacco has no export licence category, so the code alone cannot decide')
  assert.equal(outcome(withLine('2523.29'), 'MY-CONTROLLED-SUPPLIES').applicability, 'applies')
  assert.equal(outcome(withLine('2523.29'), 'MY-MINERALS-SAND').applicability, 'not_applicable')
  assert.equal(ruleById('MY-PETROLEUM'), undefined, 'the petroleum Acts contain no export licence, so no rule claims one')
  assert.equal(outcome(withLine('2710.19'), 'MY-CONTROLLED-SUPPLIES').applicability, 'unknown', 'diesel is controlled, other gas oils are not')
  assert.equal(outcome(withLine('2709.00'), 'MY-EXPORT-DUTY').applicability, 'applies')

  const israel = outcome(completeShipment({ shipment: { destinationCountry: 'Israel' } }), 'MY-ISRAEL-EXPORT-LICENCE')
  assert.equal(israel.applicability, 'applies'); assert.match(israel.reason, /MITI/)
  assert.equal(outcome(completeShipment(), 'MY-ISRAEL-EXPORT-LICENCE').applicability, 'not_applicable')
  const screening = outcome(completeShipment({ shipment: { destinationCountry: 'Israel' } }), 'MY-END-USER-SANCTIONS-SCREENING')
  assert.ok(screening.hints.some(h => /Israel/.test(h)))

  assert.equal(outcome(withLine('7204.49'), 'MY-MITI-SCRAP').applicability, 'applies')
  assert.equal(outcome(withLine('7204.49'), 'MY-EXPORT-DUTY').applicability, 'applies')
  assert.equal(outcome(withLine('7204.49'), 'MY-SCHEDULED-WASTE').applicability, 'not_applicable', 'metal scrap is licensed by MITI, not treated as scheduled waste')
  assert.equal(outcome(withLine('7102.10'), 'MY-KIMBERLEY-DIAMONDS').applicability, 'applies')
  assert.equal(outcome(withLine('7102.39'), 'MY-KIMBERLEY-DIAMONDS').applicability, 'not_applicable', 'worked diamonds are outside the Kimberley Process')

  const cfc = outcome(withLine('2903.77'), 'MY-ABSOLUTE-PROHIBITION')
  assert.equal(cfc.applicability, 'applies'); assert.match(cfc.reason, /absolutely prohibited/)
  assert.equal(outcome(withLine('2903.45'), 'MY-ABSOLUTE-PROHIBITION').applicability, 'not_applicable', 'HFCs are licensed, not prohibited')
  assert.equal(outcome(withLine('2903.45'), 'MY-ODS-HFC').applicability, 'applies')
  assert.equal(outcome(withLine('2524.90'), 'MY-ABSOLUTE-PROHIBITION').applicability, 'unknown', 'other asbestos may or may not be a listed type')

  assert.equal(outcome(withLine('0709.60'), 'MY-FAMA-FRESH-PRODUCE').applicability, 'applies')
  assert.equal(outcome(withLine('0901.11'), 'MY-FAMA-FRESH-PRODUCE').applicability, 'applies', 'unroasted coffee is printed for the FAMA item')
  assert.equal(outcome(withLine('0904.11'), 'MY-FAMA-FRESH-PRODUCE').applicability, 'not_applicable', 'pepper is not printed for the FAMA item')
  assert.equal(outcome(withLine('1202.42'), 'MY-FAMA-FRESH-PRODUCE').applicability, 'unknown', 'groundnuts are listed only when raw and not seed')
  assert.equal(outcome(withLine('8471.30'), 'MY-SCHEDULED-WASTE').applicability, 'unknown', 'only used computers are listed')
  assert.equal(outcome(withLine('8471.30', { scheduled_waste: 'no' }), 'MY-SCHEDULED-WASTE').applicability, 'not_applicable')
  const us = outcome(completeShipment({ shipment: { destinationCountry: 'United States', originClaim: NON_PREFERENTIAL } }), 'MY-NON-PREFERENTIAL-ORIGIN')
  assert.equal(us.applicability, 'applies'); assert.ok(us.hints.some(h => /MITI/.test(h)))
})

test('free zone, re-export and transhipment name the right customs form', () => {
  assert.match(outcome(completeShipment(), 'MY-CUSTOMS-K2-DECLARATION').reason, /Customs Form No\. 2 \(K2\)/)
  assert.match(outcome(completeShipment({ shipment: { exportProcedure: 'free_zone' } }), 'MY-CUSTOMS-K2-DECLARATION').reason, /ZB No\. 1/)
  assert.match(outcome(completeShipment({ shipment: { exportProcedure: 'transhipment' } }), 'MY-CUSTOMS-K2-DECLARATION').reason, /Form No\. 8/)
  assert.equal(outcome(completeShipment(), 'MY-SPECIAL-PROCEDURE').applicability, 'not_applicable')
  for (const code of ['free_zone', 'lmw', 're_export', 'transhipment']) assert.equal(outcome(completeShipment({ shipment: { exportProcedure: code } }), 'MY-SPECIAL-PROCEDURE').applicability, 'applies')
})

// ---------- Prohibition of Exports Order ----------
test('Prohibition of Exports Order data: shape, schedules and amendments', () => {
  assert.match(PROHIBITION_ORDER.citation, /P\.U\.\(A\) 122\/2023/)
  assert.equal(PROHIBITION_ORDER.inForce, '2023-04-15')
  assert.ok(Array.isArray(PROHIBITION_ORDER.amendments.applied) && Array.isArray(PROHIBITION_ORDER.amendments.notApplied))
  const schedules = new Set(PROHIBITION_ITEMS.map(i => String(i.schedule)))
  assert.deepEqual([...schedules].sort(), ['1', '2', '3-I', '3-II'])
  for (const item of PROHIBITION_ITEMS) {
    assert.ok(Number.isInteger(item.item) && item.item > 0, 'item number')
    assert.ok(item.goods?.trim(), `item ${item.schedule}/${item.item} describes the goods`)
    assert.ok(Array.isArray(item.hs), 'hs is a list')
    for (const code of [...item.hs, ...(item.exclude || [])]) assert.match(code, /^\d{2,10}$/, `${itemLabel(item)} code ${code}`)
    assert.ok(item.instrument?.trim(), `${itemLabel(item)} names the document needed`)
    if (String(item.schedule) === '1') { assert.equal(item.instrument, 'absolutely prohibited'); assert.deepEqual(item.hs, []) }
  }
  assert.equal(PROHIBITION_ITEMS.filter(i => String(i.schedule) === '1').length, 2)
  assert.ok(PROHIBITION_ITEMS.some(i => i.allGoods && i.destination === 'Israel' && /Trade and Industry/.test(i.authority)))
  const stats = prohibitionOrderStats()
  assert.ok(stats.items >= 70 && stats.codes >= 600 && stats.authorities >= 15, JSON.stringify(stats))
})

test('Order matcher: listed codes, narrower descriptions, partial codes, exclusions and the Israel item', () => {
  const first = code => matchProhibitionOrder(code)[0]
  assert.equal(formatTariffCode('1511100000'), '1511.10.00 00'); assert.equal(formatTariffCode('4403'), '44.03'); assert.equal(formatTariffCode('25'), 'Chapter 25'); assert.equal(formatTariffCode('140120'), '1401.20')
  assert.deepEqual(matchProhibitionOrder('7326.90'), [])
  assert.deepEqual(matchProhibitionOrder('151'), [], 'needs at least six digits')

  const palm = first('1511.10')
  assert.equal(palm.match, 'listed'); assert.equal(String(palm.item.schedule), '2'); assert.match(palm.item.authority, /Palm Oil Board/)
  assert.match(describeOrderHit(palm), /Second Schedule item 2 .*export licence from Malaysian Palm Oil Board/)
  assert.match(first('4403.49').item.authority, /Timber Industry Board/)
  assert.match(first('7404.00').item.authority, /Trade and Industry/)
  assert.match(first('2914.11').item.authority, /Pharmaceutical Services/)
  assert.match(first('4015.12').item.authority, /Rubber Board/)
  assert.match(first('1701.99').item.authority, /Domestic Trade/)
  assert.match(first('7102.31').item.instrument, /Kimberley/)
  assert.match(first('2609.00').item.authority, /Natural Resources/)

  // Cement is printed for KPDN and expressly excluded from the chapter 25 minerals item.
  const cement = matchProhibitionOrder('2523.29')
  assert.ok(cement.some(h => /Domestic Trade/.test(h.item.authority)))
  assert.ok(!cement.some(h => /Natural Resources/.test(h.item.authority || '')))

  // Headings printed for narrower goods are flagged as depending on the description, never as plainly listed.
  const tshirt = matchProhibitionOrder('6109.10')
  assert.ok(tshirt.length && tshirt.every(h => h.match === 'description'), 'military-pattern clothing shares the T-shirt heading')
  assert.equal(first('8528.72').match === 'listed', false, 'only used televisions are listed')
  assert.ok(matchProhibitionOrder('2914.11').filter(h => /waste/i.test(h.item.goods)).every(h => h.match === 'description'))
  // A six-digit code that is narrower in the Order depends on the full tariff code.
  assert.equal(first('8471.30').match, 'partial')

  // One hit per item by default; every matching row on request.
  const collapsed = matchProhibitionOrder('2903.45'), all = matchProhibitionOrder('2903.45', { collapse: false })
  assert.ok(all.length >= collapsed.length)
  assert.equal(new Set(collapsed.map(h => `${h.item.schedule}/${h.item.item}`)).size, collapsed.length)

  assert.deepEqual(matchProhibitionOrder('7326.90', { destination: 'Singapore' }), [])
  const israel = matchProhibitionOrder('7326.90', { destination: 'Israel' })
  assert.equal(israel.length, 1); assert.ok(israel[0].item.allGoods); assert.match(describeOrderHit(israel[0]), /Trade and Industry/)
})

test('goods controls agree with the Order: every code-specific prefix of an Order-based regime is printed in the Order', () => {
  // Regimes whose strong prefixes are taken from the Order (others rest on their own Acts and are not printed there).
  const orderBased = ['palm_oil', 'rubber', 'timber', 'pineapple', 'rice_padi', 'controlled_supplies', 'animal_products', 'fish', 'fresh_produce', 'poisons_drugs_precursors', 'pesticides', 'scheduled_waste', 'scrap_recovered', 'ods_hfc', 'radioactive', 'rough_diamonds', 'minerals_sand', 'heritage']
  // Prefixes that rest on the regime's own Act or regulations rather than the Order.
  const ownAct = { palm_oil: ['151321', '151329', '120710', '230660'], poisons_drugs_precursors: ['130211', '293911', '293919'], scheduled_waste: ['8549'] }
  const printed = PROHIBITION_ITEMS.flatMap(item => item.hs)
  const covered = prefix => printed.some(code => code.startsWith(prefix) || prefix.startsWith(code))
  const missing = []
  for (const id of orderBased) for (const prefix of controlById(id).hs.strong) if (!(ownAct[id] || []).includes(prefix) && !covered(prefix)) missing.push(`${id}:${prefix}`)
  assert.deepEqual(missing, [])
})

test('every licensing item of the Order is reachable: its codes raise a control, or it is a documented description-only item', () => {
  // Items that share everyday headings (T-shirts, plastic articles, leather goods) and are identified by the goods
  // description, not the code. They surface as hints on the screening rule instead of raising a goods control.
  const descriptionOnly = ['2/9', '3-I/6', '3-I/31', '3-II/1', '3-II/2', '3-II/3']
  const tables = [...CONTROLS.map(c => c.hs), ...Object.values(HS_INDICATORS)]
  const raised = code => tables.some(t => [...(t.strong || []), ...(t.weak || [])].some(prefix => code.startsWith(prefix) || prefix.startsWith(code)))
  const unreachable = new Set()
  for (const item of PROHIBITION_ITEMS) if (!item.allGoods && String(item.schedule) !== '1') for (const code of item.hs) if (!raised(code)) unreachable.add(`${item.schedule}/${item.item}`)
  assert.deepEqual([...unreachable].sort(), descriptionOnly.sort())
  // Those items still reach the exporter through the screening rule.
  const shirt = outcome(withLine('6109.10'), 'MY-PROHIBITED-RESTRICTED-SCREENING')
  assert.ok(shirt.hints.some(h => /Ministry of Defence/.test(h)))
})

test('the screening rule lists the Order items that print a line\'s tariff code', () => {
  const palm = outcome(withLine('1511.10'), 'MY-PROHIBITED-RESTRICTED-SCREENING')
  assert.equal(palm.applicability, 'applies')
  assert.match(palm.reason, /printed in the Order/)
  assert.ok(palm.hints.some(h => /Second Schedule item 2/.test(h) && /Malaysian Palm Oil Board/.test(h)))
  const plain = outcome(completeShipment(), 'MY-PROHIBITED-RESTRICTED-SCREENING')
  assert.equal(plain.applicability, 'applies'); assert.deepEqual(plain.hints, [])
  const unanswered = outcome(completeShipment({ shipment: { screening: { restrictedGoodsChecked: 'unknown' } } }), 'MY-PROHIBITED-RESTRICTED-SCREENING')
  assert.ok(unanswered.missing.includes('shipment.screening.restrictedGoodsChecked'))
  const lookup = screenHsCode('1511.10', { destination: 'Netherlands' })
  assert.ok(lookup.valid); assert.deepEqual(lookup.hits.filter(h => h.strength === 'strong').map(h => h.ruleId).sort(), ['DEST-EU-EUDR', 'MY-EXPORT-DUTY', 'MY-MPOB-PALM-OIL'])
  assert.equal(screenHsCode('abc').valid, false)
})

// ---------- shipment model ----------
test('shipment model validates and normalises the fields added for this ruleset', () => {
  const paths = s => shipmentIssues(s).filter(i => i.kind === 'structural').map(i => i.path)
  assert.deepEqual(paths(completeShipment()), [])
  assert.ok(paths(completeShipment({ shipment: { originClaim: 'NOT-AN-AGREEMENT' } })).includes('shipment.originClaim'))
  assert.ok(paths(completeShipment({ shipment: { exportProcedure: 'teleport' } })).includes('shipment.exportProcedure'))
  assert.ok(paths(completeShipment({ shipment: { screening: { dangerousGoods: 'maybe' } } })).some(p => p.startsWith('shipment.screening')))
  const bad = completeShipment(); bad.products[0].screening.controls = { not_a_control: 'yes' }
  assert.ok(paths(bad).some(p => p.startsWith('products[0].screening')))
  const wrongAnswer = completeShipment(); wrongAnswer.products[0].screening.controls = { rubber: 'perhaps' }
  assert.ok(paths(wrongAnswer).some(p => p.startsWith('products[0].screening')))

  const input = completeShipment({ shipment: { originClaim: 'RCEP' } }); input.products[0].screening.controls = { timber: 'yes', rubber: 'no' }
  const normal = normalizeShipmentInput(input)
  assert.equal(normal.shipment.preferentialTariff, true, 'a preferential agreement implies the preferential-tariff flag')
  assert.deepEqual(Object.keys(normal.products[0].screening.controls), CONTROL_IDS.filter(id => ['timber', 'rubber'].includes(id)), 'controls are stored in a stable order')
  assert.deepEqual(normal.products[1].screening.controls, {})
  assert.equal(normalizeShipmentInput(completeShipment({ shipment: { originClaim: NON_PREFERENTIAL } })).shipment.preferentialTariff, false)
})

// ---------- documents ----------
test('every rule title, reason and hint can be printed: shipment summaries render for every evaluation scenario', async () => {
  const meta = { state: 'draft', version: 1, generatedAt: '2026-12-23T10:00:00.000Z', sourceRevision: 1, materialRevision: 1, rulesetVersion: RULESET_VERSION, organizationName: 'Test Org (fictional)' }
  for (const scenario of scenarios) {
    if (shipmentIssues(scenario.shipment).some(i => i.kind === 'structural')) continue
    const requirements = evaluateShipment(scenario.shipment).results.map(r => ({ ...r, evidenceSpec: r.evidence, advisory: r.evidence.kind === 'advisory', evidence: { status: 'not_assessed', referenceNumber: '' } }))
    const bytes = await generateDocument(scenario.shipment, 'shipment-summary', fontBytes, { ...meta, requirements })
    assert.equal(Buffer.from(bytes.subarray(0, 5)).toString(), '%PDF-', scenario.id)
  }
})

// ---------- evaluation scenarios ----------
test('evaluation scenarios: every rule decision matches its label and no requirement is silently cleared', () => {
  const ids = scenarios.map(s => s.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(scenarios.length >= 40)
  for (const scenario of scenarios) {
    assert.deepEqual(shipmentIssues(scenario.shipment).filter(i => i.kind === 'structural'), [], `${scenario.id} is a structurally valid shipment`)
    assert.ok(scenario.basis?.trim(), `${scenario.id} states its legal basis`)
    assert.equal(Object.keys(expectedFor(scenario)).length, rules.length)
  }
  const result = runEvaluation()
  assert.deepEqual(result.rows.filter(row => row.mismatches.length).map(row => ({ id: row.id, mismatches: row.mismatches.map(m => `${m.ruleId}: expected ${m.expected}, got ${m.actual}`) })), [])
  assert.equal(result.missedRequirements, 0)
  assert.equal(result.decisions, scenarios.length * rules.length)
  // Every rule is exercised in a state other than its baseline by at least one scenario.
  const exercised = new Set(scenarios.flatMap(s => Object.keys(s.expect)))
  const baselineOnly = rules.filter(r => !exercised.has(r.id)).map(r => r.id).sort()
  assert.deepEqual(baselineOnly, ['MY-BNM-EXPORT-PROCEEDS', 'MY-COMMERCIAL-DOCUMENTS', 'MY-CUSTOMS-K2-DECLARATION', 'MY-CUSTOMS-RECORD-KEEPING', 'MY-END-USER-SANCTIONS-SCREENING', 'MY-HS-CLASSIFICATION', 'MY-LHDN-E-INVOICE', 'MY-PROHIBITED-RESTRICTED-SCREENING', 'MY-TRANSPORT-DOCUMENT'].sort(), 'only the rules that apply to every export are untouched by scenario deltas')
  const cover = coverage()
  assert.equal(cover.rules, rules.length); assert.equal(cover.sourcesByVerification.unverified, 0)
})

test('evaluation is deterministic and fast enough to run on every keystroke', () => {
  const shipment = scenarios[1].shipment, now = new Date('2026-12-23T00:00:00Z')
  assert.deepEqual(evaluateShipment(shipment, { now }), evaluateShipment(shipment, { now }))
  const start = performance.now()
  for (let i = 0; i < 200; i++) evaluateShipment(scenarios[i % scenarios.length].shipment)
  assert.ok((performance.now() - start) / 200 < 20, 'under 20 ms per shipment')
})

// ---------- demo data ----------
test('seed data builds against the current ruleset: one approved, one awaiting review, three drafts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradegrid-seed-'))
  const db = openDatabase(path.join(dir, 'seed.sqlite'))
  try {
    const result = await seed({ db, storage: createStorage({ dir: path.join(dir, 'files'), secret: 'test-secret-test-secret-test-secret' }), fontBytes })
    assert.deepEqual(result, { users: 4, shipments: 5 })
    const statuses = db.all('SELECT status FROM shipments ORDER BY reference').map(row => row.status)
    assert.deepEqual(statuses, ['approved', 'ready_for_review', 'draft', 'draft', 'draft'])
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }) }
})
