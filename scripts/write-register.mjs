// Writes docs/LEGAL-REGISTER.md from the ruleset data, so the document cannot drift from what the engine uses.
// Usage: node scripts/write-register.mjs
import fs from 'node:fs'
import { rules, regulationSources, RULESET_VERSION, RULESET_REVIEWED, registerStats, HEIGHTENED_SCREENING } from '../shared/rules.js'
import { CONTROLS, formatHs } from '../shared/controls.js'
import { AGREEMENTS } from '../shared/fta.js'
import { DESTINATION_COVERAGE } from '../shared/reference.js'
import { PROHIBITION_ORDER, PROHIBITION_ITEMS, SCHEDULE_LABELS, formatTariffCode, prohibitionOrderStats } from '../shared/prohibition-match.js'

const CATEGORY = { customs: 'Customs', strategic: 'Strategic trade and security', commodity: 'Commodity boards', agriculture: 'Plants, animals and food', health: 'Health products and chemicals', environment: 'Environment', resources: 'Minerals and energy', culture: 'Heritage and biological resources', transport: 'Transport and packaging', origin: 'Origin and trade agreements', fiscal: 'Tax, duties and finance', destination: 'Destination country', platform: 'Data and electronic records' }
const VERIFIED = { official: 'Official text read', secondary: 'Secondary source', unverified: 'Not verified' }
const cell = text => String(text ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
const stats = registerStats(), order = prohibitionOrderStats()
const out = []
out.push('# Legal register', '', `Generated from the ruleset data by \`npm run register\`. Ruleset **${RULESET_VERSION}**, reviewed ${RULESET_REVIEWED}.`, '',
  'This register lists every Act, order and official procedure the rules engine draws on, the rules built on each, and how each source was checked. It is an aid to preparation. It is not legal advice, and a review date is not proof that a provision is still current.', '',
  '| Measure | Count |', '|---|---|', `| Sources in the register | ${stats.sources} |`, `| Deterministic rules | ${stats.rules} |`, `| Goods-control regimes | ${stats.controls} |`, `| Agencies and permit issuers named | ${stats.agencies} |`, `| Trade agreements | ${stats.agreements} |`, `| Destination profiles | ${stats.destinations} |`,
  `| Entries transcribed from the Prohibition of Exports Order | ${order.rows} rows in ${order.items} items, ${order.codes} distinct tariff codes |`, '')
const byVerification = Object.fromEntries(Object.keys(VERIFIED).map(v => [v, regulationSources.filter(s => s.verification === v).length]))
out.push(`How the sources were checked: ${byVerification.official} against the official text, ${byVerification.secondary} against a secondary source (the official text could not be reached), ${byVerification.unverified} not verified.`, '')

out.push('## 1. Sources', '')
for (const [category, label] of Object.entries(CATEGORY)) {
  const list = regulationSources.filter(s => s.category === category)
  if (!list.length) continue
  out.push(`### ${label}`, '', '| Law or source | Agency | What it requires of an exporter | Rules | Checked |', '|---|---|---|---|---|')
  for (const s of list) {
    const used = rules.filter(r => [r.sourceId, ...(r.relatedSourceIds || [])].includes(s.id)).map(r => `\`${r.id}\``).join(', ') || 'Reference only'
    out.push(`| [${cell(s.title)}](${s.url})<br>${cell(s.law)} | ${cell(s.agency)} | ${cell(s.summary)}${s.note ? `<br>*Note: ${cell(s.note)}*` : ''} | ${used} | ${VERIFIED[s.verification]}, ${s.reviewed} |`)
  }
  out.push('')
}

out.push('## 2. Rules', '', 'Each rule returns one of three outcomes: *applies*, *not applicable* or *unknown*. Unknown never counts as a pass: a reviewer must resolve it before a package can be approved.', '',
  '| Rule | Applies to | Evidence expected | Severity | Main source |', '|---|---|---|---|---|')
for (const r of rules) out.push(`| \`${r.id}\`<br>${cell(r.title)} | ${cell(r.scope)} | ${cell(r.evidence.expected || r.evidence.kind)} | ${r.severity} | ${cell(regulationSources.find(s => s.id === r.sourceId)?.title)} |`)
out.push('')

out.push('## 3. Goods-control regimes and their tariff-code indicators', '', 'A specific indicator makes the rule apply. A possible indicator makes it unknown until the exporter answers the question for that line. An exporter\'s "no" that contradicts a specific indicator goes to a reviewer.', '',
  '| Regime | Rule | Specific indicators | Possible indicators |', '|---|---|---|---|')
for (const c of CONTROLS) out.push(`| ${cell(c.label)} | \`${c.ruleId}\` | ${c.hs.strong.map(formatHs).join(', ') || 'none'}${(c.hs.exclude || []).length ? `<br>excluding ${c.hs.exclude.map(formatHs).join(', ')}` : ''} | ${c.hs.weak.map(formatHs).join(', ') || 'none'} |`)
out.push('')

out.push(`## 4. ${PROHIBITION_ORDER.citation}`, '', `Made under the ${PROHIBITION_ORDER.madeUnder}; in operation ${PROHIBITION_ORDER.inForce}. Amending orders applied: ${(PROHIBITION_ORDER.amendments.applied || []).map(a => a.citation).join('; ') || 'none'}.`, '',
  'The schedules are held as data and matched against each line\'s tariff code. The table below summarises each item; the full rows, with every printed code and the manner of export for each territory, are in `shared/prohibition-order.js` and on the Regulations page of the app.', '')
for (const [schedule, label] of Object.entries(SCHEDULE_LABELS)) {
  const rows = PROHIBITION_ITEMS.filter(i => String(i.schedule) === schedule)
  if (!rows.length) continue
  out.push(`### ${label}`, '', '| Item | Goods | Tariff codes printed (to 6 digits) | Document | Issued by |', '|---|---|---|---|---|')
  for (const number of [...new Set(rows.map(r => r.item))]) {
    const group = rows.filter(r => r.item === number), head = group[0]
    const codes = [...new Set(group.flatMap(r => r.hs.map(code => code.slice(0, 6))))]
    const goods = head.goods.split(': ')[0]
    out.push(`| ${number} | ${cell(goods.length > 160 ? `${goods.slice(0, 159)}…` : goods)}${group.length > 1 ? ` (${group.length} entries)` : ''} | ${head.allGoods ? 'All goods' : codes.length ? `${codes.slice(0, 24).map(formatTariffCode).join(', ')}${codes.length > 24 ? ` and ${codes.length - 24} more` : ''}` : 'None printed'}${head.destination && head.destination !== 'All countries' ? `<br>Destination: ${cell(head.destination)}` : ''} | ${cell([...new Set(group.map(r => r.instrument))].join('; '))} | ${cell([...new Set(group.map(r => r.authority).filter(Boolean))].join('; ') || '—')} |`)
  }
  out.push('')
}

out.push('## 5. Trade agreements', '', '| Agreement | Partners | Proof of origin | Issuer | Status |', '|---|---|---|---|---|')
for (const a of AGREEMENTS) out.push(`| [${cell(a.short)}](${a.url})<br>${cell(a.name)} | ${cell(a.partners.join(', '))} | ${cell(a.proof)} | ${cell(a.issuer)} | ${a.status === 'in_force' ? 'In force' : 'Not in force'}${a.inForce ? `, ${cell(a.inForce)}` : ''}${a.note ? `<br>${cell(a.note)}` : ''} |`)
out.push('')

out.push('## 6. Destinations', '', 'Import requirements are the importer\'s responsibility. A profile tells the exporter what to hand over. A destination without a profile is recorded and flagged for manual review.', '', '| Destination | Coverage | Note |', '|---|---|---|')
for (const [country, tier] of Object.entries(DESTINATION_COVERAGE)) out.push(`| ${country} | ${tier.tier} | ${cell(tier.note)} |`)
out.push('', '### Destinations with heightened end-user screening', '', '| Destination | Note |', '|---|---|')
for (const [country, note] of Object.entries(HEIGHTENED_SCREENING)) out.push(`| ${country} | ${cell(typeof note === 'string' ? note : note.note || JSON.stringify(note))} |`)
out.push('')

fs.writeFileSync(new URL('../docs/LEGAL-REGISTER.md', import.meta.url), out.join('\n'))
console.log(`Wrote docs/LEGAL-REGISTER.md: ${stats.sources} sources, ${stats.rules} rules, ${order.rows} Order entries.`)
