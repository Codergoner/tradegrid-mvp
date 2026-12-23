// Scenario evaluation of the rules engine.
//
// Each scenario is a shipment with a hand-labelled expected outcome for EVERY rule. The labels were written by the
// developer from the legal register before the scenarios were run, by stating which regimes a trade practitioner
// would expect for that shipment. This measures whether the engine implements its specification (verification); it
// is not a measurement against customs decisions (validation), which would need real declarations and outcomes.
//
// Usage: node evaluation/run.mjs [--write]   (--write refreshes docs/EVALUATION.md and evaluation/results.json)
import fs from 'node:fs'
import { performance } from 'node:perf_hooks'
import { evaluateShipment, rules, regulationSources, RULESET_VERSION, RULESET_REVIEWED } from '../shared/rules.js'
import { AGREEMENTS } from '../shared/fta.js'
import { CONTROLS } from '../shared/controls.js'
import { DESTINATION_COVERAGE } from '../shared/reference.js'
import { scenarios, expectedFor } from './scenarios.js'

const OUTCOMES = ['applies', 'unknown', 'not_applicable']

export function runEvaluation() {
  const rows = []
  const confusion = Object.fromEntries(OUTCOMES.map(e => [e, Object.fromEntries(OUTCOMES.map(a => [a, 0]))]))
  const perRule = Object.fromEntries(rules.map(rule => [rule.id, { total: 0, correct: 0 }]))
  for (const scenario of scenarios) {
    const expected = expectedFor(scenario)
    const evaluation = evaluateShipment(scenario.shipment)
    const mismatches = []
    for (const result of evaluation.results) {
      const want = expected[result.ruleId]
      if (!want) throw new Error(`Scenario ${scenario.id} has no expectation for ${result.ruleId}`)
      confusion[want][result.applicability]++
      perRule[result.ruleId].total++
      if (want === result.applicability) perRule[result.ruleId].correct++
      else mismatches.push({ ruleId: result.ruleId, expected: want, actual: result.applicability, reason: result.reason })
    }
    rows.push({ id: scenario.id, title: scenario.title, basis: scenario.basis, differs: Object.entries(scenario.expect).map(([ruleId, outcome]) => ({ ruleId, outcome })), rules: evaluation.results.length, applies: evaluation.results.filter(r => r.applicability === 'applies').length, unknown: evaluation.results.filter(r => r.applicability === 'unknown').length, mismatches })
  }
  const total = rows.reduce((sum, row) => sum + row.rules, 0)
  const wrong = rows.reduce((sum, row) => sum + row.mismatches.length, 0)
  // Safety metric: a requirement that should apply (or be flagged unknown) must never be reported as not applicable.
  const missed = confusion.applies.not_applicable + confusion.unknown.not_applicable
  const shouldFlag = OUTCOMES.reduce((sum, a) => sum + confusion.applies[a] + confusion.unknown[a], 0)
  const overFlagged = confusion.not_applicable.applies + confusion.not_applicable.unknown
  const shouldClear = OUTCOMES.reduce((sum, a) => sum + confusion.not_applicable[a], 0)
  return {
    ruleset: RULESET_VERSION, reviewed: RULESET_REVIEWED, scenarios: rows.length, decisions: total, correct: total - wrong, accuracy: (total - wrong) / total,
    scenariosFullyCorrect: rows.filter(row => row.mismatches.length === 0).length,
    recallFlagged: shouldFlag ? (shouldFlag - missed) / shouldFlag : 1, missedRequirements: missed,
    specificity: shouldClear ? (shouldClear - overFlagged) / shouldClear : 1, overFlagged,
    confusion, perRule, rows
  }
}

export function benchmark(iterations = 2000) {
  const sample = scenarios.map(s => s.shipment)
  for (let i = 0; i < 200; i++) evaluateShipment(sample[i % sample.length])
  const times = []
  for (let i = 0; i < iterations; i++) { const start = performance.now(); evaluateShipment(sample[i % sample.length]); times.push(performance.now() - start) }
  times.sort((a, b) => a - b)
  const at = q => times[Math.min(times.length - 1, Math.floor(q * times.length))]
  return { iterations, meanMs: times.reduce((a, b) => a + b, 0) / times.length, p50Ms: at(0.5), p95Ms: at(0.95), p99Ms: at(0.99), maxMs: times[times.length - 1] }
}

export function coverage() {
  const agencies = new Set(regulationSources.map(source => source.agency))
  const cited = new Set(rules.flatMap(rule => [rule.sourceId, ...(rule.relatedSourceIds || [])]))
  return {
    rules: rules.length, gatedRules: rules.filter(rule => rule.evidence.kind !== 'advisory').length, advisoryRules: rules.filter(rule => rule.evidence.kind === 'advisory').length,
    sources: regulationSources.length, sourcesCitedByRules: cited.size, agencies: agencies.size,
    sourcesByVerification: Object.fromEntries(['official', 'secondary', 'unverified'].map(level => [level, regulationSources.filter(source => (source.verification || 'official') === level).length])),
    goodsControls: CONTROLS.length, hsIndicators: CONTROLS.reduce((sum, control) => sum + control.hs.strong.length + control.hs.weak.length, 0),
    agreementsInForce: AGREEMENTS.filter(a => a.status === 'in_force').length, destinationProfiles: Object.keys(DESTINATION_COVERAGE).length,
    rulesByCategory: rules.reduce((acc, rule) => ({ ...acc, [rule.category]: (acc[rule.category] || 0) + 1 }), {})
  }
}

const pct = value => `${(value * 100).toFixed(1)}%`
const ms = value => `${value.toFixed(3)} ms`

export function markdown(result, bench, cover) {
  const lines = []
  lines.push('# Rules engine evaluation', '', `Ruleset \`${result.ruleset}\` (reviewed ${result.reviewed}). Generated by \`npm run evaluate\`; do not edit by hand.`, '')
  lines.push('## What this measures', '', 'Each scenario is a realistic shipment with a hand-labelled expected outcome (applies, unknown or not applicable) for every rule. The run compares the engine\'s output with the labels. This is **verification** that the engine implements its specification. It is not validation against customs decisions: the labels come from the same legal register as the rules, written by the developer, not by a customs officer or licensed agent.', '',
    'Read the headline figure with that in mind. The engine is deterministic and the same person wrote the rules and the labels, so full agreement is the expected result and mainly shows that the rules do what their author intended and keep doing so after a change. Where reading the gazette showed a label was wrong (for example, pepper is not among the spices printed for the FAMA item), the rule and the label were corrected together. Independent labelling of these scenarios by a licensed customs agent is the outstanding validation step.', '')
  lines.push('## Summary', '', '| Measure | Result |', '|---|---|')
  lines.push(`| Scenarios | ${result.scenarios} |`, `| Rule decisions checked | ${result.decisions} (${result.scenarios} scenarios x ${cover.rules} rules) |`, `| Decisions matching the label | ${result.correct} (${pct(result.accuracy)}) |`, `| Scenarios with every rule correct | ${result.scenariosFullyCorrect} of ${result.scenarios} |`)
  lines.push(`| Requirements that should be flagged and were (recall) | ${pct(result.recallFlagged)} (${result.missedRequirements} missed) |`, `| Rules correctly cleared as not applicable (specificity) | ${pct(result.specificity)} (${result.overFlagged} over-flagged) |`)
  lines.push(`| Evaluation time per shipment | mean ${ms(bench.meanMs)}, median ${ms(bench.p50Ms)}, 95th percentile ${ms(bench.p95Ms)} (${bench.iterations} runs) |`, '')
  lines.push('## Confusion matrix', '', '| Expected \\ Engine | applies | unknown | not applicable |', '|---|---|---|---|')
  for (const e of OUTCOMES) lines.push(`| **${e.replace('_', ' ')}** | ${OUTCOMES.map(a => result.confusion[e][a]).join(' | ')} |`)
  lines.push('', '## Coverage', '', '| Item | Count |', '|---|---|')
  lines.push(`| Rules | ${cover.rules} (${cover.gatedRules} need evidence, ${cover.advisoryRules} information only) |`, `| Acts, orders and official sources in the register | ${cover.sources} |`, `| Sources read on the official site / secondary source / not independently verified | ${cover.sourcesByVerification.official} / ${cover.sourcesByVerification.secondary} / ${cover.sourcesByVerification.unverified} |`, `| Agencies and permit issuers | ${cover.agencies} |`, `| Goods-control regimes | ${cover.goodsControls} |`, `| HS indicators | ${cover.hsIndicators} |`, `| Trade agreements in force | ${cover.agreementsInForce} |`, `| Destination profiles | ${cover.destinationProfiles} |`, '')
  lines.push('| Area | Rules |', '|---|---|', ...Object.entries(cover.rulesByCategory).map(([category, count]) => `| ${category} | ${count} |`), '')
  lines.push('## Scenarios', '', '| # | Scenario | Applies | Unknown | Mismatches |', '|---|---|---|---|---|')
  result.rows.forEach((row, i) => lines.push(`| ${i + 1} | ${row.title} | ${row.applies} | ${row.unknown} | ${row.mismatches.length ? row.mismatches.map(m => `\`${m.ruleId}\` expected ${m.expected}, got ${m.actual}`).join('; ') : 'none'} |`))
  lines.push('', '## Expected outcomes and their basis', '', 'For each scenario: the rules expected to differ from the baseline (an ordinary manufactured-goods export, where only the rules common to every export apply), and why.', '', '| # | Scenario | Rules that differ from the baseline | Basis |', '|---|---|---|---|')
  result.rows.forEach((row, i) => lines.push(`| ${i + 1} | ${row.title} | ${row.differs.length > 12 ? `${row.differs.length} rules, all unknown` : row.differs.map(d => `\`${d.ruleId}\` ${d.outcome.replace('_', ' ')}`).join('<br>') || 'none'} | ${String(row.basis).replace(/\|/g, '/')} |`))
  lines.push('')
  return lines.join('\n')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runEvaluation(), bench = benchmark(), cover = coverage()
  const report = markdown(result, bench, cover)
  if (process.argv.includes('--write')) {
    fs.writeFileSync(new URL('../docs/EVALUATION.md', import.meta.url), report)
    fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({ ...result, benchmark: bench, coverage: cover }, null, 2))
  }
  console.log(report)
  if (result.correct !== result.decisions) process.exitCode = 1
}
