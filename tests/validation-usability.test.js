// The usability kit: every task on the facilitator's script can really be done in the application with the data on
// the task card, the answer key agrees with what the application shows, and the scoring is right.
// Every "participant" in this file is synthetic and exists only inside the test. No result file is written.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { startServer, registerOrg } from './helpers.js'
import { TASK, TASKS, taskShipment, answerKey, taskCard, facilitatorKey, questionnaire, susScore, describe, completionInterval, adjective, acceptability, parseResponses, analyse, resultsMarkdown, writeKit, analyseFolder, RESPONSE_COLUMNS, SUS_ITEMS } from '../evaluation/validation/usability.mjs'

test('every task in the script can be completed in the application, and the answer key matches what it shows', async () => {
  const server = await startServer()
  try {
    const user = server.client(), key = answerKey()
    await registerOrg(user, { email: 'participant@example.com', organizationName: 'Participant Exports Sdn. Bhd. (fictional)' })
    // Task 1: record the shipment from the card.
    let res = await user.post('/api/shipments', taskShipment())
    assert.equal(res.status, 201, JSON.stringify(res.data))
    const id = res.data.id
    let shipment = (await user.get(`/api/shipments/${id}`)).data
    assert.equal(shipment.information.complete, true, 'the task card gives every required field')
    const applies = shipment.requirements.filter(r => r.applicability === 'applies')
    // Task 2: the two shipment-specific requirements are on the checklist.
    assert.deepEqual(key.specific.map(r => r.ruleId).sort(), ['MY-MTIB-TIMBER', 'MY-WOOD-PACKAGING-ISPM15'])
    for (const r of key.specific) assert.ok(applies.some(a => a.ruleId === r.ruleId && a.title === r.title))
    assert.equal(applies.filter(r => !r.advisory).length, key.applicable); assert.equal(shipment.requirements.filter(r => r.applicability === 'unknown').length, key.unknown)
    assert.equal(key.unknown, 0, 'with the card\'s answers nothing is left undecided')
    // Task 3: the legal basis for the timber licence is shown.
    const timber = shipment.requirements.find(r => r.ruleId === 'MY-MTIB-TIMBER')
    assert.equal(timber.sources[0].law, key.timberLaw[0].law); assert.match(key.timberLaw[0].law, /Malaysian Timber Industry Board/)
    // Task 4: record the export declaration.
    res = await user.put(`/api/shipments/${id}/evidence/MY-CUSTOMS-K2-DECLARATION`, { reportedState: 'filed', referenceNumber: TASK.declarationNumber })
    assert.equal(res.status, 200, JSON.stringify(res.data)); assert.equal(res.data.referenceNumber, TASK.declarationNumber)
    // Task 5: a draft invoice with the total in the key.
    res = await user.post(`/api/shipments/${id}/documents`, { type: 'commercial-invoice' })
    assert.equal(res.status, 201); assert.equal(res.data.state, 'draft')
    const pdf = await user.get(`/api/documents/${res.data.id}/pdf`)
    assert.equal(pdf.status, 200); assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-')
    shipment = (await user.get(`/api/shipments/${id}`)).data
    assert.equal(shipment.totals.invoice, key.invoiceTotal); assert.equal(key.invoiceTotal, 17100)
    // Task 6: submission is refused, for the reasons in the key.
    assert.equal(shipment.readiness.canSubmit, false); assert.equal(shipment.readiness.internalDocuments.complete, false); assert.ok(shipment.readiness.blockingForSubmission.length > 0)
    assert.equal((await user.post(`/api/shipments/${id}/submit`)).status, 422)
    // Task 7: plastic pallets. The wood-packaging requirement stops applying and the revision goes up.
    res = await user.put(`/api/shipments/${id}`, { ...taskShipment({ woodPackaging: 'no' }), revision: shipment.revision })
    assert.equal(res.status, 200, JSON.stringify(res.data))
    assert.equal(res.data.materialRevision, shipment.materialRevision + 1)
    assert.deepEqual(key.changed.map(c => [c.ruleId, c.before, c.after]), [['MY-WOOD-PACKAGING-ISPM15', 'applies', 'not_applicable']])
    assert.equal(res.data.requirements.find(r => r.ruleId === 'MY-WOOD-PACKAGING-ISPM15').applicability, 'not_applicable')
    // Task 8: the lookup names the rubber licence, for a code the screen does not open with.
    assert.ok(key.lookup.some(hit => hit.ruleId === 'MY-LGM-RUBBER' && hit.strength === 'strong')); assert.notEqual(TASK.lookupCode, '1511.10')
  } finally { await server.close() }
})

test('the participant never sees the answers; the facilitator key carries them', () => {
  const card = taskCard(), key = facilitatorKey(), form = questionnaire()
  for (const text of [card, form]) { assert.ok(!/Timber Industry Board|ISPM|17,100/.test(text)); assert.ok(!text.includes('MY-')) }
  assert.match(card, /600 pieces at USD 28.50 each/); assert.match(card, /wooden pallets/)
  assert.match(key, /Invoice total: USD 17,100\.00/); assert.match(key, /Malaysian Timber Industry Board/)
  assert.equal(TASKS.length, 8); assert.equal((key.match(/^## Task /gm) || []).length, 8)
  SUS_ITEMS.forEach(item => assert.ok(form.includes(item)))
})

test('SUS scoring and the summary statistics match hand-worked values', () => {
  assert.deepEqual(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), { score: 100, missing: 0 })
  assert.deepEqual(susScore([1, 5, 1, 5, 1, 5, 1, 5, 1, 5]), { score: 0, missing: 0 })
  assert.deepEqual(susScore([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]), { score: 50, missing: 0 })
  assert.deepEqual(susScore([4, 2, 4, 2, 4, 2, 4, 2, 4, 2]), { score: 75, missing: 0 })
  assert.deepEqual(susScore([4, 2, '', 2, 4, 2, 4, 2, 4, 9]), { score: 70, missing: 2 }, 'unanswered or invalid items are scored as the midpoint and counted: eight items give 3 each, the two midpoints give 2 each, 28 x 2.5')
  assert.throws(() => susScore([1, 2, 3]))
  const d = describe([60, 70, 80, 90])
  assert.equal(d.mean, 75); assert.equal(d.median, 75); assert.ok(Math.abs(d.sd - 12.9099) < 1e-3)
  assert.ok(Math.abs(d.interval[0] - (75 - 3.182 * 12.9099 / 2)) < 1e-2 && Math.abs(d.interval[1] - (75 + 3.182 * 12.9099 / 2)) < 1e-2)
  assert.equal(describe([42]).interval, null); assert.equal(describe([]).mean, null)
  const [low, high] = completionInterval(4, 5) // adjusted Wald: (4 + 1.9208) / (5 + 3.8416) = 0.6696, half-width 0.3100
  assert.ok(Math.abs(low - 0.3596) < 1e-3 && Math.abs(high - 0.9796) < 1e-3)
  assert.deepEqual(completionInterval(5, 5).map(v => Number(v.toFixed(3))), [0.511, 1])
  assert.equal(adjective(72), 'good'); assert.equal(adjective(88), 'excellent'); assert.equal(adjective(45), 'OK')
  assert.equal(acceptability(72), 'acceptable'); assert.equal(acceptability(60), 'marginal'); assert.equal(acceptability(40), 'not acceptable')
})

test('a results file is read, scored and reported; with no results nothing is written', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradegrid-usability-'))
  try {
    writeKit(dir)
    assert.equal(analyseFolder(dir), null); assert.ok(!fs.existsSync(path.join(dir, 'RESULTS.md')))
    const row = (code, done, sus, comment = '') => [code, 'Export executive', '4', ...TASKS.flatMap((t, i) => [done[i], done[i] === 'N' ? '' : String(60 + i * 10), '5']), ...sus, '4', '5', '2', comment].join(',')
    const text = [RESPONSE_COLUMNS.join(','), row('P1', ['Y', 'Y', 'Y', 'Y', 'Y', 'Y', 'P', 'Y'], [4, 2, 4, 2, 4, 2, 4, 2, 4, 2], '"Could not find the screening questions, at first"'), row('P2', ['Y', 'P', 'N', 'Y', 'Y', 'Y', 'N', 'Y'], [5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), ''].join('\r\n')
    assert.equal(parseResponses(text).length, 2)
    fs.writeFileSync(path.join(dir, 'responses', 'session-1.csv'), text)
    const { result, report } = analyseFolder(dir)
    assert.deepEqual(result.participants.map(p => p.sus), [75, 100]); assert.equal(result.sus.mean, 87.5)
    const t2 = result.tasks[1], t3 = result.tasks[2], t7 = result.tasks[6]
    assert.deepEqual([t2.done, t2.partial, t2.failed, t2.rate], [1, 1, 0, 0.5]); assert.deepEqual([t3.done, t3.failed], [1, 1]); assert.deepEqual([t7.done, t7.partial, t7.failed], [0, 1, 1])
    assert.equal(t3.seconds.n, 1, 'time is taken only from unaided completions'); assert.equal(result.tasks[0].seconds.median, 60)
    assert.equal(result.extra[2].mean, 2)
    assert.match(report, /\*\*2 participants\.\*\*/); assert.match(report, /describe this group only/); assert.match(report, /Could not find the screening questions, at first/)
    assert.throws(() => parseResponses('participant,role\r\nP1,x\r\n'), /missing column/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
