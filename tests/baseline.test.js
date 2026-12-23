// The baseline comparison (docs/BASELINE-COMPARISON.md) must stay reproducible: the stored figures are re-derived
// here from the frozen earlier versions, and the baselines themselves must not have been edited.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { runComparison, markdown, julyInput, julyOutcomes, octoberOutcomes } from '../evaluation/baseline.mjs'
import { scenarios } from '../evaluation/scenarios.js'

const stored = JSON.parse(fs.readFileSync(new URL('../evaluation/baseline-results.json', import.meta.url), 'utf8'))
const result = runComparison()

test('the stored baseline results and report match a fresh run', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(result)), stored, 'run "npm run evaluate:baseline" to refresh the stored results')
  assert.equal(fs.readFileSync(new URL('../docs/BASELINE-COMPARISON.md', import.meta.url), 'utf8'), markdown(result))
})

test('every version is scored on the same decisions, and the counts add up', () => {
  const [july, october, current] = result.versions
  for (const v of result.versions) {
    assert.equal(v.expected + v.clearExpected, result.scenarios * result.requirements)
    assert.equal(v.raised + v.notCovered + v.notRaised, v.expected)
    assert.equal(v.common.expected + v.specific.expected, v.expected)
    assert.equal(Object.values(v.byArea).reduce((sum, area) => sum + area.raised, 0), v.raised)
    assert.equal(v.decisionsOnCovered, v.requirementsCovered * result.scenarios)
  }
  assert.equal(july.expected, october.expected); assert.equal(october.expected, current.expected)
  assert.equal(current.raised, current.expected, 'the current engine matches its own labels')
  assert.ok(july.raised < october.raised && october.raised < current.raised)
})

test('the July prototype is the file published on GitHub, unmodified', { skip: !fs.existsSync(new URL('../.git', import.meta.url)) }, () => {
  let published
  try { published = execFileSync('git', ['show', 'a3c4e44:shared/compliance.js'], { cwd: new URL('..', import.meta.url), stdio: ['ignore', 'pipe', 'ignore'] }).toString() } catch { return }
  assert.equal(fs.readFileSync(new URL('../evaluation/baselines/v1-july/compliance.js', import.meta.url), 'utf8'), published)
})

test('scenario conversion for the July form follows its stated rules', () => {
  const byId = id => scenarios.find(s => s.id === id).shipment
  assert.equal(julyInput(byId('steel-parts-singapore')).shipment.strategicGoods, 'No')
  assert.equal(julyInput(byId('integrated-circuits-china')).shipment.strategicGoods, 'Yes')
  assert.equal(julyInput(byId('no-hs-code-draft')).shipment.strategicGoods, 'Not sure')
  // Land freight had no transport-document item in the prototype; sea freight had the bill of lading.
  assert.equal(julyOutcomes(byId('fresh-ginger-singapore'))['MY-TRANSPORT-DOCUMENT'], 'not_applicable')
  assert.equal(julyOutcomes(byId('steel-parts-singapore'))['MY-TRANSPORT-DOCUMENT'], 'applies')
  assert.equal(julyOutcomes(byId('no-hs-code-draft'))['MY-HS-CLASSIFICATION'], 'applies')
  // The October engine knew only ATIGA: an RCEP claim to Japan is left for manual review.
  assert.equal(octoberOutcomes(byId('televisions-japan-rcep'))['MY-PREFERENTIAL-ORIGIN'], 'unknown')
  assert.equal(octoberOutcomes(byId('sugar-indonesia-atiga'))['MY-PREFERENTIAL-ORIGIN'], 'applies')
})
