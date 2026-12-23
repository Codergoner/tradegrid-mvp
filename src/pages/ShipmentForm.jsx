import { useMemo, useState, useCallback } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Field, HelpTip, Button, Notice, fmtMoney, fmtNumber } from '../components/ui.jsx'
import { useReference } from '../App.jsx'
import { shipmentIssues, lineTotal, shipmentTotals, emptyProduct } from '../../shared/shipment.js'
import { fieldGuide } from '../../shared/assistant.js'
import { CONTROLS, CONTROL_GROUPS, hsControlHints, lineControlState, formatHs, indicator, HS_INDICATORS } from '../../shared/controls.js'
import { AGREEMENTS, agreementsFor, isPreferentialClaim } from '../../shared/fta.js'
import { EXPORT_PROCEDURES } from '../../shared/reference.js'

const clone = value => JSON.parse(JSON.stringify(value))
const setPath = (object, path, value) => {
  const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.')
  const copy = clone(object); let cursor = copy
  for (const key of keys.slice(0, -1)) { if (cursor[key] === undefined) cursor[key] = Number.isInteger(Number(keys[keys.indexOf(key) + 1])) ? [] : {}; cursor = cursor[key] }
  cursor[keys[keys.length - 1]] = value
  return copy
}

/** Draft state with structural validation, dirty tracking and server-error merging. */
export function useShipmentDraft(initial) {
  const [draft, setDraft] = useState(() => clone(initial))
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial))
  const [serverErrors, setServerErrors] = useState({})
  const [showCompleteness, setShowCompleteness] = useState(false)
  const issues = useMemo(() => shipmentIssues(draft, { level: 'complete' }), [draft])
  const errors = useMemo(() => {
    const map = { ...serverErrors }
    for (const issue of issues) if (issue.kind === 'structural' || showCompleteness) map[issue.path] ??= issue.label
    return map
  }, [issues, serverErrors, showCompleteness])
  const update = useCallback((path, value) => { setDraft(current => setPath(current, path, value)); setServerErrors(current => { if (!current[path]) return current; const next = { ...current }; delete next[path]; return next }) }, [])
  const reset = useCallback(next => { setDraft(clone(next)); setBaseline(JSON.stringify(next)); setServerErrors({}); setShowCompleteness(false) }, [])
  const applyServerError = useCallback(error => { setServerErrors(Object.fromEntries((error?.fields || []).map(f => [f.path, f.message]))); if (error?.fields?.some(f => f.kind === 'completeness')) setShowCompleteness(true) }, [])
  return { draft, setDraft, update, errors, issues, structuralCount: issues.filter(i => i.kind === 'structural').length, completenessCount: issues.filter(i => i.kind === 'completeness').length, dirty: JSON.stringify(draft) !== baseline, reset, applyServerError, showCompleteness, setShowCompleteness }
}

const Input = ({ path, draft, update, errors, label, type = 'text', help, required, wide, options, placeholder, maxLength = 1000, guide, list, ...rest }) => {
  const value = path.replace(/\[(\d+)\]/g, '.$1').split('.').reduce((cursor, key) => cursor?.[key], draft)
  const guideKey = guide || path.replace(/\[\d+\]/, '[]')
  const tip = fieldGuide[guideKey]
  return <Field label={<>{label}{tip && <HelpTip text={tip}/>}</>} required={required} help={help} error={errors[path]} wide={wide}>{props => options
    ? <select {...props} value={value ?? ''} onChange={e => update(path, e.target.value)} {...rest}>{options.map(option => Array.isArray(option) ? <option key={option[0]} value={option[0]}>{option[1]}</option> : <option key={option} value={option}>{option}</option>)}</select>
    : type === 'textarea' ? <textarea {...props} rows={3} value={value ?? ''} onChange={e => update(path, e.target.value)} maxLength={maxLength} placeholder={placeholder} {...rest}/>
      : <input {...props} type={type} value={value ?? ''} onChange={e => update(path, e.target.value)} maxLength={maxLength} placeholder={placeholder} list={list} {...rest}/>}</Field>
}

const SCREENING = [['unknown', 'Not yet checked'], ['no', 'No'], ['yes', 'Yes']]

export function PartyFields({ group, draft, update, errors, registration, countries }) {
  return <div className="form-grid">
    <Input path={`${group}.companyName`} draft={draft} update={update} errors={errors} label="Company name" required maxLength={1000}/>
    {registration && <Input path={`${group}.registrationNumber`} draft={draft} update={update} errors={errors} label="Business registration number" required maxLength={200} placeholder="SSM registration number"/>}
    <Input path={`${group}.address`} draft={draft} update={update} errors={errors} label="Address" type="textarea" required wide placeholder="Street, city, postcode"/>
    <Input path={`${group}.country`} draft={draft} update={update} errors={errors} label="Country" required list="country-list" maxLength={100} readOnly={group === 'exporter'}/>
    <Input path={`${group}.contactPerson`} draft={draft} update={update} errors={errors} label="Contact person" required maxLength={200}/>
    <Input path={`${group}.email`} draft={draft} update={update} errors={errors} label="Email" type="email" required={group !== 'consignee'} maxLength={200}/>
    <Input path={`${group}.phone`} draft={draft} update={update} errors={errors} label="Telephone" type="tel" maxLength={200}/>
    <datalist id="country-list">{countries.map(c => <option key={c} value={c}/>)}</datalist>
  </div>
}

export function PartiesRouteForm({ form, section = 'all' }) {
  const { draft, update, errors } = form
  const reference = useReference()
  const countries = reference?.countries || []
  const incotermOptions = Object.entries(reference?.incoterms || {}).map(([code, item]) => [code, `${code} — ${item.label}${item.modes.length === 1 ? ' (sea only)' : ''}`])
  const coverage = reference?.destinationCoverage?.[draft.shipment.destinationCountry]
  const destination = draft.shipment.destinationCountry
  const available = agreementsFor(destination)
  const claim = draft.shipment.originClaim || (draft.shipment.preferentialTariff ? 'ATIGA' : '')
  const selected = AGREEMENTS.find(agreement => agreement.code === claim)
  const claimOptions = [['', 'No certificate of origin needed'], ['NON_PREFERENTIAL', 'Non-preferential certificate of origin (chamber-issued)'],
    ...available.map(agreement => [agreement.code, `${agreement.short} — ${agreement.proof}`]),
    ...(selected && !available.includes(selected) ? [[selected.code, `${selected.short} — does not cover ${destination || 'this destination'}`]] : [])]
  const setClaim = value => { update('shipment.originClaim', value); update('shipment.preferentialTariff', isPreferentialClaim(value)) }
  return <>
    {(section === 'all' || section === 'parties') && <>
      <h3 className="form-section-title">Exporter</h3>
      <PartyFields group="exporter" draft={draft} update={update} errors={errors} registration countries={countries}/>
      <h3 className="form-section-title">Buyer</h3>
      <PartyFields group="buyer" draft={draft} update={update} errors={errors} countries={countries}/>
      <label className="checkbox-row"><input type="checkbox" checked={draft.consignee?.sameAsBuyer !== false} onChange={e => update('consignee.sameAsBuyer', e.target.checked)}/><span><b>Consignee is the same as the buyer</b><small>Untick if goods are delivered to a different party.</small></span></label>
      {draft.consignee?.sameAsBuyer === false && <><h3 className="form-section-title">Consignee</h3><PartyFields group="consignee" draft={draft} update={update} errors={errors} countries={countries}/></>}
    </>}
    {(section === 'all' || section === 'route') && <>
      <h3 className="form-section-title">Route and terms</h3>
      <div className="form-grid">
        <Input path="shipment.originCountry" draft={draft} update={update} errors={errors} label="Exporting country" options={['Malaysia']} required/>
        <Input path="shipment.destinationCountry" draft={draft} update={update} errors={errors} label="Destination country" required list="country-list" maxLength={100}/>
        {draft.shipment.destinationCountry && <div className="field wide"><Notice tone={coverage ? (coverage.tier === 'reviewed' ? 'success' : 'info') : 'warning'} title={coverage ? `${draft.shipment.destinationCountry}: ${coverage.tier === 'reviewed' ? 'reviewed coverage' : 'importer handoff profile'}` : `${draft.shipment.destinationCountry}: outside verified coverage`}>{coverage ? coverage.note : 'You can record and prepare this shipment, but destination import requirements are not covered by the ruleset. A reviewer must confirm them manually before approval.'}</Notice></div>}
        <Input path="shipment.mode" draft={draft} update={update} errors={errors} label="Transport mode" options={reference?.modes || []} required/>
        <Input path="shipment.incoterm" draft={draft} update={update} errors={errors} label="Trade term (Incoterms® 2020)" options={incotermOptions} required/>
        <Input path="shipment.namedPlace" draft={draft} update={update} errors={errors} label="Named place" required maxLength={200} placeholder="e.g. FOB Port Klang"/>
        <Input path="shipment.currency" draft={draft} update={update} errors={errors} label="Invoice currency" options={reference?.currencies || []} required/>
        <Input path="shipment.departureDate" draft={draft} update={update} errors={errors} label="Planned departure" type="date" required/>
        <Input path="shipment.arrivalDate" draft={draft} update={update} errors={errors} label="Planned arrival" type="date" required min={draft.shipment.departureDate || undefined}/>
        <Input path="shipment.departurePoint" draft={draft} update={update} errors={errors} label="Departure port / airport / border point" maxLength={200} placeholder="e.g. Port Klang, KLIA, Sultan Iskandar CIQ"/>
        <Input path="shipment.arrivalPoint" draft={draft} update={update} errors={errors} label="Arrival port / airport / border point" maxLength={200}/>
        <Input path="shipment.productCategory" draft={draft} update={update} errors={errors} label="Product category" options={reference?.productCategories || []} required/>
        <Input path="shipment.paymentTerms" draft={draft} update={update} errors={errors} label="Payment terms" maxLength={200} placeholder="e.g. Bank transfer within 30 days of invoice"/>
        <Input path="shipment.exportProcedure" draft={draft} update={update} errors={errors} label="Export procedure" options={Object.entries(EXPORT_PROCEDURES).map(([code, item]) => [code, item.label])} help="Decides which customs declaration the checklist asks for."/>
        <Field label={<>Certificate of origin<HelpTip text={fieldGuide['shipment.originClaim']}/></>} error={errors['shipment.originClaim']} help={selected ? `${selected.name}. ${selected.note || ''}` : available.length ? `${available.length} trade agreement${available.length === 1 ? '' : 's'} cover ${destination}. Choosing one adds the preferential-origin requirement; it does not confirm eligibility.` : destination ? `No Malaysian trade agreement in this ruleset covers ${destination}.` : 'Select the destination first.'} wide>{props => <select {...props} value={claim} onChange={e => setClaim(e.target.value)}>{claimOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</Field>
        <Input path="shipment.notes" draft={draft} update={update} errors={errors} label="Notes for documents" type="textarea" wide maxLength={1000}/>
      </div>
      <h3 className="form-section-title">Screening questions <small>(used by the rules engine; "not yet checked" keeps a requirement as unknown)</small></h3>
      <div className="form-grid">
        <Input path="shipment.screening.restrictedGoodsChecked" draft={draft} update={update} errors={errors} label="Checked against the Prohibition of Exports Order?" options={SCREENING}/>
        <Input path="shipment.screening.strategicGoods" draft={draft} update={update} errors={errors} label="Any strategic item, technology or controlled end-use?" options={SCREENING}/>
        <Input path="shipment.screening.endUserKnown" draft={draft} update={update} errors={errors} label="End-user identified and not on a restricted list?" options={[['unknown', 'Not yet checked'], ['yes', 'Yes'], ['no', 'No']]} guide="shipment.screening.strategicGoods"/>
        <Input path="shipment.screening.plantOrAnimalMaterial" draft={draft} update={update} errors={errors} label="Any plant, animal or regulated agricultural material?" options={SCREENING}/>
        <Input path="shipment.screening.dangerousGoods" draft={draft} update={update} errors={errors} label="Any dangerous goods for transport (including lithium batteries)?" options={SCREENING}/>
        <Input path="shipment.screening.woodPackaging" draft={draft} update={update} errors={errors} label="Any solid-wood pallets, crates or dunnage?" options={SCREENING}/>
        <Input path="shipment.screening.halalClaim" draft={draft} update={update} errors={errors} label="Are the goods described or marked as halal?" options={SCREENING}/>
        <Input path="shipment.screening.healthCertificateRequested" draft={draft} update={update} errors={errors} label="Does the buyer or destination ask for a health or free-sale certificate?" options={SCREENING}/>
      </div>
    </>}
  </>
}

export function ProductsForm({ form }) {
  const { draft, update, errors, setDraft } = form
  const reference = useReference()
  const totals = shipmentTotals(draft)
  const currency = draft.shipment.currency || 'USD'
  const hasZero = draft.products.some(p => Number(p.unitPrice) === 0 && String(p.unitPrice).trim() !== '')
  const addLine = () => setDraft(current => ({ ...current, products: [...current.products, emptyProduct()] }))
  const removeLine = index => setDraft(current => ({ ...current, products: current.products.filter((_, i) => i !== index) }))
  const addCharge = () => setDraft(current => ({ ...current, charges: [...(current.charges || []), { description: '', amount: '' }] }))
  const removeCharge = index => setDraft(current => ({ ...current, charges: current.charges.filter((_, i) => i !== index) }))
  return <>
    <Notice tone="info" title="Convention: weights and package counts are totals per line">Enter the total net and gross weight and the number of packages for the whole line, not per unit. If two lines share a package, count it on one line only.</Notice>
    {errors.products && <Notice tone="danger">{errors.products}</Notice>}
    {draft.products.map((product, index) => <section className="product-line" key={index} aria-labelledby={`product-${index}-title`}>
      <header><div><span className="eyebrow">Line {String(index + 1).padStart(2, '0')}</span><h3 id={`product-${index}-title`}>{product.name || `Product ${index + 1}`}</h3></div><span className="line-total">Line total <b>{fmtMoney(lineTotal(product), currency)}</b></span><Button variant="ghost" size="small" icon={Trash2} disabled={draft.products.length <= 1} onClick={() => removeLine(index)} aria-label={`Remove line ${index + 1}`}>Remove</Button></header>
      <div className="form-grid">
        <Input path={`products[${index}].name`} draft={draft} update={update} errors={errors} label="Product name" required maxLength={200}/>
        <Input path={`products[${index}].sku`} draft={draft} update={update} errors={errors} label="SKU / article number" maxLength={100}/>
        <Input path={`products[${index}].description`} draft={draft} update={update} errors={errors} label="Description" type="textarea" required wide placeholder="Describe the goods as they should appear on the invoice"/>
        <Input path={`products[${index}].hsCode`} draft={draft} update={update} errors={errors} label="HS code" required maxLength={20} placeholder="e.g. 2101.12" help="6–10 digits. Syntax check only; classification must be confirmed."/>
        <Field label="HS classification confirmed" help="Tick once Customs, a licensed agent or a ruling has confirmed the code."><label className="checkbox-inline"><input type="checkbox" checked={product.screening?.hsConfirmed === true} onChange={e => update(`products[${index}].screening.hsConfirmed`, e.target.checked)}/> Confirmed by the exporter</label></Field>
        <Input path={`products[${index}].countryOfOrigin`} draft={draft} update={update} errors={errors} label="Country of origin" required list="country-list" maxLength={100}/>
        <Input path={`products[${index}].unit`} draft={draft} update={update} errors={errors} label="Unit of measure" required list="unit-list" maxLength={50}/>
        <Input path={`products[${index}].quantity`} draft={draft} update={update} errors={errors} label="Quantity" type="number" required inputMode="decimal" min="0.001" step="0.001" help="Up to 3 decimals."/>
        <Input path={`products[${index}].unitPrice`} draft={draft} update={update} errors={errors} label={`Unit price (${currency})`} type="number" required inputMode="decimal" min="0" step="0.01" help="Up to 2 decimals. Zero needs a reason below."/>
        <Input path={`products[${index}].packageCount`} draft={draft} update={update} errors={errors} label="Packages (this line)" type="number" required inputMode="numeric" min="1" step="1"/>
        <Input path={`products[${index}].packageType`} draft={draft} update={update} errors={errors} label="Package type" options={reference?.packageTypes || []}/>
        <Input path={`products[${index}].netWeight`} draft={draft} update={update} errors={errors} label="Net weight, total for line (kg)" type="number" required inputMode="decimal" min="0.001" step="0.001"/>
        <Input path={`products[${index}].grossWeight`} draft={draft} update={update} errors={errors} label="Gross weight, total for line (kg)" type="number" required inputMode="decimal" min="0.001" step="0.001"/>
        <Input path={`products[${index}].screening.strategicItem`} draft={draft} update={update} errors={errors} label="Strategic item (STA 2010)?" options={SCREENING} guide="shipment.screening.strategicGoods"/>
        <Input path={`products[${index}].screening.plantOrAnimalMaterial`} draft={draft} update={update} errors={errors} label="Plant or animal material?" options={SCREENING} guide="shipment.screening.plantOrAnimalMaterial"/>
      </div>
      <GoodsControls product={product} index={index} update={update} error={errors[`products[${index}].screening.controls`]}/>
    </section>)}
    <datalist id="unit-list">{(reference?.units || []).map(u => <option key={u} value={u}/>)}</datalist>
    <div className="form-row"><Button variant="ghost" icon={Plus} onClick={addLine} disabled={draft.products.length >= (reference?.limits?.products || 50)}>Add product line</Button><span className="muted">{draft.products.length} of {reference?.limits?.products || 50} lines</span></div>
    {hasZero && <Input path="zeroValueReason" draft={draft} update={update} errors={errors} label="Reason for zero-value goods" required options={[['', 'Select a reason'], ...Object.entries(reference?.zeroValueReasons || {})]}/>}
    <h3 className="form-section-title">Charges and adjustments <small>(only explicitly entered amounts appear on the invoice)</small></h3>
    {(draft.charges || []).map((charge, index) => <div className="charge-row" key={index}>
      <Input path={`charges[${index}].description`} draft={draft} update={update} errors={errors} label="Description" required maxLength={200} placeholder="e.g. Freight to Port Klang (as agreed)"/>
      <Input path={`charges[${index}].amount`} draft={draft} update={update} errors={errors} label={`Amount (${currency})`} type="number" required inputMode="decimal" step="0.01" help="Negative amounts are allowed for discounts."/>
      <Button variant="ghost" size="small" icon={Trash2} onClick={() => removeCharge(index)} aria-label={`Remove charge ${index + 1}`}>Remove</Button>
    </div>)}
    <div className="form-row"><Button variant="ghost" icon={Plus} onClick={addCharge} disabled={(draft.charges || []).length >= 20}>Add charge or adjustment</Button></div>
    <div className="totals-strip">
      <div><span>Goods total</span><b>{fmtMoney(totals.goods, currency)}</b></div>
      <div><span>Charges</span><b>{fmtMoney(totals.charges, currency)}</b></div>
      <div><span>Invoice total</span><b>{fmtMoney(totals.invoice, currency)}</b></div>
      <div><span>Packages</span><b>{fmtNumber(totals.packages)}</b></div>
      <div><span>Net / gross (kg)</span><b>{fmtNumber(totals.net)} / {fmtNumber(totals.gross)}</b></div>
    </div>
  </>
}

const CONTROL_STATE_TEXT = {
  indicated: 'HS code points to this regime',
  suggested: 'HS code sometimes falls under this regime',
  yes: 'You said this applies',
  no: 'You said this does not apply'
}

/** Per-line goods-control answers. HS-indicated regimes are listed first; any other regime can be added by hand. */
function GoodsControls({ product, index, update, error }) {
  const [adding, setAdding] = useState('')
  const answers = product.screening?.controls || {}
  const hinted = hsControlHints(product.hsCode).map(hint => hint.controlId)
  const shown = CONTROLS.filter(control => hinted.includes(control.id) || answers[control.id])
  const others = CONTROLS.filter(control => !shown.includes(control))
  const setAnswer = (id, value) => { const next = { ...answers }; if (value) next[id] = value; else delete next[id]; update(`products[${index}].screening.controls`, next) }
  const flags = [['plantOrAnimal', 'plant or animal quarantine'], ['dangerousGoods', 'dangerous goods'], ['strategic', 'strategic items'], ['exportDuty', 'export duty']]
    .map(([key, label]) => (indicator(product.hsCode, HS_INDICATORS[key]) ? label : null)).filter(Boolean)
  return <div className="goods-controls">
    <h4>Licensing regimes for this line <HelpTip text={fieldGuide['products[].screening.controls']}/></h4>
    {error && <Notice tone="danger">{error}</Notice>}
    {shown.length === 0 && <p className="muted">{product.hsCode ? 'The HS code does not point to a commodity-specific licensing regime. Add one below if you know it applies.' : 'Enter the HS code to see which licensing regimes it points to.'}</p>}
    {shown.map(control => {
      const state = lineControlState(product, control.id)
      return <div className={`control-row ${state.state}`} key={control.id}>
        <div><b>{control.label}</b><small>{CONTROL_STATE_TEXT[state.state] || ''}{state.prefix ? ` (${formatHs(state.prefix)})` : ''}{state.contradicts ? '. This conflicts with the HS code, so a reviewer must resolve it.' : ''}</small><small className="muted">{control.question}</small></div>
        <select aria-label={`${control.label}: does it apply to line ${index + 1}?`} value={answers[control.id] || ''} onChange={e => setAnswer(control.id, e.target.value)}>
          <option value="">Not yet checked</option><option value="yes">Yes, applies</option><option value="no">No, does not apply</option>
        </select>
      </div>
    })}
    <div className="control-add">
      <select aria-label={`Add a licensing regime to line ${index + 1}`} value={adding} onChange={e => setAdding(e.target.value)}>
        <option value="">Add another regime…</option>
        {Object.entries(CONTROL_GROUPS).map(([group, label]) => <optgroup key={group} label={label}>{others.filter(control => control.group === group).map(control => <option key={control.id} value={control.id}>{control.label}</option>)}</optgroup>)}
      </select>
      <Button variant="ghost" size="small" icon={Plus} disabled={!adding} onClick={() => { setAnswer(adding, 'yes'); setAdding('') }}>Add</Button>
    </div>
    {flags.length > 0 && <p className="muted control-flags">This HS code also points to: {flags.join(', ')}. Answer the matching screening questions under Route and terms.</p>}
  </div>
}
