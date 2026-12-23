import { useEffect, useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { api } from '../api.js'
import { PageHead, Panel, Badge, Notice, LoadingState, ErrorState, fmtDate } from '../components/ui.jsx'
import { screenHsCode } from '../../shared/rules.js'
import { formatHs } from '../../shared/controls.js'
import { matchProhibitionOrder, describeOrderHit, PROHIBITION_ITEMS, PROHIBITION_ORDER, SCHEDULE_LABELS, formatTariffCode, prohibitionOrderStats } from '../../shared/prohibition-match.js'

const CATEGORY_LABELS = { customs: 'Customs', strategic: 'Strategic trade and security', commodity: 'Commodity boards', agriculture: 'Plants, animals and food', health: 'Health products and chemicals', environment: 'Environment', resources: 'Minerals and energy', culture: 'Heritage and biological resources', transport: 'Transport and packaging', origin: 'Origin and trade agreements', fiscal: 'Tax, duties and finance', destination: 'Destination country', platform: 'Data and electronic records' }
const VERIFICATION = { official: ['success', 'Official source read'], secondary: ['warning', 'Secondary source'], unverified: ['danger', 'Not independently verified'] }
const TABS = [['register', 'Legal register'], ['rules', 'Rules'], ['lookup', 'HS code lookup'], ['order', 'Prohibition of Exports Order'], ['agreements', 'Trade agreements'], ['destinations', 'Destinations'], ['versions', 'Ruleset versions']]

export default function RegulationsPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState('register')
  const load = () => api.get('/api/regulations').then(setData).catch(setError)
  useEffect(() => { load() }, [])
  if (error) return <ErrorState error={error} retry={load}/>
  if (!data) return <LoadingState/>
  const stats = data.stats || {}
  return <>
    <PageHead eyebrow="Rules engine" title="Legal register and ruleset" description={`Current ruleset ${data.version}, reviewed ${fmtDate(data.reviewed)}. Review dates are when a person last checked the source; they are not proof that a rule is still current.`}/>
    <div className="stat-row">
      <div><b>{stats.sources ?? data.sources.length}</b><span>Acts, orders and official sources</span></div>
      <div><b>{data.rules.length}</b><span>Deterministic rules</span></div>
      <div><b>{stats.agencies ?? '—'}</b><span>Agencies and permit issuers</span></div>
      <div><b>{prohibitionOrderStats().codes}</b><span>Tariff codes held from the Prohibition of Exports Order</span></div>
      <div><b>{(data.agreements || []).filter(a => a.status === 'in_force').length}</b><span>Trade agreements in force</span></div>
      <div><b>{Object.keys(data.coverage).length}</b><span>Destination profiles</span></div>
    </div>
    <Notice tone="info" title="Scope">{data.notes}</Notice>
    <div className="tabs-inline" role="tablist" aria-label="Legal register sections">{TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
    {tab === 'register' && <Register data={data}/>}
    {tab === 'rules' && <Rules data={data}/>}
    {tab === 'lookup' && <Lookup data={data}/>}
    {tab === 'order' && <OrderSchedules/>}
    {tab === 'agreements' && <Agreements data={data}/>}
    {tab === 'destinations' && <Destinations data={data}/>}
    {tab === 'versions' && <Panel title="Ruleset versions">
      <ul className="plain-list">{data.registered.map(v => <li key={v.version}><b>{v.version}</b> — reviewed {fmtDate(v.reviewed_on)}; first used {fmtDate(v.first_seen_at)}. {v.notes}</li>)}{data.previous.map(v => <li key={v.version} className="muted"><b>{v.version}</b> — reviewed {fmtDate(v.reviewed)}. {v.notes}</li>)}</ul>
    </Panel>}
  </>
}

function useFilter(items, textOf) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase()
    return items.filter(item => (!category || item.category === category) && (!text || textOf(item).toLowerCase().includes(text)))
  }, [items, query, category, textOf])
  const categories = useMemo(() => [...new Set(items.map(item => item.category).filter(Boolean))], [items])
  return { query, setQuery, category, setCategory, filtered, categories }
}
const sourceText = source => `${source.title} ${source.law} ${source.agency} ${source.summary || ''}`
const ruleText = rule => `${rule.id} ${rule.title} ${rule.scope} ${rule.notes} ${rule.source?.agency || ''} ${rule.source?.law || ''}`

function Toolbar({ filter, placeholder, total, noun }) {
  return <div className="register-toolbar">
    <input type="search" aria-label={`Search ${noun}`} placeholder={placeholder} value={filter.query} onChange={e => filter.setQuery(e.target.value)}/>
    <select aria-label="Filter by area" value={filter.category} onChange={e => filter.setCategory(e.target.value)}><option value="">All areas</option>{filter.categories.map(c => <option key={c} value={c}>{CATEGORY_LABELS[c] || c}</option>)}</select>
    <span className="muted" style={{ alignSelf: 'center' }}>{filter.filtered.length} of {total} {noun}</span>
  </div>
}

function Register({ data }) {
  const filter = useFilter(data.sources, sourceText)
  return <Panel title="Legal register" subtitle="Every Act, order and official procedure the ruleset draws on, with the agency responsible and the rules that depend on it.">
    <Toolbar filter={filter} placeholder="Search by Act, agency or subject" total={data.sources.length} noun="sources"/>
    <div className="table-wrap"><table className="register-table">
      <thead><tr><th>Law or source</th><th>Agency</th><th>What it requires of an exporter</th><th>Rules</th><th>Checked</th></tr></thead>
      <tbody>{filter.filtered.map(source => {
        const [tone, label] = VERIFICATION[source.verification || 'official'] || VERIFICATION.official
        return <tr key={source.id}>
          <td><a href={source.url} target="_blank" rel="noreferrer"><b>{source.title}</b> <ExternalLink size={12} aria-hidden="true"/></a><small>{source.law}</small><small>{CATEGORY_LABELS[source.category] || ''}</small></td>
          <td>{source.agency}</td>
          <td>{source.summary || source.note || '—'}{source.summary && source.note && <small>{source.note}</small>}</td>
          <td className="rule-tags">{(source.ruleIds || []).length ? source.ruleIds.map(id => <code key={id}>{id}</code>) : <span className="muted">Reference only</span>}</td>
          <td><Badge status={tone} label={label}/><small>{fmtDate(source.reviewed)}</small></td>
        </tr>
      })}</tbody>
    </table></div>
    {filter.filtered.length === 0 && <p className="muted">No source matches this search.</p>}
  </Panel>
}

function Rules({ data }) {
  const filter = useFilter(data.rules, ruleText)
  return <Panel title={`Rules (${data.rules.length})`} subtitle="Each rule decides whether it applies, does not apply or cannot be determined, and says which inputs it needs.">
    <Toolbar filter={filter} placeholder="Search by rule, agency or Act" total={data.rules.length} noun="rules"/>
    {filter.filtered.map(rule => <article key={rule.id} className="rule-card">
      <header><div><code>{rule.id}</code><h3>{rule.title}</h3><small>{CATEGORY_LABELS[rule.category] || rule.jurisdiction} · {rule.scope}</small></div><div><Badge status={rule.severity}/>{rule.evidence.kind === 'advisory' && <Badge status="info" label="Information only"/>}</div></header>
      <dl className="facts compact">
        <div><dt>{rule.evidence.kind === 'advisory' ? 'What to keep' : 'Evidence'}</dt><dd>{rule.evidence.label}</dd></div>
        <div><dt>Inputs</dt><dd>{rule.requiredInputs.join(', ')}</dd></div>
        <div><dt>Legal basis</dt><dd>{(rule.sources || [rule.source]).filter(Boolean).map(source => <span className="source-line" key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.agency}: {source.title} <ExternalLink size={12} aria-hidden="true"/></a><small>{source.law} · reviewed {fmtDate(source.reviewed)}</small></span>)}{rule.effective ? <small>Effective {rule.effective}</small> : null}</dd></div>
        <div><dt>Notes</dt><dd>{rule.notes}</dd></div>
        <div><dt>Limitations</dt><dd className="muted">{rule.limitations}</dd></div>
      </dl>
    </article>)}
    {filter.filtered.length === 0 && <p className="muted">No rule matches this search.</p>}
  </Panel>
}

function Lookup({ data }) {
  const [code, setCode] = useState('1511.10')
  const [destination, setDestination] = useState('Netherlands')
  const result = useMemo(() => screenHsCode(code, { destination }), [code, destination])
  const title = id => data.rules.find(rule => rule.id === id)?.title || id
  const orderHits = useMemo(() => (result.valid ? matchProhibitionOrder(code, { destination }) : []), [result.valid, code, destination])
  const MATCH = { listed: ['danger', 'Printed in the Order'], description: ['warning', 'Depends on the goods description'], partial: ['warning', 'Depends on the full tariff code'] }
  return <Panel title="HS code lookup" subtitle="See which licensing regimes an HS code points to before creating a shipment. Indicators are not legal determinations: the classification and the regime must be confirmed with the responsible authority.">
    <div className="lookup">
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <div className="field"><label htmlFor="lookup-hs">HS code (6–10 digits)</label><input id="lookup-hs" value={code} onChange={e => setCode(e.target.value)} maxLength={20} placeholder="e.g. 1511.10"/></div>
        <div className="field"><label htmlFor="lookup-destination">Destination (optional)</label><input id="lookup-destination" value={destination} onChange={e => setDestination(e.target.value)} list="lookup-countries" maxLength={100}/><datalist id="lookup-countries">{(data.countries || []).map(c => <option key={c} value={c}/>)}</datalist></div>
      </div>
      <div className="lookup-results" aria-live="polite">
        {!result.valid && <p className="muted">Enter an HS code with 6 to 10 digits.</p>}
        {result.valid && result.hits.length === 0 && orderHits.length === 0 && <Notice tone="info">No commodity-specific regime is indicated for HS {result.code}. The general rules (export declaration, prohibited-goods screening, end-user screening, transport document) still apply to every shipment.</Notice>}
        {result.valid && result.hits.length > 0 && <h3 className="lookup-heading">Rules this code points to</h3>}
        {result.hits.map(hit => <div key={hit.ruleId + hit.prefix} className={`lookup-hit ${hit.strength}`}>
          <b>{title(hit.ruleId)}</b>
          <small>{hit.strength === 'strong' ? 'Indicated' : 'Possible'} by {formatHs(hit.prefix)}{hit.label ? ` · ${hit.label}` : ''} · <code>{hit.ruleId}</code></small>
        </div>)}
        {orderHits.length > 0 && <h3 className="lookup-heading">Items of the Customs (Prohibition of Exports) Order 2023 that print this code</h3>}
        {orderHits.map((hit, index) => <div key={`${hit.item.schedule}-${hit.item.item}-${hit.item.sub || ''}-${index}`} className={`lookup-hit ${hit.match === 'listed' ? 'listed' : 'weak'}`}>
          <b>{describeOrderHit(hit)}</b>
          <small><Badge status={MATCH[hit.match][0]} label={MATCH[hit.match][1]}/> {SCHEDULE_LABELS[hit.item.schedule]}{hit.item.manner ? ` · ${hit.item.manner}` : ''}</small>
        </div>)}
      </div>
    </div>
  </Panel>
}

function OrderSchedules() {
  const [query, setQuery] = useState('')
  const [schedule, setSchedule] = useState('')
  const rows = useMemo(() => {
    const text = query.trim().toLowerCase()
    const code = text.replace(/[^0-9]/g, '')
    return PROHIBITION_ITEMS.filter(item => (!schedule || String(item.schedule) === schedule) && (!text
      || `${item.goods} ${item.authority || ''} ${item.instrument || ''} ${item.manner || ''}`.toLowerCase().includes(text)
      || (code.length >= 2 && (item.hs || []).some(printed => printed.startsWith(code) || code.startsWith(printed)))))
  }, [query, schedule])
  const order = PROHIBITION_ORDER
  return <Panel title={order.citation} subtitle={`Made under the ${order.madeUnder}; in operation ${fmtDate(order.inForce)}. This table is a transcription of the gazette text, kept so tariff codes can be screened. It is an aid, not the law: read the gazette before relying on an entry.`}>
    {(order.amendments?.notApplied || []).length > 0 && <Notice tone="warning" title="Amendments not yet reflected in this table">{order.amendments.notApplied.map(a => `${a.citation} (${a.effect})`).join('; ')}.</Notice>}
    <div className="register-toolbar">
      <input type="search" aria-label="Search the Order" placeholder="Search by goods, authority or tariff code" value={query} onChange={e => setQuery(e.target.value)}/>
      <select aria-label="Filter by schedule" value={schedule} onChange={e => setSchedule(e.target.value)}><option value="">All schedules</option>{Object.entries(SCHEDULE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
      <span className="muted" style={{ alignSelf: 'center' }}>{rows.length} of {PROHIBITION_ITEMS.length} entries</span>
    </div>
    <div className="table-wrap"><table className="register-table">
      <thead><tr><th>Item</th><th>Goods</th><th>Tariff codes printed</th><th>Document needed</th><th>Issued by</th></tr></thead>
      <tbody>{rows.slice(0, 150).map((item, index) => <tr key={`${item.schedule}-${item.item}-${item.sub || ''}-${index}`}>
        <td><b>{item.item}{item.sub ? ` ${item.sub}` : ''}</b><small>{(SCHEDULE_LABELS[item.schedule] || '').split(':')[0]}</small></td>
        <td>{item.goods}{item.uncertain && <small>Transcription note: {item.uncertain}</small>}{item.amendedBy && <small>Added by {item.amendedBy}</small>}</td>
        <td>{item.allGoods ? 'All goods' : (item.hs || []).length ? (item.hs || []).map(formatTariffCode).join(', ') : <span className="muted">None printed</span>}{(item.exclude || []).length > 0 && <small>Excluding {item.exclude.map(formatTariffCode).join(', ')}</small>}{item.destination && item.destination !== 'All countries' && <small>Destination: {item.destination}</small>}</td>
        <td>{item.instrument === 'absolutely prohibited' ? <Badge status="danger" label="Export prohibited"/> : item.instrument}{item.manner && <small>{item.manner}</small>}</td>
        <td>{item.authority || '—'}{item.territories && <small>{Object.entries(item.territories).map(([place, body]) => `${place[0].toUpperCase()}${place.slice(1)}: ${body}`).join('; ')}</small>}</td>
      </tr>)}</tbody>
    </table></div>
    {rows.length > 150 && <p className="muted">Showing the first 150 entries. Narrow the search to see the rest.</p>}
    {rows.length === 0 && <p className="muted">No entry matches this search.</p>}
  </Panel>
}

function Agreements({ data }) {
  const [country, setCountry] = useState('')
  const list = (data.agreements || []).filter(a => !country || a.partners.some(p => p.toLowerCase().includes(country.trim().toLowerCase())))
  return <Panel title="Trade agreements" subtitle="Agreements under which a Malaysian exporter can support a preferential tariff claim, with the proof of origin each one uses.">
    <div className="register-toolbar"><input type="search" aria-label="Filter agreements by partner country" placeholder="Filter by partner country" value={country} onChange={e => setCountry(e.target.value)}/><span/><span className="muted" style={{ alignSelf: 'center' }}>{list.length} agreements</span></div>
    <div className="table-wrap"><table className="register-table">
      <thead><tr><th>Agreement</th><th>Partners</th><th>Proof of origin</th><th>Self-certification</th><th>Status</th></tr></thead>
      <tbody>{list.map(a => <tr key={a.code}>
        <td><a href={a.url} target="_blank" rel="noreferrer"><b>{a.short}</b> <ExternalLink size={12} aria-hidden="true"/></a><small>{a.name}</small></td>
        <td>{a.partners.join(', ')}</td>
        <td>{a.proof}<small>{a.issuer}</small></td>
        <td>{a.selfCertification || '—'}</td>
        <td><Badge status={a.status === 'in_force' ? 'success' : 'warning'} label={a.status === 'in_force' ? 'In force' : 'Not in force'}/><small>{a.inForce || ''}</small>{a.note && <small>{a.note}</small>}</td>
      </tr>)}</tbody>
    </table></div>
  </Panel>
}

function Destinations({ data }) {
  return <Panel title="Destination coverage" subtitle="Import-side requirements are the buyer's responsibility. These profiles tell the exporter what to hand over. Any destination not listed can still be recorded but is flagged for manual review before approval.">
    <ul className="coverage-list">{Object.entries(data.coverage).map(([country, tier]) => <li key={country}><Badge status={tier.tier}/><b>{country}</b><span>{tier.note}</span></li>)}</ul>
  </Panel>
}
