// Independent expert check of the rules engine (validation).
//
// A practitioner (customs agent, freight forwarder, trade compliance officer) is given scenario cards and a blank
// sheet, and marks which requirements they would expect for each shipment WITHOUT seeing TradeGrid's answer.
// This script makes the pack and, once filled sheets are returned, scores the engine against each expert.
//
//   node evaluation/validation/expert.mjs sheet [--count 25 | --all]   write the pack to docs/evidence/validation/expert-labelling/
//   node evaluation/validation/expert.mjs analyse                      read responses/*.csv there and write RESULTS.md
//
// Nothing here invents a response. With no files in responses/ the analysis writes nothing.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluateShipment, rules, RULESET_VERSION } from '../../shared/rules.js'
import { CONTROLS } from '../../shared/controls.js'
import { EXPORT_PROCEDURES } from '../../shared/reference.js'
import { NON_PREFERENTIAL } from '../../shared/fta.js'
import { scenarios, expectedFor } from '../scenarios.js'
import { julyOutcomes, octoberOutcomes } from '../baseline.mjs'

export const PACK_DIR = fileURLToPath(new URL('../../docs/evidence/validation/expert-labelling/', import.meta.url))
const raised = outcome => outcome === 'applies' || outcome === 'unknown'
const ruleById = Object.fromEntries(rules.map(rule => [rule.id, rule]))
const AREAS = { customs: 'Customs procedure', fiscal: 'Duties, payment and tax', strategic: 'Strategic trade, sanctions and arms', commodity: 'Commodity board licences', agriculture: 'Agriculture, food and wildlife', health: 'Health and chemicals', environment: 'Environment and waste', resources: 'Minerals', culture: 'Heritage and biological material', transport: 'Transport and packaging', origin: 'Origin', destination: 'Destination requirements' }

// Requirements the ruleset raises for every export. The expert answers these once, not per scenario.
export const COMMON = Object.entries(expectedFor({ expect: {} })).filter(([, outcome]) => outcome === 'applies').map(([ruleId]) => ruleId)
export const SPECIFIC = rules.map(rule => rule.id).filter(id => !COMMON.includes(id))

// ---- choosing scenarios ---------------------------------------------------------------------------------------------
// Drafts with no screening answers test how the engine handles missing data; an expert cannot judge them from a card.
const answersOf = scenario => Object.values(scenario.shipment.shipment.screening || {})
export const eligibleScenarios = () => scenarios.filter(s => answersOf(s).filter(a => a === 'unknown').length < 3 && s.shipment.products.every(p => p.hsCode))

/** Greedy cover: keep adding the scenario that exercises the most not-yet-covered specific requirements, then fill in order. */
export function selectScenarios(count) {
  const pool = eligibleScenarios()
  if (!count || count >= pool.length) return pool
  const flags = new Map(pool.map(s => [s.id, new Set(Object.entries(expectedFor(s)).filter(([id, o]) => raised(o) && SPECIFIC.includes(id)).map(([id]) => id))]))
  const chosen = [], covered = new Set()
  while (chosen.length < count) {
    let best = null, gain = 0
    for (const s of pool) { if (chosen.includes(s)) continue; const g = [...flags.get(s.id)].filter(id => !covered.has(id)).length; if (g > gain) { best = s; gain = g } }
    if (!best) break
    chosen.push(best); flags.get(best.id).forEach(id => covered.add(id))
  }
  for (const s of pool) { if (chosen.length >= count) break; if (!chosen.includes(s)) chosen.push(s) }
  return pool.filter(s => chosen.includes(s))
}
export const codeOf = index => `S${String(index + 1).padStart(2, '0')}`

// ---- scenario cards (what the expert sees) --------------------------------------------------------------------------
const YES_NO = { yes: 'Yes', no: 'No', unknown: 'Not answered' }
const SHIPMENT_QUESTIONS = [
  ['dangerousGoods', 'Declared by the exporter as dangerous goods for transport'], ['woodPackaging', 'Solid-wood packaging (pallets, crates, dunnage) is used'],
  ['halalClaim', 'The goods are described or labelled as halal'], ['healthCertificateRequested', 'The buyer asked for a health certificate or certificate of free sale'],
  ['strategicGoods', 'The exporter thinks an item may be a strategic item, or the end-use may be controlled'], ['endUserKnown', 'The exporter knows who the end-user is'],
  ['plantOrAnimalMaterial', 'The exporter says the goods contain plant or animal material']
]
export function card(scenario, code) {
  const s = scenario.shipment.shipment, lines = scenario.shipment.products
  const out = [`### ${code}`, '', `- **Goods:** ${lines.map(p => `${p.name} (HS ${p.hsCode}), origin ${p.countryOfOrigin}${p.packageType && p.packageType !== 'Carton' ? `, packed in: ${String(p.packageType).toLowerCase()}` : ''}`).join('; ')}`,
    `- **From / to:** Malaysia to ${s.destinationCountry}, by ${String(s.mode).toLowerCase()} freight`,
    `- **Customs procedure:** ${EXPORT_PROCEDURES[s.exportProcedure || 'standard']?.label || s.exportProcedure}`,
    `- **Origin claim:** ${!s.originClaim ? 'none' : s.originClaim === NON_PREFERENTIAL ? 'the buyer asked for an ordinary (non-preferential) certificate of origin' : `the buyer will claim a preferential tariff under ${s.originClaim}`}`,
    '- **What the exporter has stated:**']
  for (const [key, label] of SHIPMENT_QUESTIONS) out.push(`  - ${label}: ${YES_NO[s.screening?.[key]] || 'Not answered'}`)
  lines.forEach(p => {
    if (p.screening?.strategicItem && p.screening.strategicItem !== 'no') out.push(`  - Strategic item (for ${p.name}): ${YES_NO[p.screening.strategicItem]}`)
    for (const [controlId, answer] of Object.entries(p.screening?.controls || {})) { const control = CONTROLS.find(c => c.id === controlId); out.push(`  - Asked "${control?.question || controlId}" the exporter answered: ${YES_NO[answer] || answer}`) }
  })
  return out.join('\n')
}
export function cardsMarkdown(selection) {
  return ['# Scenario cards', '', `${selection.length} export shipments from Malaysia. All companies are fictional. Each card gives everything known about the shipment.`, '',
    'The exporter\'s statements are what the exporter typed in. They may be wrong. Judge the shipment from the goods as described.', '',
    ...selection.flatMap((scenario, i) => [card(scenario, codeOf(i)), ''])].join('\n')
}

// ---- the sheet ------------------------------------------------------------------------------------------------------
const csvCell = value => (/[",\n;]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value))
const csvLine = cells => cells.map(csvCell).join(',')
export const EXTRA_ROWS = ['OTHER-1', 'OTHER-2', 'COMMENT']
export function sheetCsv(selection) {
  const codes = selection.map((_, i) => codeOf(i))
  const lines = [csvLine(['requirement_id', 'section', 'area', 'requirement', 'EVERY', ...codes]),
    csvLine(['', '', '', 'Shipment (see the scenario cards)', '', ...selection.map(s => s.shipment.products.map(p => p.name).join(' + ') + ' to ' + s.shipment.shipment.destinationCountry)])]
  for (const id of COMMON) lines.push(csvLine([id, 'A', AREAS[ruleById[id].category], ruleById[id].title, '', ...codes.map(() => '-')]))
  for (const id of SPECIFIC) lines.push(csvLine([id, 'B', AREAS[ruleById[id].category], ruleById[id].title, '-', ...codes.map(() => '')]))
  lines.push(csvLine(['OTHER-1', 'C', '', 'Any other requirement you would expect (write its name in the cell)', '-', ...codes.map(() => '')]))
  lines.push(csvLine(['OTHER-2', 'C', '', 'A second other requirement, if any', '-', ...codes.map(() => '')]))
  lines.push(csvLine(['COMMENT', 'C', '', 'Comment on this shipment (optional)', '-', ...codes.map(() => '')]))
  return lines.join('\r\n') + '\r\n'
}
const exercisedBy = pool => new Set(pool.flatMap(s => Object.entries(expectedFor(s)).filter(([id, o]) => raised(o) && SPECIFIC.includes(id)).map(([id]) => id)))
/** Which scenarios are on the sheet, and which shipment-specific requirements none of them is expected to trigger. */
export const manifest = selection => ({ ruleset: RULESET_VERSION, scenarios: selection.map((s, i) => ({ code: codeOf(i), id: s.id })), notExercised: SPECIFIC.filter(id => !exercisedBy(selection).has(id)) })

// ---- reading a filled sheet -----------------------------------------------------------------------------------------
/** Small CSV reader: quoted cells, doubled quotes, CR/LF, a byte-order mark, and comma, semicolon or tab separators. */
export function parseCsv(text) {
  const clean = String(text).replace(/^\uFEFF/, '')
  const firstLine = clean.split(/\r?\n/)[0]
  const delimiter = [',', ';', '\t'].map(d => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0]
  const rows = []; let row = [], cell = '', quoted = false
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (quoted) { if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') quoted = false; else cell += ch }
    else if (ch === '"') quoted = true
    else if (ch === delimiter) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && clean[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}
// Y = applies, ? = not sure, N or blank = does not apply. Anything else is reported, never guessed.
export function readAnswer(raw) {
  const value = String(raw ?? '').trim().toLowerCase()
  if (['y', 'yes', 'a', 'applies', 'x', '1', 'true', '✓', '✔'].includes(value)) return 'yes'
  if (['?', 'u', 'unsure', 'not sure', 'maybe', 'depends'].includes(value)) return 'unsure'
  if (['', 'n', 'no', '0', 'false', '-', 'na', 'n/a'].includes(value)) return 'no'
  return null
}
export function parseResponse(text, expected) {
  const rows = parseCsv(text), header = rows[0] || []
  const column = name => header.findIndex(h => String(h).trim().toUpperCase().split(/\s+/)[0] === name)
  const idCol = column('REQUIREMENT_ID'), everyCol = column('EVERY')
  if (idCol < 0) throw new Error('The sheet has no requirement_id column. Use the sheet as generated and keep its first row.')
  const codes = expected.scenarios.map(s => s.code), cols = Object.fromEntries(codes.map(code => [code, column(code)]))
  const missingColumns = codes.filter(code => cols[code] < 0)
  if (missingColumns.length) throw new Error(`The sheet is missing scenario column(s): ${missingColumns.join(', ')}`)
  const byId = new Map(rows.slice(1).filter(r => String(r[idCol] || '').trim()).map(r => [String(r[idCol]).trim(), r]))
  const out = { common: {}, specific: {}, other: [], comments: [], problems: [] }
  for (const id of COMMON) { const row = byId.get(id); const answer = row && everyCol >= 0 ? readAnswer(row[everyCol]) : null; if (!row) out.problems.push(`Row ${id} is missing`); else if (answer === null) out.problems.push(`${id} / EVERY: unreadable answer "${row[everyCol]}"`); out.common[id] = answer }
  for (const code of codes) {
    out.specific[code] = {}
    for (const id of SPECIFIC) {
      const row = byId.get(id); const answer = row ? readAnswer(row[cols[code]]) : null
      if (!row) { if (code === codes[0]) out.problems.push(`Row ${id} is missing`) } else if (answer === null) out.problems.push(`${id} / ${code}: unreadable answer "${row[cols[code]]}"`)
      out.specific[code][id] = answer
    }
    for (const extra of ['OTHER-1', 'OTHER-2']) { const value = String(byId.get(extra)?.[cols[code]] ?? '').trim(); if (value && value !== '-') out.other.push({ code, text: value }) }
    const comment = String(byId.get('COMMENT')?.[cols[code]] ?? '').trim(); if (comment && comment !== '-') out.comments.push({ code, text: comment })
  }
  return out
}

// ---- statistics -----------------------------------------------------------------------------------------------------
export function agreement({ tp, fp, fn, tn }) {
  const n = tp + fp + fn + tn, ratio = (a, b) => (b ? a / b : null)
  const po = ratio(tp + tn, n), pe = n ? ((tp + fp) * (tp + fn) + (fn + tn) * (fp + tn)) / (n * n) : null
  return { n, tp, fp, fn, tn, agreement: po, kappa: pe === null || pe === 1 ? null : (po - pe) / (1 - pe),
    sensitivity: ratio(tp, tp + fn), precision: ratio(tp, tp + fp), specificity: ratio(tn, tn + fp), positiveAgreement: ratio(2 * tp, 2 * tp + fp + fn), negativeAgreement: ratio(2 * tn, 2 * tn + fp + fn) }
}
const tableOf = cells => cells.reduce((t, c) => { t[c.expert ? (c.system ? 'tp' : 'fn') : (c.system ? 'fp' : 'tn')]++; return t }, { tp: 0, fp: 0, fn: 0, tn: 0 })
function mulberry32(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
/** 95% interval by resampling whole scenarios (decisions within a scenario are not independent). */
export function bootstrap(cellsByScenario, measures, { rounds = 2000, seed = 20261223 } = {}) {
  const groups = Object.values(cellsByScenario), random = mulberry32(seed), samples = Object.fromEntries(measures.map(m => [m, []]))
  for (let r = 0; r < rounds; r++) {
    const stats = agreement(tableOf(groups.map(() => groups[Math.floor(random() * groups.length)]).flat()))
    for (const m of measures) if (stats[m] !== null) samples[m].push(stats[m])
  }
  return Object.fromEntries(measures.map(m => { const v = samples[m].sort((a, b) => a - b); return [m, v.length < rounds * 0.9 ? null : [v[Math.floor(0.025 * v.length)], v[Math.min(v.length - 1, Math.floor(0.975 * v.length))]]] }))
}

// ---- scoring --------------------------------------------------------------------------------------------------------
export function analyse(responses, expected, { unsureCounts = true } = {}) {
  const byId = Object.fromEntries(scenarios.map(s => [s.id, s]))
  const systems = { current: s => Object.fromEntries(evaluateShipment(s.shipment).results.map(r => [r.ruleId, r])), october: s => octoberOutcomes(s.shipment), july: s => julyOutcomes(s.shipment) }
  const engine = Object.fromEntries(expected.scenarios.map(({ code, id }) => [code, systems.current(byId[id])]))
  const expertSays = answer => answer === 'yes' || (unsureCounts && answer === 'unsure')
  const experts = responses.map(({ name, response }) => {
    const cellsByScenario = {}, disagreements = []
    let unreadable = 0, unsure = 0
    const earlier = { october: { raised: 0, expected: 0 }, july: { raised: 0, expected: 0 } }
    for (const { code, id } of expected.scenarios) {
      cellsByScenario[code] = []
      const october = systems.october(byId[id]), july = systems.july(byId[id])
      for (const ruleId of SPECIFIC) {
        const answer = response.specific[code]?.[ruleId]
        if (answer === null || answer === undefined) { unreadable++; continue }
        if (answer === 'unsure') { unsure++; if (!unsureCounts) continue }
        const expert = expertSays(answer), result = engine[code][ruleId], system = raised(result.applicability)
        cellsByScenario[code].push({ expert, system })
        if (expert) { for (const [key, got] of [['october', october], ['july', july]]) { earlier[key].expected++; if (raised(got[ruleId])) earlier[key].raised++ } }
        if (expert !== system) disagreements.push({ code, scenario: byId[id].title, ruleId, title: ruleById[ruleId].title, expert: answer, engine: result.applicability, reason: result.reason })
      }
    }
    const stats = agreement(tableOf(Object.values(cellsByScenario).flat()))
    return { name, ...stats, intervals: bootstrap(cellsByScenario, ['sensitivity', 'precision', 'kappa']), unsure, unreadable, disagreements, earlier,
      common: { agreed: COMMON.filter(id => response.common[id] === 'yes').length, total: COMMON.length, notAgreed: COMMON.filter(id => response.common[id] !== 'yes').map(id => ({ ruleId: id, title: ruleById[id].title, answer: response.common[id] ?? 'unreadable' })) },
      other: response.other, comments: response.comments, problems: response.problems }
  })
  const pairs = []
  for (let a = 0; a < responses.length; a++) for (let b = a + 1; b < responses.length; b++) {
    const cells = []
    for (const { code } of expected.scenarios) for (const ruleId of SPECIFIC) { const x = responses[a].response.specific[code]?.[ruleId], y = responses[b].response.specific[code]?.[ruleId]; if (x && y) cells.push({ expert: expertSays(x), system: expertSays(y) }) }
    pairs.push({ a: responses[a].name, b: responses[b].name, ...agreement(tableOf(cells)) })
  }
  return { ruleset: RULESET_VERSION, scenarios: expected.scenarios.length, specificRequirements: SPECIFIC.length, unsureCounts, experts, pairs }
}

const pct = value => (value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`)
const num = value => (value === null || value === undefined ? 'n/a' : value.toFixed(2))
const range = (interval, fmt) => (interval ? ` (95% interval ${fmt(interval[0])} to ${fmt(interval[1])})` : '')
const md = text => String(text).replace(/\|/g, '/').replace(/\r?\n/g, ' ')
export function resultsMarkdown(result, sensitivity) {
  const L = ['# Expert check of the rules engine: results', '', `Ruleset \`${result.ruleset}\`. Generated by \`npm run validate:expert\` from the sheets in \`responses/\`; do not edit by hand.`, '',
    `**${result.experts.length} expert${result.experts.length === 1 ? '' : 's'}**, ${result.scenarios} scenarios, ${result.specificRequirements} shipment-specific requirements per scenario. Experts are identified by the file name they were given, not by name.`, '',
    '## How to read this', '',
    'Each expert marked, without seeing TradeGrid\'s output, which requirements they would expect for each shipment. A requirement counts as raised by the expert when they marked it "applies" or "not sure", and as raised by TradeGrid when the engine returned "applies" or "unknown". The expert is treated as the reference.', '',
    '- **Found by TradeGrid** (sensitivity): of the requirements the expert expects, the share TradeGrid raised. A low figure means TradeGrid misses things.',
    '- **Confirmed by the expert** (precision): of the requirements TradeGrid raised, the share the expert also expects. A low figure means TradeGrid raises things the expert thinks are unnecessary.',
    '- **Kappa**: agreement beyond what chance would give, from -1 to 1. Most cells are "does not apply" for both, so plain percentage agreement looks high even when the two disagree on what matters; kappa and the two figures above are the ones to report.',
    '- Intervals come from resampling whole scenarios 2,000 times. With one expert and a few dozen scenarios they are wide.', '',
    '## Summary', '', '| Expert | Decisions | Both raise | Only expert | Only TradeGrid | Neither | Found by TradeGrid | Confirmed by expert | Kappa | Plain agreement |', '|---|---|---|---|---|---|---|---|---|---|']
  for (const e of result.experts) L.push(`| ${md(e.name)} | ${e.n} | ${e.tp} | ${e.fn} | ${e.fp} | ${e.tn} | ${pct(e.sensitivity)}${range(e.intervals.sensitivity, pct)} | ${pct(e.precision)}${range(e.intervals.precision, pct)} | ${num(e.kappa)}${range(e.intervals.kappa, num)} | ${pct(e.agreement)} |`)
  L.push('', `"Not sure" answers: ${result.experts.map(e => `${md(e.name)} ${e.unsure}`).join(', ')}. They are counted as raised above.${sensitivity ? ` Leaving those cells out instead gives: ${sensitivity.experts.map(e => `${md(e.name)} found ${pct(e.sensitivity)}, confirmed ${pct(e.precision)}, kappa ${num(e.kappa)}`).join('; ')}.` : ''}`, '')
  L.push('## Requirements common to every export', '', 'Asked once, not per scenario: does this apply to every export shipment from Malaysia?', '', '| Expert | Agreed | Not agreed |', '|---|---|---|')
  for (const e of result.experts) L.push(`| ${md(e.name)} | ${e.common.agreed} of ${e.common.total} | ${e.common.notAgreed.map(r => `${md(r.title)} (${r.answer})`).join('; ') || 'none'} |`)
  L.push('', '## Earlier versions against the same expert', '', 'Of the shipment-specific requirements the expert expects, the share each version raises.', '', '| Expert | July 2026 prototype | October 2026 engine | Current engine |', '|---|---|---|---|')
  for (const e of result.experts) L.push(`| ${md(e.name)} | ${e.earlier.july.raised} of ${e.earlier.july.expected} (${pct(e.earlier.july.expected ? e.earlier.july.raised / e.earlier.july.expected : null)}) | ${e.earlier.october.raised} of ${e.earlier.october.expected} (${pct(e.earlier.october.expected ? e.earlier.october.raised / e.earlier.october.expected : null)}) | ${e.tp} of ${e.tp + e.fn} (${pct(e.sensitivity)}) |`)
  if (result.pairs.length) { L.push('', '## Agreement between experts', '', '| Experts | Decisions | Plain agreement | Kappa |', '|---|---|---|---|'); for (const p of result.pairs) L.push(`| ${md(p.a)} and ${md(p.b)} | ${p.n} | ${pct(p.agreement)} | ${num(p.kappa)} |`) }
  for (const e of result.experts) {
    L.push('', `## Disagreements: ${md(e.name)}`, '', 'Each line needs a decision recorded in the report: is the expert right (a defect or gap in the ruleset), is the engine right, or does it depend on facts the card did not give?', '')
    const missed = e.disagreements.filter(d => !raised(d.engine)), extra = e.disagreements.filter(d => raised(d.engine))
    L.push(`### Expected by the expert, not raised by TradeGrid (${missed.length})`, '', missed.length ? '| Scenario | Requirement | Expert | TradeGrid\'s reason |' : 'None.', ...(missed.length ? ['|---|---|---|---|'] : []))
    for (const d of missed) L.push(`| ${d.code} ${md(d.scenario)} | ${md(d.title)} (\`${d.ruleId}\`) | ${d.expert === 'unsure' ? 'not sure' : 'applies'} | ${md(d.reason)} |`)
    L.push('', `### Raised by TradeGrid, not expected by the expert (${extra.length})`, '', extra.length ? '| Scenario | Requirement | TradeGrid | TradeGrid\'s reason |' : 'None.', ...(extra.length ? ['|---|---|---|---|'] : []))
    for (const d of extra) L.push(`| ${d.code} ${md(d.scenario)} | ${md(d.title)} (\`${d.ruleId}\`) | ${d.engine} | ${md(d.reason)} |`)
    L.push('', `### Requirements the expert added that TradeGrid has no rule for (${e.other.length})`, '', ...(e.other.length ? e.other.map(o => `- ${o.code}: ${md(o.text)}`) : ['None.']))
    if (e.comments.length) L.push('', '### Comments', '', ...e.comments.map(o => `- ${o.code}: ${md(o.text)}`))
    if (e.problems.length || e.unreadable) L.push('', '### Cells that could not be read', '', `${e.unreadable} cell(s) were left out of the figures above.`, '', ...e.problems.slice(0, 40).map(p => `- ${md(p)}`))
  }
  return L.join('\n') + '\n'
}

// ---- command line ---------------------------------------------------------------------------------------------------
export function writePack(dir, { count = 25 } = {}) {
  const selection = selectScenarios(count)
  fs.mkdirSync(path.join(dir, 'responses'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'labelling-sheet.csv'), '\uFEFF' + sheetCsv(selection))
  fs.writeFileSync(path.join(dir, 'scenario-cards.md'), cardsMarkdown(selection))
  fs.writeFileSync(path.join(dir, 'sheet-manifest.json'), JSON.stringify(manifest(selection), null, 2) + '\n')
  return selection
}
export function analyseFolder(dir) {
  const expected = JSON.parse(fs.readFileSync(path.join(dir, 'sheet-manifest.json'), 'utf8'))
  const folder = path.join(dir, 'responses')
  const files = fs.existsSync(folder) ? fs.readdirSync(folder).filter(file => file.toLowerCase().endsWith('.csv')).sort() : []
  if (!files.length) return null
  const responses = files.map(file => ({ name: path.basename(file, path.extname(file)), response: parseResponse(fs.readFileSync(path.join(folder, file), 'utf8'), expected) }))
  const result = analyse(responses, expected), sensitivity = analyse(responses, expected, { unsureCounts: false })
  return { result, report: resultsMarkdown(result, sensitivity) }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'sheet') {
    const count = args.includes('--all') ? 0 : Number(args[args.indexOf('--count') + 1]) || 25
    const selection = writePack(PACK_DIR, { count })
    console.log(`Wrote labelling-sheet.csv, scenario-cards.md and sheet-manifest.json for ${selection.length} scenarios in ${PACK_DIR}`)
  } else if (command === 'analyse') {
    const done = analyseFolder(PACK_DIR)
    if (!done) console.log(`No filled sheets yet. Put each returned sheet in ${path.join(PACK_DIR, 'responses')} as E1.csv, E2.csv, ... and run this again.`)
    else { fs.writeFileSync(path.join(PACK_DIR, 'RESULTS.md'), done.report); fs.writeFileSync(path.join(PACK_DIR, 'results.json'), JSON.stringify(done.result, null, 2) + '\n'); console.log(done.report) }
  } else { console.log('Usage: node evaluation/validation/expert.mjs sheet [--count 25 | --all]\n       node evaluation/validation/expert.mjs analyse'); process.exitCode = 1 }
}
