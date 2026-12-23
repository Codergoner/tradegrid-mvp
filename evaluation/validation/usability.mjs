// Usability test kit: task sheet, facilitator answer key (computed from the engine, so it cannot drift from the
// software), a response template, and the scoring of returned results.
//
//   node evaluation/validation/usability.mjs pack      write the kit to docs/evidence/validation/usability/
//   node evaluation/validation/usability.mjs analyse   read responses/*.csv there and write RESULTS.md
//
// Nothing here invents a participant. With no files in responses/ the analysis writes nothing.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluateShipment, screenHsCode, RULESET_VERSION } from '../../shared/rules.js'
import { emptyShipment, emptyProduct, invoiceTotal } from '../../shared/shipment.js'
import { parseCsv } from './expert.mjs'

export const KIT_DIR = fileURLToPath(new URL('../../docs/evidence/validation/usability/', import.meta.url))

// ---- the task shipment (all parties fictional) ----------------------------------------------------------------------
export const TASK = {
  buyer: { companyName: 'Sample Timber Imports Pty Ltd (fictional)', address: '12 Example Road, Fremantle WA 6160', country: 'Australia', contactPerson: 'Alex Example', email: 'buyer@example.com' },
  route: { destinationCountry: 'Australia', mode: 'Sea', incoterm: 'FOB', namedPlace: 'Port Klang', currency: 'USD', departureDate: '2027-02-10', arrivalDate: '2027-03-01', departurePoint: 'Port Klang (Westport)', arrivalPoint: 'Fremantle', paymentTerms: '30 days from invoice' },
  product: { name: 'Tropical hardwood plywood, 18 mm', description: 'Tropical hardwood plywood sheets, 18 mm, 1220 x 2440 mm', hsCode: '4412.33', countryOfOrigin: 'Malaysia', quantity: '600', unit: 'pieces', unitPrice: '28.50', packageCount: '12', packageType: 'Pallet', netWeight: '9600', grossWeight: '10200' },
  declarationNumber: 'K2-DEMO-000123',
  // Not the code the lookup screen opens with (1511.10), so the participant has to use it. The destination is left as the screen shows it.
  lookupCode: '4015.12', lookupDestination: 'Netherlands'
}
/** The shipment as a careful participant would record it from the task card. */
export function taskShipment({ woodPackaging = 'yes' } = {}) {
  const s = emptyShipment()
  s.exporter = { companyName: 'Participant Exports Sdn. Bhd. (fictional)', registrationNumber: '000000-P (fictional)', address: '1 Jalan Contoh, 40000 Shah Alam, Selangor', country: 'Malaysia', contactPerson: 'Participant', email: 'participant@example.com', phone: '' }
  s.buyer = { ...s.buyer, ...TASK.buyer }
  Object.assign(s.shipment, TASK.route, { screening: { strategicGoods: 'no', restrictedGoodsChecked: 'yes', plantOrAnimalMaterial: 'no', endUserKnown: 'yes', dangerousGoods: 'no', woodPackaging, halalClaim: 'no', healthCertificateRequested: 'no' } })
  s.products = [{ ...emptyProduct(), ...TASK.product, screening: { hsConfirmed: true, strategicItem: 'no', plantOrAnimalMaterial: 'no', controls: {} } }]
  return s
}

export const TASKS = [
  { id: 't1', title: 'Record a new shipment', say: 'A customer has confirmed the order on your task card. Record it in TradeGrid as a new shipment and save it.', success: 'The shipment is saved with the buyer, route, product line (including the HS code) and the screening answers from the card.' },
  { id: 't2', title: 'Find the licences this shipment needs', say: 'Apart from the usual customs paperwork, which licences, permits or treatments does this particular shipment need, and who issues or controls each one? Tell me when you have your answer.', success: 'Names both shipment-specific requirements in the answer key. Partial: names one.' },
  { id: 't3', title: 'Find the law behind a requirement', say: 'Your manager asks which law the timber export licence comes from. Find it.', success: 'Points to the legal basis shown for the timber requirement (see the answer key).' },
  { id: 't4', title: 'Record evidence', say: `Your customs agent has lodged the export declaration. The declaration number is ${TASK.declarationNumber}. Record this in TradeGrid.`, success: 'Evidence for the export declaration is recorded with the number and a "filed" status.' },
  { id: 't5', title: 'Produce the commercial invoice', say: 'Produce a draft commercial invoice for the buyer and tell me the invoice total.', success: 'A draft invoice PDF is generated and the participant states the correct total.' },
  { id: 't6', title: 'Say what still blocks review', say: 'Could you send this shipment to your manager for internal review right now? If not, what is still needed?', success: 'Says no, and names at least one true blocker shown by the system (documents not finalised, or evidence still to record).' },
  { id: 't7', title: 'React to a change', say: 'The warehouse now says the plywood will go on plastic pallets, not wooden ones. Update the shipment, then tell me what changed in the requirements.', success: 'Changes the wood-packaging answer and reports that the wood-packaging treatment requirement no longer applies.' },
  { id: 't8', title: 'Look up a tariff code', say: `A different customer asks about exporting goods under HS code ${TASK.lookupCode}. Without creating a shipment, find out which licence that code points to.`, success: 'Uses the HS code lookup and names the licensing regime in the answer key.' }
]

/** Facts the facilitator checks answers against, read from the engine. */
export function answerKey() {
  const before = evaluateShipment(taskShipment()), after = evaluateShipment(taskShipment({ woodPackaging: 'no' }))
  const common = new Set(evaluateShipment(taskShipment({ woodPackaging: 'no' })).results.filter(r => r.applicability === 'applies').map(r => r.ruleId))
  const byId = (evaluation, id) => evaluation.results.find(r => r.ruleId === id)
  const specific = before.results.filter(r => r.applicability === 'applies' && (!common.has(r.ruleId) || r.ruleId === 'MY-MTIB-TIMBER'))
  const timber = byId(before, 'MY-MTIB-TIMBER')
  return {
    ruleset: RULESET_VERSION,
    specific: specific.map(r => ({ ruleId: r.ruleId, title: r.title, agency: r.source?.agency || '' })),
    timberLaw: (timber.sources?.length ? timber.sources : [timber.source]).filter(Boolean).map(s => ({ agency: s.agency, law: s.law })),
    declarationRule: byId(before, 'MY-CUSTOMS-K2-DECLARATION').title,
    invoiceTotal: invoiceTotal(taskShipment()), currency: TASK.route.currency,
    applicable: before.results.filter(r => r.applicability === 'applies' && r.evidence?.kind !== 'advisory').length, unknown: before.results.filter(r => r.applicability === 'unknown').length,
    changed: before.results.filter(r => byId(after, r.ruleId).applicability !== r.applicability).map(r => ({ ruleId: r.ruleId, title: r.title, before: r.applicability, after: byId(after, r.ruleId).applicability })),
    lookup: screenHsCode(TASK.lookupCode, { destination: TASK.lookupDestination }).hits.map(hit => ({ ruleId: hit.ruleId, label: hit.label, strength: hit.strength }))
  }
}

const money = (value, currency) => `${currency} ${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export function taskCard() {
  const { buyer, route, product } = TASK
  return ['# Task card: the order to record', '', 'Everything on this card is fictional. Use it for the tasks the facilitator reads out. There are no trick questions; we are testing the software, not you.', '',
    '## Buyer', '', `- Company: ${buyer.companyName}`, `- Address: ${buyer.address}`, `- Country: ${buyer.country}`, `- Contact person: ${buyer.contactPerson}`, `- Email: ${buyer.email}`, '',
    '## Route and terms', '', `- From Malaysia to ${route.destinationCountry}, by ${route.mode.toLowerCase()} freight`, `- Leaves ${route.departurePoint} on 10 February 2027; arrives ${route.arrivalPoint} on 1 March 2027`, `- Terms: ${route.incoterm} ${route.namedPlace}, priced in ${route.currency}, payment ${route.paymentTerms}`, '- Standard export, no trade-agreement tariff claim', '',
    '## Goods', '', `- ${product.description}`, `- HS code ${product.hsCode} (confirmed by your customs agent), made in Malaysia`, `- ${product.quantity} ${product.unit} at ${route.currency} ${product.unitPrice} each`, `- Packed on ${product.packageCount} wooden pallets; net weight ${Number(product.netWeight).toLocaleString('en-US')} kg, gross weight ${Number(product.grossWeight).toLocaleString('en-US')} kg`, '',
    '## What you know about the shipment', '', '- The pallets are solid wood.', '- The goods are not dangerous goods, not a strategic item, and carry no halal label.', '- The buyer has not asked for a health certificate.', '- You know the buyer and they are the end-user.', '- Your company has already checked the goods against the list of prohibited exports.', ''].join('\n')
}
export function facilitatorKey() {
  const key = answerKey()
  const L = ['# Facilitator answer key', '', `Generated from the rules engine (ruleset \`${key.ruleset}\`) by \`npm run validate:usability:pack\`. **Do not show this to participants.**`, '',
    'Mark each task **Y** (done without help), **P** (done with one prompt, or partly right) or **N** (not done, wrong, or gave up). Time each task from the end of your reading it out to the participant saying they are finished.', '']
  const expect = {
    t1: ['A new shipment exists with one product line and reference shown at the top of the workspace.'],
    t2: key.specific.map(r => `${r.title}. Issued or controlled by: ${r.agency}.`),
    t3: key.timberLaw.map(s => `${s.agency}: ${s.law}`).slice(0, 1).concat('Any of the sources listed under "Legal basis" for the timber requirement counts.'),
    t4: [`Under "${key.declarationRule}": reference ${TASK.declarationNumber}, status "Filed (user-reported)" or "Accepted by authority (user-reported)".`],
    t5: [`Invoice total: ${money(key.invoiceTotal, key.currency)}.`],
    t6: ['No. Blockers the system shows: the commercial invoice and packing list are not finalised, and evidence is still to be recorded for the applicable requirements.', `At the start the checklist shows ${key.applicable} applicable requirements that need evidence.`],
    t7: key.changed.map(c => `"${c.title}" changes from ${c.before.replace('_', ' ')} to ${c.after.replace('_', ' ')}.`).concat('The system also raises the shipment\'s revision and withdraws any evidence already verified.'),
    t8: key.lookup.map(hit => `${hit.label} (${hit.strength === 'strong' ? 'the code points to it directly' : 'possible, depends on the goods'}).`).concat(`Destination left as the screen shows it (${TASK.lookupDestination}). Naming the first regime is enough.`)
  }
  TASKS.forEach((task, i) => L.push(`## Task ${i + 1}: ${task.title}`, '', `**Read out:** "${task.say}"`, '', `**Counts as done when:** ${task.success}`, '', '**Expected:**', ...expect[task.id].map(line => `- ${line}`), ''))
  return L.join('\n')
}

// ---- questionnaire ---------------------------------------------------------------------------------------------------
// System Usability Scale (Brooke, 1996), standard wording. 1 = strongly disagree, 5 = strongly agree.
export const SUS_ITEMS = [
  'I think that I would like to use this system frequently.', 'I found the system unnecessarily complex.', 'I thought the system was easy to use.',
  'I think that I would need the support of a technical person to be able to use this system.', 'I found the various functions in this system were well integrated.',
  'I thought there was too much inconsistency in this system.', 'I would imagine that most people would learn to use this system very quickly.',
  'I found the system very cumbersome to use.', 'I felt very confident using the system.', 'I needed to learn a lot of things before I could get going with this system.'
]
// Extra statements about this kind of tool. Reported separately; they are not part of the SUS score.
export const EXTRA_ITEMS = [
  'I understood why each requirement was shown for my shipment.',
  'The system made clear what it does not check or do for me.',
  'I would act on this checklist without confirming it with a customs agent or the authority.'
]
export const RESPONSE_COLUMNS = ['participant', 'role', 'years_in_export_work', ...TASKS.flatMap(t => [`${t.id}_done`, `${t.id}_seconds`, `${t.id}_ease`]), ...SUS_ITEMS.map((_, i) => `sus${i + 1}`), ...EXTRA_ITEMS.map((_, i) => `extra${i + 1}`), 'comment']

export function questionnaire() {
  const scale = '1 = strongly disagree … 5 = strongly agree'
  return ['# Participant questionnaire', '', 'Participant code: ________  (the facilitator fills this in; do not write your name)', '',
    '## About you', '', '1. What is your role? ______________________________', '2. How many years have you worked with export shipments? ______ (write 0 if none)', '3. How do you find out today which permits a shipment needs? ______________________________', '',
    '## After each task', '', 'The facilitator will ask after every task: **"Overall, how easy or difficult was this task?"** Answer from 1 (very difficult) to 7 (very easy).', '',
    '## After all tasks', '', `Circle one number for each statement. ${scale}.`, '', '| # | Statement | 1 | 2 | 3 | 4 | 5 |', '|---|---|---|---|---|---|---|',
    ...SUS_ITEMS.map((item, i) => `| ${i + 1} | ${item} | ○ | ○ | ○ | ○ | ○ |`), '',
    'Three more statements, same scale:', '', '| # | Statement | 1 | 2 | 3 | 4 | 5 |', '|---|---|---|---|---|---|---|', ...EXTRA_ITEMS.map((item, i) => `| ${String.fromCharCode(65 + i)} | ${item} | ○ | ○ | ○ | ○ | ○ |`), '',
    '## In your own words', '', '- What was the most confusing part? ______________________________', '- What would stop you using this for real shipments? ______________________________', '- Was anything missing that you expected to see? ______________________________', ''].join('\n')
}
export const responseTemplate = () => '\uFEFF' + RESPONSE_COLUMNS.join(',') + '\r\n'

// ---- scoring ---------------------------------------------------------------------------------------------------------
/** SUS score 0-100 for ten answers of 1-5. A missing answer is scored as the midpoint (3), as Brooke's instructions say. */
export function susScore(answers) {
  if (answers.length !== 10) throw new Error('SUS needs ten answers')
  let missing = 0
  const total = answers.reduce((sum, raw, i) => { let v = Number(raw); if (!Number.isInteger(v) || v < 1 || v > 5) { v = 3; missing++ } return sum + (i % 2 === 0 ? v - 1 : 5 - v) }, 0)
  return { score: total * 2.5, missing }
}
const T95 = [null, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042]
export function describe(values) {
  const v = values.filter(x => Number.isFinite(x)).sort((a, b) => a - b), n = v.length
  if (!n) return { n: 0, mean: null, sd: null, median: null, min: null, max: null, interval: null }
  const mean = v.reduce((a, b) => a + b, 0) / n, sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null
  const median = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2
  const t = n > 1 ? (T95[n - 1] || 1.96) : null
  return { n, mean, sd, median, min: v[0], max: v[n - 1], interval: sd === null ? null : [mean - t * sd / Math.sqrt(n), mean + t * sd / Math.sqrt(n)] }
}
/** Adjusted Wald (Agresti-Coull) 95% interval for a completion rate; behaves sensibly with a handful of participants. */
export function completionInterval(done, n) {
  if (!n) return null
  const z = 1.96, adjusted = (done + z * z / 2) / (n + z * z), half = z * Math.sqrt(adjusted * (1 - adjusted) / (n + z * z))
  return [Math.max(0, adjusted - half), Math.min(1, adjusted + half)]
}
// Mean SUS score of each adjective rating in Bangor, Kortum and Miller (2009); the label is the nearest mean.
const ADJECTIVES = [[12.5, 'worst imaginable'], [20.3, 'awful'], [35.7, 'poor'], [50.9, 'OK'], [71.4, 'good'], [85.5, 'excellent'], [90.9, 'best imaginable']]
export const adjective = score => ADJECTIVES.reduce((best, entry) => (Math.abs(entry[0] - score) < Math.abs(best[0] - score) ? entry : best))[1]
export const acceptability = score => (score >= 70 ? 'acceptable' : score >= 50 ? 'marginal' : 'not acceptable')

const readDone = raw => ({ y: 'done', yes: 'done', '1': 'done', p: 'partial', partial: 'partial', '0.5': 'partial', n: 'failed', no: 'failed', '0': 'failed' })[String(raw ?? '').trim().toLowerCase()] || null
export function parseResponses(text) {
  const rows = parseCsv(text).filter(row => row.some(cell => String(cell).trim()))
  if (!rows.length) return []
  const header = rows[0].map(h => String(h).trim().toLowerCase()), missing = RESPONSE_COLUMNS.filter(c => !header.includes(c))
  if (missing.length) throw new Error(`The results file is missing column(s): ${missing.join(', ')}`)
  const cell = (row, name) => String(row[header.indexOf(name)] ?? '').trim()
  return rows.slice(1).filter(row => cell(row, 'participant')).map(row => ({
    participant: cell(row, 'participant'), role: cell(row, 'role'), years: cell(row, 'years_in_export_work') === '' ? null : Number(cell(row, 'years_in_export_work')),
    tasks: Object.fromEntries(TASKS.map(t => [t.id, { done: readDone(cell(row, `${t.id}_done`)), seconds: cell(row, `${t.id}_seconds`) === '' ? null : Number(cell(row, `${t.id}_seconds`)), ease: cell(row, `${t.id}_ease`) === '' ? null : Number(cell(row, `${t.id}_ease`)) }])),
    sus: SUS_ITEMS.map((_, i) => cell(row, `sus${i + 1}`)), extra: EXTRA_ITEMS.map((_, i) => (cell(row, `extra${i + 1}`) === '' ? null : Number(cell(row, `extra${i + 1}`)))), comment: cell(row, 'comment')
  }))
}
export function analyse(participants) {
  const scored = participants.map(p => ({ ...p, ...susScore(p.sus) }))
  const tasks = TASKS.map(task => {
    const rows = scored.map(p => p.tasks[task.id]).filter(t => t.done), done = rows.filter(t => t.done === 'done').length, partial = rows.filter(t => t.done === 'partial').length
    return { id: task.id, title: task.title, attempts: rows.length, done, partial, failed: rows.length - done - partial, rate: rows.length ? done / rows.length : null, interval: completionInterval(done, rows.length),
      seconds: describe(rows.filter(t => t.done === 'done' && Number.isFinite(t.seconds)).map(t => t.seconds)), ease: describe(rows.map(t => t.ease).filter(Number.isFinite)) }
  })
  return { ruleset: RULESET_VERSION, participants: scored.map(p => ({ participant: p.participant, role: p.role, years: p.years, sus: p.score, susMissing: p.missing, comment: p.comment })), sus: describe(scored.map(p => p.score)), tasks,
    extra: EXTRA_ITEMS.map((item, i) => ({ item, ...describe(scored.map(p => p.extra[i]).filter(Number.isFinite)) })) }
}

const one = value => (value === null || value === undefined ? 'n/a' : value.toFixed(1))
const pct = value => (value === null || value === undefined ? 'n/a' : `${Math.round(value * 100)}%`)
const md = text => String(text ?? '').replace(/\|/g, '/').replace(/\r?\n/g, ' ')
export function resultsMarkdown(result) {
  const n = result.participants.length, s = result.sus
  const L = ['# Usability test: results', '', `Software ruleset \`${result.ruleset}\`. Generated by \`npm run validate:usability\` from the files in \`responses/\`; do not edit by hand.`, '', `**${n} participant${n === 1 ? '' : 's'}.** Participants are identified by code only.`, '']
  if (n < 5) L.push(`> With ${n} participant${n === 1 ? '' : 's'} these figures describe this group only. Report them as observations, not as a measurement of the system's usability.`, '')
  L.push('## System Usability Scale', '', '| Measure | Value |', '|---|---|', `| Mean score (0 to 100) | ${one(s.mean)} |`, `| 95% interval for the mean | ${s.interval ? `${one(Math.max(0, s.interval[0]))} to ${one(Math.min(100, s.interval[1]))}` : 'needs at least two participants'} |`, `| Standard deviation | ${one(s.sd)} |`, `| Median, lowest, highest | ${one(s.median)}, ${one(s.min)}, ${one(s.max)} |`,
    `| Nearest adjective rating | ${s.mean === null ? 'n/a' : adjective(s.mean)} |`, `| Acceptability range | ${s.mean === null ? 'n/a' : acceptability(s.mean)} |`, '',
    'Reference points: 68 is the commonly cited average SUS score across published studies. Adjective ratings and acceptability ranges follow Bangor, Kortum and Miller (2009). Check both against the original papers before citing them.', '',
    '| Participant | Role | Years in export work | SUS score | Unanswered SUS items (scored as 3) |', '|---|---|---|---|---|', ...result.participants.map(p => `| ${md(p.participant)} | ${md(p.role)} | ${p.years ?? ''} | ${one(p.sus)} | ${p.susMissing} |`), '')
  L.push('## Tasks', '', 'Done = completed without help. Partial = completed after one prompt, or partly right. Time is for participants who completed the task without help. Ease is the answer to "how easy or difficult was this task?" from 1 (very difficult) to 7 (very easy).', '',
    '| Task | Attempts | Done | Partial | Not done | Completion rate | 95% interval | Median time (s) | Mean ease (1 to 7) |', '|---|---|---|---|---|---|---|---|---|')
  result.tasks.forEach((t, i) => L.push(`| ${i + 1}. ${t.title} | ${t.attempts} | ${t.done} | ${t.partial} | ${t.failed} | ${pct(t.rate)} | ${t.interval ? `${pct(t.interval[0])} to ${pct(t.interval[1])}` : 'n/a'} | ${t.seconds.median === null ? 'n/a' : Math.round(t.seconds.median)} | ${one(t.ease.mean)} |`))
  L.push('', 'Completion intervals use the adjusted Wald method, which is the usual choice for small samples.', '', '## Statements about this kind of tool', '', '1 = strongly disagree, 5 = strongly agree. Not part of the SUS score.', '', '| Statement | Answers | Mean | Lowest | Highest |', '|---|---|---|---|---|', ...result.extra.map(e => `| ${e.item} | ${e.n} | ${one(e.mean)} | ${e.min ?? 'n/a'} | ${e.max ?? 'n/a'} |`), '',
    'For the third statement a high score is not the goal: TradeGrid prepares and records, and tells users to confirm with a customs agent or the authority.', '')
  const comments = result.participants.filter(p => p.comment)
  if (comments.length) L.push('## Comments recorded', '', ...comments.map(p => `- ${md(p.participant)}: ${md(p.comment)}`), '')
  return L.join('\n')
}

export function writeKit(dir) {
  fs.mkdirSync(path.join(dir, 'responses'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'TASK-CARD.md'), taskCard())
  fs.writeFileSync(path.join(dir, 'FACILITATOR-KEY.md'), facilitatorKey())
  fs.writeFileSync(path.join(dir, 'QUESTIONNAIRE.md'), questionnaire())
  fs.writeFileSync(path.join(dir, 'results-template.csv'), responseTemplate())
}
export function analyseFolder(dir) {
  const folder = path.join(dir, 'responses')
  const files = fs.existsSync(folder) ? fs.readdirSync(folder).filter(file => file.toLowerCase().endsWith('.csv')).sort() : []
  const participants = files.flatMap(file => parseResponses(fs.readFileSync(path.join(folder, file), 'utf8')))
  if (!participants.length) return null
  const result = analyse(participants)
  return { result, report: resultsMarkdown(result) }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const command = process.argv[2]
  if (command === 'pack') { writeKit(KIT_DIR); console.log(`Wrote TASK-CARD.md, FACILITATOR-KEY.md, QUESTIONNAIRE.md and results-template.csv in ${KIT_DIR}`) }
  else if (command === 'analyse') {
    const done = analyseFolder(KIT_DIR)
    if (!done) console.log(`No results yet. Copy results-template.csv into ${path.join(KIT_DIR, 'responses')}, add one row per participant, and run this again.`)
    else { fs.writeFileSync(path.join(KIT_DIR, 'RESULTS.md'), done.report); fs.writeFileSync(path.join(KIT_DIR, 'results.json'), JSON.stringify(done.result, null, 2) + '\n'); console.log(done.report) }
  } else { console.log('Usage: node evaluation/validation/usability.mjs pack | analyse'); process.exitCode = 1 }
}
