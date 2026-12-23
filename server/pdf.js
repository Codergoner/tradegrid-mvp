// PDF generation with PDFKit and an embedded Unicode font (Noto Sans).
// Documents are prepared from stored shipment data only. Nothing here invents tax, bank or signature content.
import PDFDocument from 'pdfkit/js/pdfkit.standalone.js'
import { structuralIssues, completenessIssues, lineTotal, goodsTotal, chargesTotal, invoiceTotal, packingTotals } from '../shared/shipment.js'
import { EVIDENCE_STATUS_LABELS, DOCUMENT_TYPE_LABELS, ZERO_VALUE_REASONS, EXPORT_PROCEDURES, ORIGIN_CLAIM_LABELS } from '../shared/reference.js'

export const TYPES = ['commercial-invoice', 'packing-list', 'shipment-summary', 'export-pack']
const TITLES = { 'commercial-invoice': 'COMMERCIAL INVOICE', 'packing-list': 'PACKING LIST', 'shipment-summary': 'SHIPMENT SUMMARY' }
const INK = '#152238', MUTED = '#5c6980', ACCENT = '#0f766e', NAVY = '#1b2a4a', BORDER = '#dce2ea', FILL = '#f3f6fa'
const MARGIN = 44, FONT_SIZE = 9, LEADING = 14
const PAGE_WIDTH = 595.28, PAGE_HEIGHT = 841.89

export class DocumentError extends Error {
  constructor(message, fields = []) { super(message); this.name = 'DocumentError'; this.status = 422; this.fields = fields }
}

const clean = value => String(value ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
const number = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 3 })
const termWithPlace = s => (!s.namedPlace ? s.incoterm : s.namedPlace.toUpperCase().startsWith(String(s.incoterm).toUpperCase()) ? s.namedPlace : `${s.incoterm} ${s.namedPlace}`)
const money = (value, currency) => `${currency} ${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function documentFilename(shipment, type, meta = {}) {
  const id = String(shipment.reference || shipment.id || 'shipment').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80)
  const version = meta.version ? `-v${meta.version}` : ''
  const state = meta.state === 'final' ? '-FINAL' : meta.state === 'draft' ? '-DRAFT' : ''
  return `TradeGrid-${id}-${TYPES.includes(type) ? type : 'document'}${version}${state}.pdf`
}

/** Collects every string that will be printed so unsupported glyphs are rejected before rendering. */
function printableStrings(shipment, meta) {
  const out = [shipment.reference, shipment.invoiceNumber, meta.organizationName]
  for (const party of [shipment.exporter, shipment.buyer, shipment.consignee]) for (const key of ['companyName', 'registrationNumber', 'address', 'country', 'contactPerson', 'email', 'phone']) if (party?.[key]) out.push(party[key])
  for (const key of ['originCountry', 'destinationCountry', 'mode', 'incoterm', 'namedPlace', 'currency', 'departureDate', 'arrivalDate', 'departurePoint', 'arrivalPoint', 'paymentTerms', 'notes', 'productCategory']) if (shipment.shipment?.[key]) out.push(shipment.shipment[key])
  for (const p of shipment.products || []) for (const key of ['name', 'description', 'sku', 'hsCode', 'countryOfOrigin', 'unit', 'packageType']) if (p[key]) out.push(p[key])
  for (const c of shipment.charges || []) out.push(c.description)
  for (const key of ['invoiceNotes', 'packingNotes']) if (meta.preferences?.[key]) out.push(meta.preferences[key])
  for (const r of meta.requirements || []) out.push(r.title, r.reason, r.evidence?.referenceNumber, r.evidence?.reviewerComment, r.evidence?.notApplicableReason)
  return out.filter(Boolean)
}

/**
 * @param shipment  canonical shipment record (shared/shipment.js shape)
 * @param type      one of TYPES
 * @param fontBytes Noto Sans TTF bytes
 * @param meta      { state:'draft'|'final', version, generatedAt, sourceRevision, materialRevision, rulesetVersion, organizationName, preferences, requirements, readiness, generatedBy }
 */
export async function generateDocument(shipment, type, fontBytes, meta = {}) {
  if (!TYPES.includes(type)) throw new DocumentError('Choose commercial-invoice, packing-list, shipment-summary or export-pack.')
  const structural = structuralIssues(shipment)
  if (structural.length) throw new DocumentError('Correct the shipment details before generating documents.', structural.map(i => i.path))
  if (meta.state === 'final') {
    const missing = completenessIssues(shipment)
    if (missing.length) throw new DocumentError('Documents cannot be finalised while required information is missing.', missing.map(i => i.path))
  }
  if (!(fontBytes instanceof Uint8Array) && !(fontBytes instanceof ArrayBuffer)) throw new Error('The document font is unavailable.')
  const state = meta.state === 'final' ? 'FINAL' : 'DRAFT'
  const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true, autoFirstPage: false, info: { Title: type === 'export-pack' ? 'TradeGrid export document pack' : TITLES[type], Author: meta.organizationName || 'TradeGrid', Subject: `${state} ${type} prepared with TradeGrid - internal preparation, not government certification` } })
  doc.registerFont('TradeGridSans', fontBytes).font('TradeGridSans')
  const font = doc._font.font
  for (const value of printableStrings(shipment, meta)) for (const char of clean(value)) {
    const code = char.codePointAt(0)
    if (char === '\n') continue
    if (code < 32 || !font.hasGlyphForCodePoint(code)) throw new DocumentError(`PDF font does not support character U+${code.toString(16).toUpperCase().padStart(4, '0')} in "${clean(value).slice(0, 40)}". Use a Latin-script transliteration for the PDF; keep the original text in the shipment record.`)
  }

  const chunks = []
  const completed = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(new Uint8Array(chunk)))
    doc.on('error', reject)
    doc.on('end', () => { const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0)); let offset = 0; for (const c of chunks) { bytes.set(c, offset); offset += c.length } resolve(bytes) })
  })

  let y = 0, section = 'commercial-invoice', continued = false
  const width = PAGE_WIDTH - MARGIN * 2, bottom = PAGE_HEIGHT - 70
  const currency = shipment.shipment.currency
  const generatedAt = meta.generatedAt || new Date().toISOString()
  const text = (value, x, top, options = {}) => doc.fontSize(options.size || FONT_SIZE).fillColor(options.color || INK).text(clean(value), x, top, { width: options.width || width, lineBreak: false, ...options })
  const rule = top => doc.moveTo(MARGIN, top).lineTo(MARGIN + width, top).strokeColor(BORDER).lineWidth(0.7).stroke()
  function page() {
    doc.addPage(); y = 128
    text(meta.organizationName || shipment.exporter.companyName || 'TradeGrid', MARGIN, 35, { size: 15, color: NAVY, width: 300 })
    text(TITLES[section], MARGIN + 300, 37, { size: 14, align: 'right', width: width - 300 })
    text(`${state} · Version ${meta.version || '—'} · Generated ${generatedAt.slice(0, 16).replace('T', ' ')} UTC`, MARGIN, 58, { size: 7.5, color: MUTED, width })
    text(`Shipment ${shipment.reference || '—'} · Revision ${meta.sourceRevision ?? '—'} (material revision ${meta.materialRevision ?? '—'})${meta.rulesetVersion ? ` · Ruleset ${meta.rulesetVersion}` : ''}${continued ? ' · continued' : ''}`, MARGIN, 72, { size: 7.5, color: MUTED, width })
    text(state === 'FINAL' ? 'Internal final version. Not a customs declaration, permit or certificate.' : 'Draft for review. Not a customs declaration, permit or certificate.', MARGIN, 88, { size: 7.5, color: ACCENT, width })
    rule(110); continued = true
  }
  const ensure = height => { if (y + height > bottom) page() }
  function wrap(value, availableWidth, size = FONT_SIZE) {
    doc.fontSize(size)
    const result = []
    for (const paragraphText of clean(value).split('\n')) {
      if (!paragraphText) { result.push(''); continue }
      let current = ''
      for (const word of paragraphText.split(/\s+/)) {
        const candidate = current ? `${current} ${word}` : word
        if (doc.widthOfString(candidate) <= availableWidth) { current = candidate; continue }
        if (current) { result.push(current); current = '' }
        for (const char of word) { if (current && doc.widthOfString(current + char) > availableWidth) { result.push(current); current = '' } current += char }
      }
      if (current) result.push(current)
    }
    return result
  }
  function paragraph(value, options = {}) {
    const size = options.size || FONT_SIZE, leading = options.leading || LEADING
    for (const line of wrap(value, options.width || width, size)) { ensure(leading); text(line, MARGIN + (options.indent || 0), y, { ...options, size }); y += leading }
    y += options.after ?? 5
  }
  function heading(value) { ensure(43); y += 7; text(value.toUpperCase(), MARGIN, y, { size: 9, color: ACCENT }); y += 21 }
  const labelled = (label, value) => paragraph(`${label}: ${value || 'Not provided'}`, { size: 8.5, leading: 13, after: 2 })
  function party(label, value, { registration = false } = {}) {
    heading(label)
    paragraph(value.companyName || 'Not provided', { size: 11, leading: 16, after: 3 })
    paragraph([value.address, value.country].filter(Boolean).join('\n') || 'Address not provided', { color: MUTED, size: 8.5, leading: 13, after: 3 })
    if (registration) labelled('Registration number', value.registrationNumber)
    labelled('Contact', value.contactPerson); labelled('Email', value.email)
    if (value.phone) labelled('Telephone', value.phone)
  }
  function metricRow(cells) {
    const cellWidth = width / cells.length
    const labelLines = cells.map(c => wrap(c[0], cellWidth - 20, 7)), valueLines = cells.map(c => wrap(c[1], cellWidth - 20, 9))
    const labelHeight = Math.max(...labelLines.map(l => l.length)) * 11
    const height = labelHeight + Math.max(...valueLines.map(l => l.length)) * 14 + 20
    ensure(height + 5)
    doc.rect(MARGIN, y, width, height).fill(FILL)
    cells.forEach((_c, i) => { const x = MARGIN + i * cellWidth + 10; labelLines[i].forEach((l, j) => text(l, x, y + 8 + j * 11, { size: 7, color: MUTED, width: cellWidth - 20 })); valueLines[i].forEach((l, j) => text(l, x, y + 8 + labelHeight + j * 14, { size: 9, width: cellWidth - 20 })) })
    y += height + 9
  }
  function product(p, index) {
    const estimated = 12 + wrap(`${index + 1}. ${p.name}`, width, 10).length * 15 + 3 + wrap(p.description, width, 8.5).length * 13 + 5 + 26 + 4 + 70
    ensure(Math.min(estimated, bottom - 128))
    rule(y); y += 12
    paragraph(`${index + 1}. ${p.name}${p.sku ? `  (SKU ${p.sku})` : ''}`, { size: 10, leading: 15, after: 3 })
    paragraph(p.description, { size: 8.5, color: MUTED, leading: 13, after: 5 })
    labelled('HS code', p.hsCode ? `${p.hsCode}${p.screening?.hsConfirmed ? ' (confirmed by exporter)' : ' (classification to be confirmed)'}` : 'Not provided - classification must be reviewed')
    labelled('Country of origin', p.countryOfOrigin || 'Not provided - confirm before use')
    if (section === 'commercial-invoice') metricRow([['QUANTITY / UNIT', `${number(p.quantity)} ${p.unit || 'units'}`], ['UNIT PRICE', money(p.unitPrice, currency)], ['LINE AMOUNT', money(lineTotal(p), currency)]])
    else metricRow([['QUANTITY / UNIT', `${number(p.quantity)} ${p.unit || 'units'}`], ['PACKAGES', `${number(p.packageCount)} ${p.packageType || ''}`.trim()], ['NET WEIGHT (LINE)', `${number(p.netWeight)} kg`], ['GROSS WEIGHT (LINE)', `${number(p.grossWeight)} kg`]])
  }
  function routeBlock() {
    heading('Shipment details')
    labelled('Route', `${shipment.shipment.originCountry} to ${shipment.shipment.destinationCountry}`)
    if (shipment.shipment.departurePoint || shipment.shipment.arrivalPoint) labelled('Departure / arrival point', `${shipment.shipment.departurePoint || 'Not provided'} / ${shipment.shipment.arrivalPoint || 'Not provided'}`)
    labelled('Transport mode', shipment.shipment.mode)
    labelled('Trade term (Incoterms® 2020)', termWithPlace(shipment.shipment))
    labelled('Planned departure / arrival', `${shipment.shipment.departureDate || 'Not provided'} / ${shipment.shipment.arrivalDate || 'Not provided'}`)
  }
  function consigneeBlock() {
    const c = shipment.consignee
    if (c && c.sameAsBuyer === false && c.companyName) party('Consignee', c)
    else { heading('Consignee'); paragraph('Same as buyer.', { size: 8.5, color: MUTED, leading: 13 }) }
  }
  function disclaimer() {
    heading('Review before use')
    paragraph(`This ${state.toLowerCase()} document was prepared from user-entered data in TradeGrid. It is not a submitted customs declaration, a government-issued certificate, proof of preferential origin or confirmation of export clearance. The exporter and its authorised agent must verify all information and complete the required official filings.`, { size: 8, color: MUTED, leading: 12 })
    paragraph('No signature, certification, bank details or authority approval have been added by TradeGrid.', { size: 8, color: MUTED, leading: 12 })
  }
  function invoice() {
    section = 'commercial-invoice'; continued = false; page()
    labelled('Invoice number', shipment.invoiceNumber || 'Not assigned'); labelled('Invoice date', generatedAt.slice(0, 10)); labelled('Shipment reference', shipment.reference || 'Not assigned')
    party('Exporter / seller', shipment.exporter, { registration: true }); party('Buyer', shipment.buyer); consigneeBlock(); routeBlock()
    labelled('Currency', currency); labelled('Payment terms', shipment.shipment.paymentTerms || 'Not specified')
    heading(`Goods (${shipment.products.length} line${shipment.products.length === 1 ? '' : 's'})`)
    shipment.products.forEach(product)
    heading('Totals')
    const rows = [['GOODS SUBTOTAL', money(goodsTotal(shipment), currency)]]
    for (const charge of shipment.charges || []) rows.push([charge.description.toUpperCase().slice(0, 40), money(charge.amount, currency)])
    if ((shipment.charges || []).length) rows.push(['CHARGES / ADJUSTMENTS', money(chargesTotal(shipment), currency)])
    rows.push(['INVOICE TOTAL', money(invoiceTotal(shipment), currency)])
    for (let i = 0; i < rows.length; i += 3) metricRow(rows.slice(i, i + 3))
    if (shipment.zeroValueReason) paragraph(`Zero-value goods: ${ZERO_VALUE_REASONS[shipment.zeroValueReason] || shipment.zeroValueReason}. Value declared for customs purposes only.`, { size: 8, color: MUTED, leading: 12 })
    paragraph('Only explicitly entered charges and adjustments are included. Taxes, duties, freight or insurance that were not entered are not calculated.', { size: 8, color: MUTED, leading: 12 })
    if (meta.preferences?.invoiceNotes) { heading('Notes'); paragraph(meta.preferences.invoiceNotes, { size: 8.5, leading: 13 }) }
    if (shipment.shipment.notes) paragraph(shipment.shipment.notes, { size: 8.5, leading: 13 })
    disclaimer()
  }
  function packing() {
    section = 'packing-list'; continued = false; page()
    labelled('Packing list number', shipment.reference ? `PL-${shipment.reference}` : 'Not assigned'); labelled('Invoice number', shipment.invoiceNumber || 'Not assigned'); labelled('Shipment reference', shipment.reference || 'Not assigned')
    party('Exporter / shipper', shipment.exporter, { registration: true }); consigneeBlock(); routeBlock()
    heading(`Packages (${shipment.products.length} line${shipment.products.length === 1 ? '' : 's'})`)
    paragraph('Package counts and weights are totals for each product line, not per-unit values. Lines that share packages must be entered so that packages are not counted twice.', { size: 8, color: MUTED, leading: 12 })
    shipment.products.forEach(product)
    heading('Totals')
    const totals = packingTotals(shipment)
    metricRow([['TOTAL PACKAGES', number(totals.packages)], ['TOTAL NET WEIGHT', `${number(totals.net)} kg`], ['TOTAL GROSS WEIGHT', `${number(totals.gross)} kg`]])
    if (meta.preferences?.packingNotes) { heading('Notes'); paragraph(meta.preferences.packingNotes, { size: 8.5, leading: 13 }) }
    disclaimer()
  }
  function summary() {
    section = 'shipment-summary'; continued = false; page()
    labelled('Shipment reference', shipment.reference || 'Not assigned'); labelled('Invoice number', shipment.invoiceNumber || 'Not assigned')
    labelled('Preparation status', meta.readiness?.label || 'In preparation')
    party('Exporter', shipment.exporter, { registration: true }); party('Buyer', shipment.buyer); consigneeBlock(); routeBlock()
    labelled('Product category', shipment.shipment.productCategory); labelled('Certificate of origin', ORIGIN_CLAIM_LABELS[shipment.shipment.originClaim || (shipment.shipment.preferentialTariff ? 'ATIGA' : '')] || 'None')
    labelled('Export procedure', EXPORT_PROCEDURES[shipment.shipment.exportProcedure || 'standard']?.label || 'Standard export')
    heading('Goods')
    shipment.products.forEach((p, i) => paragraph(`${i + 1}. ${p.name} — ${number(p.quantity)} ${p.unit || 'units'} · HS ${p.hsCode || 'not provided'} · origin ${p.countryOfOrigin || 'not provided'} · ${number(p.packageCount)} ${p.packageType || 'packages'} · ${number(p.netWeight)} / ${number(p.grossWeight)} kg`, { size: 8.5, leading: 13, after: 2 }))
    metricRow([['GOODS TOTAL', money(goodsTotal(shipment), currency)], ['INVOICE TOTAL', money(invoiceTotal(shipment), currency)], ['TOTAL PACKAGES', number(packingTotals(shipment).packages)], ['GROSS WEIGHT', `${number(packingTotals(shipment).gross)} kg`]])
    if (meta.requirements?.length) {
      heading(`Requirements and evidence (ruleset ${meta.rulesetVersion || '—'})`)
      // Only rules that apply or could not be determined are listed; the rest are counted so the page stays readable.
      const listed = meta.requirements.filter(r => r.applicability !== 'not_applicable' || (r.evidence && r.evidence.status !== 'not_applicable'))
      paragraph(`${meta.requirements.length} rules were evaluated: ${listed.length} apply or need review and are listed below; ${meta.requirements.length - listed.length} were not applicable to this shipment.`, { size: 8.5, color: MUTED, leading: 13, after: 6 })
      for (const r of listed) {
        const status = r.advisory ? 'Information only' : r.evidence ? EVIDENCE_STATUS_LABELS[r.evidence.status] : 'Not assessed'
        paragraph(`${r.title}`, { size: 9, leading: 13, after: 1 })
        paragraph(`Applicability: ${r.applicability.replace('_', ' ')} · Evidence: ${status}${r.evidence?.referenceNumber ? ` · Ref ${r.evidence.referenceNumber}` : ''}${r.evidence?.expiresOn ? ` · Expires ${r.evidence.expiresOn}` : ''}`, { size: 8, color: MUTED, leading: 12, after: 1 })
        paragraph(r.reason, { size: 8, color: MUTED, leading: 12, after: 6 })
      }
      paragraph('Evidence statuses reflect what users recorded and what an internal reviewer verified. "Verified" means an authorised reviewer checked the record; it is not confirmation by any government authority.', { size: 8, color: MUTED, leading: 12 })
    }
    disclaimer()
  }
  try {
    const parts = type === 'export-pack' ? [invoice, packing] : { 'commercial-invoice': [invoice], 'packing-list': [packing], 'shipment-summary': [summary] }[type]
    for (const part of parts) part()
    const pages = doc.bufferedPageRange()
    for (let i = pages.start; i < pages.start + pages.count; i++) {
      doc.switchToPage(i)
      const bottomMargin = doc.page.margins.bottom; doc.page.margins.bottom = 0
      rule(794)
      text(`TradeGrid · ${state} · internal preparation only · not official certification`, MARGIN, 804, { size: 7, color: MUTED, width: width - 90 })
      text(`Page ${i + 1} of ${pages.count}`, MARGIN + width - 90, 804, { size: 7, color: MUTED, width: 90, align: 'right' })
      doc.page.margins.bottom = bottomMargin
    }
    doc.end()
  } catch (error) { doc.destroy(error) }
  return completed
}

export const documentTitle = type => DOCUMENT_TYPE_LABELS[type] || type
