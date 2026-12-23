// Baseline comparison: the 50 evaluation scenarios run through three versions of TradeGrid's rule logic.
//
//   v1  July 2026 prototype     evaluation/baselines/v1-july/compliance.js   (9 checklist items)
//   v2  October 2026 engine     evaluation/baselines/v2-october/rules.js     (10 rules)
//   v3  current engine          shared/rules.js                              (55 rules)
//
// Question answered: of the requirements that the scenario labels say should be raised for a shipment, how many does
// each version raise by name? The labels are the ones in evaluation/scenarios.js. They were written by the developer
// for the current ruleset, so the current engine matches them by construction; the comparison measures how much the
// earlier versions would have left for the exporter to find unaided. It is not an independent measure of legal accuracy.
//
// Crediting rule (mechanical, applied the same way to every version): a version is credited with a requirement for a
// shipment only when its own output for that shipment names that requirement as applying or as needing an answer.
// A requirement the version has no rule for is "not covered". A requirement it has a rule for but does not raise is
// "not raised".
//
// Usage: node evaluation/baseline.mjs [--write]
//   --write refreshes docs/BASELINE-COMPARISON.md, evaluation/baseline-results.json and docs/evidence/figures/fig-4-1-baseline-comparison.svg
import fs from 'node:fs'
import crypto from 'node:crypto'
import { evaluateShipment as evaluateCurrent, rules, regulationSources, RULESET_VERSION } from '../shared/rules.js'
import { evaluateShipment as evaluateOctober, rules as octoberRules, regulationSources as octoberSources, RULESET_VERSION as OCTOBER_VERSION } from './baselines/v2-october/rules.js'
import { buildComplianceChecklist, regulationSources as julySources, REGULATION_VERSION as JULY_VERSION } from './baselines/v1-july/compliance.js'
import { scenarios, expectedFor } from './scenarios.js'

const A = 'applies', U = 'unknown', N = 'not_applicable'
const flagged = outcome => outcome === A || outcome === U
const ruleById = Object.fromEntries(rules.map(rule => [rule.id, rule]))

// ---- v1 (July) -----------------------------------------------------------------------------------------------------
// The prototype had its own form. This turns a scenario into the answers a user would have given on that form.
// It used the first product line only, one yes/no/not-sure question for strategic goods, and a product category.
export function julyInput(shipment) {
  const s = shipment.shipment || {}, answers = s.screening || {}, lines = shipment.products || [], first = lines[0] || {}
  const strategic = answers.strategicGoods === 'yes' || lines.some(p => p.screening?.strategicItem === 'yes') ? 'Yes' : answers.strategicGoods === 'no' ? 'No' : 'Not sure'
  return {
    exporter: shipment.exporter, buyer: shipment.buyer,
    shipment: { destinationCountry: s.destinationCountry, departureDate: s.departureDate, arrivalDate: s.arrivalDate, mode: s.mode, productCategory: s.productCategory, preferentialTariff: Boolean(s.preferentialTariff), strategicGoods: strategic, customsRestrictionChecked: answers.restrictedGoodsChecked === 'yes' },
    products: [{ name: first.name, description: first.description, hsCode: first.hsCode, quantity: first.quantity, cartonCount: first.packageCount, netWeight: first.netWeight, grossWeight: first.grossWeight }]
  }
}
// Each July checklist item, and the current rule it corresponds to.
export const JULY_MAP = {
  'Commercial Invoice': 'MY-COMMERCIAL-DOCUMENTS', 'Packing List': 'MY-COMMERCIAL-DOCUMENTS', 'Customs Export Declaration (K2)': 'MY-CUSTOMS-K2-DECLARATION',
  'Prohibited / Restricted Export Screening': 'MY-PROHIBITED-RESTRICTED-SCREENING', 'Air Waybill': 'MY-TRANSPORT-DOCUMENT', 'Bill of Lading': 'MY-TRANSPORT-DOCUMENT',
  'ATIGA Origin Evidence': 'MY-PREFERENTIAL-ORIGIN', 'Strategic Trade Act Screening / Permit': 'MY-STA-STRATEGIC-ITEMS', 'MAQIS Permit / Inspection Verification': 'MY-MAQIS-PLANT-ANIMAL'
}
const JULY_HS_WARNING = 'HS code is missing'
export function julyOutcomes(shipment) {
  const input = julyInput(shipment)
  const { items, warnings } = buildComplianceChecklist(input)
  const out = {}
  for (const item of items) {
    const ruleId = JULY_MAP[item.name]
    if (!ruleId) throw new Error(`July checklist item has no mapping: ${item.name}`)
    const outcome = !item.required ? N : ruleId === 'MY-STA-STRATEGIC-ITEMS' && input.shipment.strategicGoods === 'Not sure' ? U : A
    if (!flagged(out[ruleId])) out[ruleId] = outcome
  }
  // HS classification was not a checklist item. The prototype raised it only as a warning when the code was missing.
  out['MY-HS-CLASSIFICATION'] = warnings.some(text => text.startsWith(JULY_HS_WARNING)) ? A : N
  return out
}

// ---- v2 (October) --------------------------------------------------------------------------------------------------
// The October engine reads the same shipment record as the current one. Two of its ten rules were renamed since.
export const OCTOBER_MAP = { 'MY-ATIGA-PREFERENTIAL-ORIGIN': 'MY-PREFERENTIAL-ORIGIN', 'MY-CHEMICALS-COVERAGE': 'MY-CHEMICALS-SCREENING' }
export function octoberOutcomes(shipment) {
  const out = {}
  for (const result of evaluateOctober(shipment).results) {
    const ruleId = OCTOBER_MAP[result.ruleId] || result.ruleId
    if (!ruleById[ruleId]) throw new Error(`October rule has no mapping: ${result.ruleId}`)
    out[ruleId] = result.applicability
  }
  return out
}

export const currentOutcomes = shipment => Object.fromEntries(evaluateCurrent(shipment).results.map(result => [result.ruleId, result.applicability]))

export const VERSIONS = [
  { key: 'july', label: 'July 2026 prototype', short: 'July prototype', version: JULY_VERSION, rules: 9, ruleUnit: 'checklist items', sources: julySources.length, outcomes: julyOutcomes, covered: [...new Set([...Object.values(JULY_MAP), 'MY-HS-CLASSIFICATION'])] },
  { key: 'october', label: 'October 2026 engine', short: 'October engine', version: OCTOBER_VERSION, rules: octoberRules.length, ruleUnit: 'rules', sources: octoberSources.length, outcomes: octoberOutcomes, covered: octoberRules.map(rule => OCTOBER_MAP[rule.id] || rule.id) },
  { key: 'current', label: 'Current engine', short: 'Current engine', version: RULESET_VERSION, rules: rules.length, ruleUnit: 'rules', sources: regulationSources.length, outcomes: currentOutcomes, covered: rules.map(rule => rule.id) }
]

// Requirements the labels expect for an ordinary manufactured-goods export: the ones common to every export.
const COMMON = Object.entries(expectedFor({ expect: {} })).filter(([, outcome]) => outcome === A).map(([ruleId]) => ruleId)
const AREA_NAMES = { customs: 'Customs procedure', fiscal: 'Duties, payment and tax', strategic: 'Strategic trade, sanctions and arms', commodity: 'Commodity board licences', agriculture: 'Agriculture, food and wildlife', health: 'Health and chemicals', environment: 'Environment and waste', resources: 'Minerals', culture: 'Heritage and biological material', transport: 'Transport and packaging', origin: 'Origin', destination: 'Destination requirements' }
const tally = () => ({ expected: 0, raised: 0 })

export function runComparison() {
  const perVersion = Object.fromEntries(VERSIONS.map(v => [v.key, {
    key: v.key, label: v.label, version: v.version, rules: v.rules, ruleUnit: v.ruleUnit, sources: v.sources, requirementsCovered: v.covered.length,
    expected: 0, raised: 0, notCovered: 0, notRaised: 0, clearExpected: 0, overFlagged: 0, exactOnCovered: 0, decisionsOnCovered: 0, scenariosComplete: 0,
    critical: tally(), common: tally(), specific: tally(), byArea: {}, misses: [], overFlags: [], differences: []
  }]))
  const rows = []
  for (const scenario of scenarios) {
    const expected = expectedFor(scenario)
    const row = { id: scenario.id, title: scenario.title, expected: Object.values(expected).filter(flagged).length, raised: {}, missing: {} }
    for (const v of VERSIONS) {
      const stats = perVersion[v.key], got = v.outcomes(scenario.shipment), covered = new Set(v.covered)
      let raisedHere = 0
      const missing = []
      for (const rule of rules) {
        const want = expected[rule.id], has = covered.has(rule.id), answer = has ? got[rule.id] : undefined
        if (has && answer === undefined) throw new Error(`${v.key} gave no answer for covered rule ${rule.id} in ${scenario.id}`)
        const area = (stats.byArea[rule.category] ||= tally())
        if (has) { stats.decisionsOnCovered++; if (answer === want) stats.exactOnCovered++; else stats.differences.push({ scenario: scenario.id, ruleId: rule.id, expected: want, actual: answer }) }
        if (flagged(want)) {
          const groups = [stats, area, COMMON.includes(rule.id) ? stats.common : stats.specific, ...(rule.severity === 'critical' ? [stats.critical] : [])]
          groups.forEach(group => { group.expected++ })
          if (flagged(answer)) { groups.forEach(group => { group.raised++ }); raisedHere++ }
          else { missing.push(rule.id); if (has) stats.notRaised++; else stats.notCovered++; stats.misses.push({ scenario: scenario.id, ruleId: rule.id, why: has ? 'not raised' : 'not covered' }) }
        } else {
          stats.clearExpected++
          if (flagged(answer)) { stats.overFlagged++; stats.overFlags.push({ scenario: scenario.id, ruleId: rule.id, actual: answer }) }
        }
      }
      row.raised[v.key] = raisedHere; row.missing[v.key] = missing
      if (!missing.length) stats.scenariosComplete++
    }
    rows.push(row)
  }
  // Sensitivity: the July prototype collected an HS code and warned only when it was absent. Credit it in every scenario.
  const july = perVersion.july
  const hsExtra = july.misses.filter(miss => miss.ruleId === 'MY-HS-CLASSIFICATION').length
  const checksums = Object.fromEntries(['v1-july/compliance.js', 'v2-october/rules.js', 'v2-october/reference.js', 'v2-october/shipment.js'].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(new URL(`./baselines/${file}`, import.meta.url))).digest('hex')]))
  return {
    ruleset: RULESET_VERSION, scenarios: scenarios.length, requirements: rules.length, decisions: scenarios.length * rules.length, commonRequirements: COMMON,
    versions: VERSIONS.map(v => perVersion[v.key]), rows,
    sensitivity: { julyCreditedWithHsClassificationEverywhere: { raised: july.raised + hsExtra, expected: july.expected } },
    baselineChecksums: checksums
  }
}

const pct = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : 'n/a')
const share = group => `${group.raised} of ${group.expected} (${pct(group.raised, group.expected)})`
const title = ruleId => ruleById[ruleId].title

export function markdown(result) {
  const [july, october, current] = result.versions
  const L = []
  L.push('# Baseline comparison: three versions of the rule logic on the same 50 scenarios', '', `Current ruleset \`${result.ruleset}\`. Generated by \`npm run evaluate:baseline\`; do not edit by hand.`, '')
  L.push('## What this measures', '',
    'The same 50 scenario shipments are run through three versions of TradeGrid\'s rule logic: the July 2026 prototype, the October 2026 engine, and the current engine. For each scenario the labels in `evaluation/scenarios.js` say which of the 55 requirements should be raised (as applying, or as needing an answer before it can be decided). The comparison counts how many of those each version raises by name.', '',
    '**How to read it.** The labels were written by the developer for the current ruleset, so the current engine matches them by construction (see `docs/EVALUATION.md`). The figures for the earlier versions therefore show how much of today\'s requirement set those versions would have left for the exporter to identify unaided. They do not show that any version is legally correct; that needs an independent expert (see `docs/evidence/validation/`).', '',
    '**The scenarios favour the current engine.** 49 of the 50 scenarios were written to exercise goods-specific, destination-specific or claim-specific rules, which the earlier versions mostly did not have. On a typical mix of ordinary manufactured-goods exports the gap would be smaller. The split between requirements common to every export and requirements specific to the shipment (below) shows this.', '',
    '**Crediting rule.** A version is credited with a requirement for a shipment only when its own output for that shipment names the requirement. All three versions include a general instruction to screen the goods against the Customs (Prohibition of Exports) Order; that instruction is itself one of the 55 requirements and is credited to each version that gives it. It is not counted as raising the specific licences that the Order contains, because it leaves the exporter to find them.', '')
  L.push('## Summary', '', `| Measure | ${result.versions.map(v => v.label).join(' | ')} |`, '|---|---|---|---|')
  const line = (name, fn) => L.push(`| ${name} | ${result.versions.map(fn).join(' | ')} |`)
  line('Ruleset identifier', v => `\`${v.version}\``)
  line('Rules', v => `${v.rules} ${v.ruleUnit}`)
  line('Cited sources', v => String(v.sources))
  line(`Requirements it can raise (of ${result.requirements})`, v => String(v.requirementsCovered))
  line('Requirements that should be raised, and were', v => share(v))
  line('Missed because the version has no rule for it', v => String(v.notCovered))
  line('Missed although the version has a rule for it', v => String(v.notRaised))
  line('Raised although the label says not applicable', v => `${v.overFlagged} of ${v.clearExpected}`)
  line(`Scenarios with nothing missed (of ${result.scenarios})`, v => String(v.scenariosComplete))
  line('Critical-severity requirements raised', v => share(v.critical))
  line('Same answer as the label, on the rules the version has', v => `${v.exactOnCovered} of ${v.decisionsOnCovered} (${pct(v.exactOnCovered, v.decisionsOnCovered)})`)
  L.push('', `Sensitivity check: the July prototype collected an HS code but raised classification only as a warning when the code was missing. Crediting it with HS classification in every scenario would change its figure to ${result.sensitivity.julyCreditedWithHsClassificationEverywhere.raised} of ${july.expected} (${pct(result.sensitivity.julyCreditedWithHsClassificationEverywhere.raised, july.expected)}).`, '')
  L.push('## Common requirements and shipment-specific requirements', '', `"Common" means the ${result.commonRequirements.length} requirements the labels expect for an ordinary manufactured-goods export. "Specific" means every other requirement: those triggered by the goods, the destination, the transport, or a claim.`, '', `| Group | ${result.versions.map(v => v.label).join(' | ')} |`, '|---|---|---|---|')
  line('Common to every export', v => share(v.common)); line('Specific to the shipment', v => share(v.specific))
  L.push('', '## By area', '', `| Area | Should be raised | ${result.versions.map(v => v.label).join(' | ')} |`, '|---|---|---|---|---|')
  for (const [area, name] of Object.entries(AREA_NAMES)) { const any = current.byArea[area]; if (any?.expected) L.push(`| ${name} | ${any.expected} | ${result.versions.map(v => `${v.byArea[area].raised} (${pct(v.byArea[area].raised, any.expected)})`).join(' | ')} |`) }
  L.push(`| **All areas** | **${current.expected}** | ${result.versions.map(v => `**${v.raised} (${pct(v.raised, v.expected)})**`).join(' | ')} |`, '')
  L.push('![Figure: share of expected requirements raised, by area and version](evidence/figures/fig-4-1-baseline-comparison.svg)', '')
  L.push('## By scenario', '', 'Number of requirements that should be raised, and how many each version raised. The last column lists what the October engine did not raise.', '', '| # | Scenario | Should be raised | July | October | Current | Not raised by the October engine |', '|---|---|---|---|---|---|---|')
  result.rows.forEach((row, i) => L.push(`| ${i + 1} | ${row.title} | ${row.expected} | ${row.raised.july} | ${row.raised.october} | ${row.raised.current} | ${row.missing.october.length > 8 ? `${row.missing.october.length} requirements` : row.missing.october.map(id => `\`${id}\``).join(', ') || 'none'} |`))
  L.push('', '## Where an earlier version disagrees with the label on a rule it has', '', 'These are the cases where the earlier version had a rule for the requirement but gave a different answer from the label. "Unknown" means the version asked for more information before deciding.', '')
  for (const v of [july, october]) {
    const grouped = {}
    for (const d of v.differences) (grouped[`${d.ruleId}|${d.expected}|${d.actual}`] ||= []).push(d.scenario)
    L.push(`### ${v.label}`, '', Object.keys(grouped).length ? '| Requirement | Label | This version | Scenarios |' : 'None.', ...(Object.keys(grouped).length ? ['|---|---|---|---|'] : []))
    for (const [key, list] of Object.entries(grouped).sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]))) {
      const [ruleId, expected, actual] = key.split('|')
      L.push(`| ${title(ruleId)} (\`${ruleId}\`) | ${expected.replace('_', ' ')} | ${actual.replace('_', ' ')} | ${list.length}${list.length <= 5 ? `: ${list.join(', ')}` : ''} |`)
    }
    L.push('')
  }
  L.push('## Requirements most often missed by the October engine', '', '| Requirement | Scenarios where it should be raised and was not |', '|---|---|')
  const counts = {}
  for (const miss of october.misses) counts[miss.ruleId] = (counts[miss.ruleId] || 0) + 1
  Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 15).forEach(([ruleId, n]) => L.push(`| ${title(ruleId)} (\`${ruleId}\`) | ${n} |`))
  L.push('', '## How each version was run', '',
    '- **July prototype.** `evaluation/baselines/v1-july/compliance.js`, unmodified from commit `a3c4e44`. Its form differed from the current one, so each scenario is converted to the answers a user would have given on that form (`julyInput` in `evaluation/baseline.mjs`): the first product line only, the product category, the transport mode, whether a preferential tariff is claimed, and one yes / no / not sure answer for strategic goods. A checklist item marked required counts as raised.',
    '- **October engine.** `evaluation/baselines/v2-october/`, unmodified. It reads the same shipment record as the current engine, so scenarios are passed to it unchanged. Two of its rules were later renamed and are matched to their successors: ATIGA origin to preferential origin, and chemicals coverage to chemicals screening.',
    '- **Current engine.** `shared/rules.js`, as used by the application.',
    '- Checksums of the baseline files are in `evaluation/baseline-results.json`. `tests/baseline.test.js` re-runs the comparison and fails if the stored figures no longer match.', '')
  return L.join('\n')
}

// Figure 4.1: horizontal grouped bars, one group per area, one bar per version. Static image for a printed report:
// one hue stepped light to dark in version order (also separable in greyscale), value at every bar end, legend on top.
export function figure(result) {
  const colors = ['#84b9f3', '#257de0', '#0e3d7e'], ink = '#191919', ink2 = '#666666', grid = '#e7e7e7', axis = '#c2c2c2'
  const current = result.versions[2]
  const groups = [...Object.entries(AREA_NAMES).filter(([area]) => current.byArea[area]?.expected).map(([area, name]) => ({ name, n: current.byArea[area].expected, values: result.versions.map(v => v.byArea[area].raised / current.byArea[area].expected) })),
    { name: 'All areas', n: current.expected, values: result.versions.map(v => v.raised / v.expected), total: true }]
  const W = 1000, left = 300, right = 70, top = 78, bar = 11, gap = 2, groupGap = 16, plotW = W - left - right
  const groupH = bar * 3 + gap * 2
  const H = top + groups.length * (groupH + groupGap) + 46
  const x = value => left + value * plotW
  const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, Helvetica, sans-serif" role="img" aria-label="Share of expected requirements raised, by area and version">`, `<rect width="${W}" height="${H}" fill="#ffffff"/>`]
  out.push(`<text x="20" y="30" font-size="17" font-weight="bold" fill="${ink}">Share of expected requirements raised, by area and version</text>`)
  let lx = 20
  result.versions.forEach((v, i) => { out.push(`<rect x="${lx}" y="44" width="14" height="14" rx="2" fill="${colors[i]}"/>`, `<text x="${lx + 20}" y="56" font-size="13" fill="${ink2}">${esc(v.label)} (${v.rules} ${v.ruleUnit})</text>`); lx += 44 + (v.label.length + String(v.rules).length + v.ruleUnit.length + 4) * 7.1 })
  for (const tick of [0, 0.25, 0.5, 0.75, 1]) out.push(`<line x1="${x(tick)}" y1="${top - 6}" x2="${x(tick)}" y2="${H - 40}" stroke="${tick === 0 ? axis : grid}" stroke-width="1"/>`, `<text x="${x(tick)}" y="${H - 22}" font-size="12" fill="${ink2}" text-anchor="middle">${tick * 100}%</text>`)
  groups.forEach((group, g) => {
    const y0 = top + g * (groupH + groupGap)
    if (group.total) out.push(`<line x1="20" y1="${y0 - groupGap / 2}" x2="${W - 20}" y2="${y0 - groupGap / 2}" stroke="${axis}" stroke-width="1"/>`)
    out.push(`<text x="${left - 12}" y="${y0 + groupH / 2 - 2}" font-size="13" fill="${ink}" text-anchor="end"${group.total ? ' font-weight="bold"' : ''}>${esc(group.name)}</text>`, `<text x="${left - 12}" y="${y0 + groupH / 2 + 13}" font-size="11" fill="${ink2}" text-anchor="end">${group.n} expected</text>`)
    group.values.forEach((value, i) => {
      const y = y0 + i * (bar + gap), w = Math.max(value * plotW, 0)
      if (w > 0) out.push(`<path d="M${left},${y} h${Math.max(w - 3, 0)} a3,3 0 0 1 3,3 v${bar - 6} a3,3 0 0 1 -3,3 h-${Math.max(w - 3, 0)} z" fill="${colors[i]}"/>`)
      out.push(`<text x="${x(value) + 6}" y="${y + bar - 1.5}" font-size="11" fill="${ink2}">${Math.round(value * 100)}%</text>`)
    })
  })
  out.push(`<text x="${left}" y="${H - 5}" font-size="11" fill="${ink2}">${result.scenarios} scenarios; ${current.expected} requirement decisions that the labels say should be raised. Labels written for the current ruleset.</text>`, '</svg>')
  return out.join('\n')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runComparison()
  const report = markdown(result)
  if (process.argv.includes('--write')) {
    fs.writeFileSync(new URL('../docs/BASELINE-COMPARISON.md', import.meta.url), report)
    fs.writeFileSync(new URL('./baseline-results.json', import.meta.url), JSON.stringify(result, null, 2) + '\n')
    fs.mkdirSync(new URL('../docs/evidence/figures/', import.meta.url), { recursive: true })
    fs.writeFileSync(new URL('../docs/evidence/figures/fig-4-1-baseline-comparison.svg', import.meta.url), figure(result) + '\n')
  }
  console.log(report)
}
