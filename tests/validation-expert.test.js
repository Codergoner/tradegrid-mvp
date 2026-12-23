// The expert-check tooling: the sheet it generates can be filled in and read back, and the statistics are right.
// Every "response" in this file is synthetic and exists only inside the test. No result file is written.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { selectScenarios, eligibleScenarios, sheetCsv, manifest, cardsMarkdown, parseCsv, parseResponse, readAnswer, agreement, analyse, writePack, analyseFolder, resultsMarkdown, COMMON, SPECIFIC } from '../evaluation/validation/expert.mjs'
import { evaluateShipment, rules } from '../shared/rules.js'
import { scenarios } from '../evaluation/scenarios.js'

const raised = outcome => outcome === 'applies' || outcome === 'unknown'
const engineFor = id => Object.fromEntries(evaluateShipment(scenarios.find(s => s.id === id).shipment).results.map(r => [r.ruleId, r.applicability]))
// Fill a generated sheet the way a person would, from a function (code, scenarioId, ruleId) -> cell text.
function fill(selection, answer, { every = () => 'Y', other = {}, delimiter = ',' } = {}) {
  const expected = manifest(selection), rows = parseCsv(sheetCsv(selection)), header = rows[0]
  for (const row of rows.slice(1)) {
    const id = row[0]
    if (COMMON.includes(id)) row[header.indexOf('EVERY')] = every(id)
    for (const { code, id: scenarioId } of expected.scenarios) {
      const col = header.indexOf(code)
      if (SPECIFIC.includes(id)) row[col] = answer(code, scenarioId, id)
      if (other[id]?.[code]) row[col] = other[id][code]
    }
  }
  const cell = v => (/[",;\n\t]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return { expected, text: rows.map(r => r.map(cell).join(delimiter)).join('\r\n') }
}

test('the sheet splits the ruleset into common and shipment-specific requirements and hides the engine\'s answers', () => {
  assert.equal(COMMON.length + SPECIFIC.length, rules.length)
  const selection = selectScenarios(25), sheet = sheetCsv(selection), cards = cardsMarkdown(selection)
  assert.equal(selection.length, 25)
  assert.ok(selection.every(s => eligibleScenarios().includes(s)))
  assert.ok(!selection.some(s => s.id === 'no-hs-code-draft'), 'drafts with no answers are not given to an expert')
  for (const scenario of selection) { assert.ok(!sheet.includes(scenario.basis) && !cards.includes(scenario.basis), 'the reasoning behind the labels is never shown'); assert.ok(!cards.includes(scenario.id)) }
  for (const word of ['applies', 'not_applicable', 'unknown']) assert.ok(!sheet.includes(word))
  assert.equal(parseCsv(sheet).filter(r => SPECIFIC.includes(r[0])).length, SPECIFIC.length)
  // The sample is chosen to exercise more different requirements than simply taking the first 25, and says what it leaves out.
  const covered = pool => new Set(pool.flatMap(s => Object.entries(engineFor(s.id)).filter(([id, o]) => raised(o) && SPECIFIC.includes(id)).map(([id]) => id))).size
  assert.ok(covered(selection) > covered(eligibleScenarios().slice(0, 25)))
  assert.equal(manifest(selection).notExercised.length, SPECIFIC.length - covered(selection))
  assert.equal(selectScenarios(0).length, eligibleScenarios().length, 'asking for all returns every eligible scenario')
})

test('answers are read strictly: unknown text is reported, not guessed', () => {
  assert.equal(readAnswer(' Y '), 'yes'); assert.equal(readAnswer('yes'), 'yes'); assert.equal(readAnswer('?'), 'unsure'); assert.equal(readAnswer(''), 'no'); assert.equal(readAnswer('N'), 'no'); assert.equal(readAnswer('-'), 'no')
  assert.equal(readAnswer('probably'), null)
  assert.deepEqual(parseCsv('a;b\r\n"x;1";"he said ""no"""\r\n'), [['a', 'b'], ['x;1', 'he said "no"']])
  assert.deepEqual(parseCsv('\uFEFFa,b\n1,"two\nlines"'), [['a', 'b'], ['1', 'two\nlines']])
})

test('agreement statistics match hand-worked values', () => {
  const s = agreement({ tp: 20, fp: 5, fn: 10, tn: 15 })
  assert.equal(s.n, 50); assert.equal(s.agreement, 0.7)
  assert.ok(Math.abs(s.kappa - 0.4) < 1e-12, 'po 0.70, pe 0.50, kappa 0.40')
  assert.ok(Math.abs(s.sensitivity - 20 / 30) < 1e-12); assert.equal(s.precision, 0.8); assert.equal(s.specificity, 0.75)
  assert.ok(Math.abs(s.positiveAgreement - 40 / 55) < 1e-12); assert.ok(Math.abs(s.negativeAgreement - 30 / 45) < 1e-12)
  assert.equal(agreement({ tp: 0, fp: 0, fn: 0, tn: 10 }).kappa, null, 'kappa is undefined when neither side raises anything')
  assert.equal(agreement({ tp: 0, fp: 0, fn: 0, tn: 10 }).sensitivity, null)
})

test('a synthetic expert who agrees with the engine scores perfect agreement; planted differences are counted exactly', () => {
  const selection = selectScenarios(12)
  const same = fill(selection, (code, scenarioId, ruleId) => (raised(engineFor(scenarioId)[ruleId]) ? 'Y' : ''), { delimiter: ';' })
  const perfect = analyse([{ name: 'synthetic', response: parseResponse(same.text, same.expected) }], same.expected).experts[0]
  assert.equal(perfect.fp + perfect.fn, 0); assert.equal(perfect.kappa, 1); assert.equal(perfect.sensitivity, 1); assert.equal(perfect.disagreements.length, 0)
  assert.equal(perfect.common.agreed, COMMON.length); assert.equal(perfect.n, 12 * SPECIFIC.length)
  assert.deepEqual(perfect.intervals.kappa, [1, 1])

  // Plant: one requirement the expert expects and the engine does not, one the reverse, one "not sure", one unreadable cell, one write-in.
  const first = same.expected.scenarios[0], engine = engineFor(first.id)
  const notRaised = SPECIFIC.filter(id => !raised(engine[id])), isRaised = SPECIFIC.filter(id => raised(engine[id]))
  assert.ok(isRaised.length >= 1 && notRaised.length >= 3)
  const planted = fill(selection, (code, scenarioId, ruleId) => {
    if (code === first.code && ruleId === notRaised[0]) return 'Y'
    if (code === first.code && ruleId === isRaised[0]) return 'N'
    if (code === first.code && ruleId === notRaised[1]) return '?'
    if (code === first.code && ruleId === notRaised[2]) return 'perhaps'
    return raised(engineFor(scenarioId)[ruleId]) ? 'Y' : ''
  }, { every: id => (id === COMMON[0] ? 'N' : 'Y'), other: { 'OTHER-1': { [first.code]: 'Fumigation certificate | importer asks' } } })
  const response = parseResponse(planted.text, planted.expected)
  const result = analyse([{ name: 'synthetic', response }], planted.expected), e = result.experts[0]
  assert.equal(e.fn, 2, 'the planted "Y" and the planted "?" are requirements the engine did not raise')
  assert.equal(e.fp, 1); assert.equal(e.unsure, 1); assert.equal(e.unreadable, 1); assert.equal(e.n, 12 * SPECIFIC.length - 1)
  assert.equal(e.tp, perfect.tp - 1); assert.equal(e.common.agreed, COMMON.length - 1)
  assert.deepEqual(e.other, [{ code: first.code, text: 'Fumigation certificate | importer asks' }])
  assert.ok(e.kappa < 1 && e.kappa > 0.8)
  const strict = analyse([{ name: 'synthetic', response }], planted.expected, { unsureCounts: false }).experts[0]
  assert.equal(strict.fn, 1, 'leaving "not sure" cells out removes that disagreement'); assert.equal(strict.n, e.n - 1)
  const report = resultsMarkdown(result, analyse([{ name: 'synthetic', response }], planted.expected, { unsureCounts: false }))
  assert.match(report, /Expected by the expert, not raised by TradeGrid \(2\)/); assert.match(report, /Fumigation certificate \/ importer asks/); assert.match(report, /1 cell\(s\) were left out/)
  // Two experts: agreement between them is reported.
  const two = analyse([{ name: 'A', response }, { name: 'B', response: parseResponse(same.text, same.expected) }], planted.expected)
  assert.equal(two.pairs.length, 1); assert.ok(two.pairs[0].kappa < 1)
})

test('with no returned sheets the analysis produces nothing; a damaged sheet is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradegrid-expert-'))
  try {
    const selection = writePack(dir, { count: 6 })
    assert.equal(analyseFolder(dir), null)
    assert.ok(!fs.existsSync(path.join(dir, 'RESULTS.md')))
    const filled = fill(selection, (code, scenarioId, ruleId) => (raised(engineFor(scenarioId)[ruleId]) ? 'yes' : 'no'))
    fs.writeFileSync(path.join(dir, 'responses', 'E1.csv'), filled.text)
    assert.equal(analyseFolder(dir).result.experts[0].name, 'E1')
    fs.writeFileSync(path.join(dir, 'responses', 'E2.csv'), filled.text.replace(',S03,', ',removed,'))
    assert.throws(() => analyseFolder(dir), /missing scenario column\(s\): S03/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
