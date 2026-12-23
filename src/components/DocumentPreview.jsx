// On-screen previews of the commercial invoice and packing list. Content mirrors server/pdf.js.
import { lineTotal, goodsTotal, chargesTotal, invoiceTotal, packingTotals } from '../../shared/shipment.js'
import { ZERO_VALUE_REASONS } from '../../shared/reference.js'
import { fmtDate, fmtMoney, fmtNumber } from './ui.jsx'

function Header({ shipment, title, number, organizationName, state }) {
  return <><div className="paper-top"><div className="document-brand">{organizationName || shipment.exporter.companyName}<small>EXPORT DOCUMENT · PREPARED WITH TRADEGRID</small></div><div><h2>{title}</h2><span>{state === 'final' ? 'FINAL (INTERNAL)' : 'DRAFT · REVIEW REQUIRED'}</span></div></div>
    <div className="paper-meta"><div><small>DOCUMENT NUMBER</small><b>{number || 'Not assigned'}</b></div><div><small>SHIPMENT</small><b>{shipment.reference}</b></div><div><small>REVISION</small><b>{shipment.revision} / material {shipment.materialRevision}</b></div></div></>
}
function Party({ title, data, registration }) {
  return <div className="party"><small>{title}</small><b>{data.companyName || 'Not provided'}</b>{registration && <span>Registration: {data.registrationNumber || 'Not provided'}</span>}<p>{data.address}{data.country ? `, ${data.country}` : ''}</p><span>{data.contactPerson}<br/>{data.email}{data.phone && <><br/>{data.phone}</>}</span></div>
}
function Parties({ shipment, consignee }) {
  return <div className="party-grid"><Party title="EXPORTER" data={shipment.exporter} registration/>{consignee ? (shipment.consignee?.sameAsBuyer === false ? <Party title="CONSIGNEE" data={shipment.consignee}/> : <div className="party"><small>CONSIGNEE</small><b>Same as buyer</b><p>{shipment.buyer.companyName}</p></div>) : <Party title="BUYER" data={shipment.buyer}/>}</div>
}
function Terms({ shipment }) {
  const d = shipment.shipment
  return <div className="terms">{[['ROUTE', `${d.originCountry} → ${d.destinationCountry || '—'}`], ['TRANSPORT / TERM', `${d.mode || '—'} / ${!d.namedPlace ? d.incoterm || '—' : d.namedPlace.toUpperCase().startsWith(String(d.incoterm).toUpperCase()) ? d.namedPlace : `${d.incoterm} ${d.namedPlace}`}`], ['DEPARTURE', `${fmtDate(d.departureDate)}${d.departurePoint ? ` · ${d.departurePoint}` : ''}`], ['ARRIVAL', `${fmtDate(d.arrivalDate)}${d.arrivalPoint ? ` · ${d.arrivalPoint}` : ''}`]].map(([label, value]) => <div key={label}><small>{label}</small><b>{value}</b></div>)}</div>
}
const Footer = ({ state }) => <div className="paper-footer"><span>Prepared with TradeGrid · {state === 'final' ? 'internal final version' : 'draft for review'}</span><span>Not a customs declaration, permit or certificate · no signature or bank details added</span></div>

export function InvoicePreview({ shipment, organizationName, preferences, state = 'draft' }) {
  const currency = shipment.shipment.currency
  return <article className="paper">
    <Header shipment={shipment} title="COMMERCIAL INVOICE" number={shipment.invoiceNumber} organizationName={organizationName} state={state}/>
    <Parties shipment={shipment}/>{shipment.consignee?.sameAsBuyer === false && <Parties shipment={shipment} consignee/>}<Terms shipment={shipment}/>
    <div className="document-table-scroll" tabIndex={0}><table className="paper-table"><thead><tr><th scope="col">DESCRIPTION / ORIGIN</th><th scope="col">HS CODE</th><th scope="col">QUANTITY</th><th scope="col">UNIT PRICE ({currency})</th><th scope="col">LINE TOTAL ({currency})</th></tr></thead><tbody>{shipment.products.map((p, i) => <tr key={i}><td><b>{p.name}</b><span>{p.description}</span><span>Origin: {p.countryOfOrigin || 'Not provided'}{p.sku ? ` · SKU ${p.sku}` : ''}</span></td><td>{p.hsCode || 'Not provided'}</td><td>{fmtNumber(p.quantity)}<span>{p.unit || 'unit not provided'}</span></td><td>{fmtMoney(p.unitPrice, currency)}</td><td>{fmtMoney(lineTotal(p), currency)}</td></tr>)}</tbody></table></div>
    <div className="totals"><div><p><span>Goods subtotal</span><b>{fmtMoney(goodsTotal(shipment), currency)}</b></p>{(shipment.charges || []).map((c, i) => <p key={i}><span>{c.description}</span><b>{fmtMoney(c.amount, currency)}</b></p>)}{shipment.charges?.length > 0 && <p><span>Charges / adjustments</span><b>{fmtMoney(chargesTotal(shipment), currency)}</b></p>}<p className="grand"><span>INVOICE TOTAL</span><b>{fmtMoney(invoiceTotal(shipment), currency)}</b></p></div></div>
    {shipment.zeroValueReason && <p className="document-note">Zero-value goods: {ZERO_VALUE_REASONS[shipment.zeroValueReason] || shipment.zeroValueReason}. Value declared for customs purposes only.</p>}
    <p className="document-note">Only explicitly entered charges and adjustments are included. Taxes, duties, freight or insurance that were not entered are not calculated.</p>
    {shipment.shipment.paymentTerms && <p className="document-note"><b>Payment terms:</b> {shipment.shipment.paymentTerms}</p>}
    {preferences?.invoiceNotes && <p className="document-note">{preferences.invoiceNotes}</p>}
    {shipment.shipment.notes && <p className="document-note">{shipment.shipment.notes}</p>}
    <Footer state={state}/>
  </article>
}

export function PackingPreview({ shipment, organizationName, preferences, state = 'draft' }) {
  const totals = packingTotals(shipment)
  return <article className="paper">
    <Header shipment={shipment} title="PACKING LIST" number={`PL-${shipment.reference}`} organizationName={organizationName} state={state}/>
    <Parties shipment={shipment} consignee/><Terms shipment={shipment}/>
    <p className="document-note">Package counts and weights are totals for each product line, not per-unit amounts.</p>
    <div className="document-table-scroll" tabIndex={0}><table className="paper-table"><thead><tr><th scope="col">DESCRIPTION / ORIGIN</th><th scope="col">PACKAGES</th><th scope="col">QUANTITY</th><th scope="col">NET (kg)</th><th scope="col">GROSS (kg)</th></tr></thead><tbody>{shipment.products.map((p, i) => <tr key={i}><td><b>{p.name}</b><span>{p.description}</span><span>HS: {p.hsCode || 'Not provided'} · Origin: {p.countryOfOrigin || 'Not provided'}</span></td><td>{fmtNumber(p.packageCount)}<span>{p.packageType}</span></td><td>{fmtNumber(p.quantity)}<span>{p.unit || 'unit not provided'}</span></td><td>{fmtNumber(p.netWeight)}</td><td>{fmtNumber(p.grossWeight)}</td></tr>)}</tbody></table></div>
    <div className="packing-totals">{[['TOTAL PACKAGES', fmtNumber(totals.packages)], ['TOTAL NET WEIGHT', `${fmtNumber(totals.net)} kg`], ['TOTAL GROSS WEIGHT', `${fmtNumber(totals.gross)} kg`]].map(([label, value]) => <div key={label}><small>{label}</small><b>{value}</b></div>)}</div>
    {preferences?.packingNotes && <p className="document-note">{preferences.packingNotes}</p>}
    <Footer state={state}/>
  </article>
}
