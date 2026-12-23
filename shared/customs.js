export const CUSTOMS_REVIEWED = '2026-09-29'
export const customsSources = {
  k2: { name: 'Royal Malaysian Customs — export procedures', url: 'https://www.customs.gov.my/ms/perniagaan/import-eksport/eksport/prosedur-pengeksportan' },
  origin: { name: 'MITI — preferential Certificate of Origin', url: 'https://www.miti.gov.my/index.php/pages/view/pco' },
}
export const countryProfiles = {
  Singapore: { authority: 'Singapore Customs', filing: 'TradeNet import permit', importerId: 'Importer UEN', responsibility: 'The Singapore importer needs an activated Customs Account and appoints a Declaring Agent, or registers to declare through TradeNet.', url: 'https://www.customs.gov.sg/doing-business/import-operations/import-procedures/obtain-a-customs-import-permit/', portal: 'https://www.tradenet.gov.sg/', checks: 'Check Competent Authority requirements for controlled goods, including food and regulated products.', checkUrl: 'https://www.customs.gov.sg/doing-business/quick-links-for-traders/tradenet/competent-authorities-requirements-for-controlled-items/competent-authorities-requirements-for-controlled-items-overview' },
  Thailand: { authority: 'Thai Customs Department', filing: 'e-Customs import declaration', importerId: 'Thai importer registration / tax ID', responsibility: 'The Thai importer or authorised customs agent prepares the import declaration and supporting documents through e-Customs.', url: 'https://lcpcb.customs.go.th/th/import-procedures', portal: 'https://www.thainsw.net/', checks: 'Check product licensing and National Single Window procedures. Food may require Thai FDA licensing and a License per Invoice.', checkUrl: 'https://en.fda.moph.go.th/entrepreneurs-food/food-importation-01' },
  Indonesia: { authority: 'Directorate General of Customs and Excise', filing: 'PIB import declaration', importerId: 'Importer NIB / NPWP', responsibility: 'The Indonesian importer, or its authorised PPJK customs service provider, lodges the PIB through the Customs system and fulfils applicable restrictions.', url: 'https://beacukai.go.id/faq-impor-untuk-dipakai', portal: 'https://portal.beacukai.go.id/', checks: 'Check product-specific prohibition and restriction requirements (Lartas) using INSW / INTR.', checkUrl: 'https://insw.go.id/intr' },
  Vietnam: { authority: 'Vietnam Customs', filing: 'VNACCS import declaration', importerId: 'Vietnamese importer tax / registration ID', responsibility: 'The Vietnamese importer or its declarant handles VNACCS filing. Relevant licences and specialist inspections may use the National Single Window.', url: 'https://www.vietnamtradeportal.gov.vn/index.php?id=3&r=searchProcedure/view1', portal: 'https://vnsw.gov.vn/profile/homepage.aspx?languageId=2', checks: 'Confirm current product-specific licensing and specialist-inspection conditions. The linked procedure includes older legislative references; verify current treatment with the importer.', checkUrl: 'https://vntr.moit.gov.vn/thong-le-tot-nhat' },
  Philippines: { authority: 'Bureau of Customs', filing: 'E2M Goods Declaration', importerId: 'Importer TIN / BOC accreditation reference', responsibility: 'An appropriately accredited importer or its customs broker electronically lodges the Goods Declaration and files the required supporting documents.', url: 'https://customs.gov.ph/guidelines-on-importation/', portal: 'https://customs.gov.ph/guidelines-on-importation/', checks: 'Check product permits and clearances in the Philippine National Trade Repository and confirm importer accreditation.', checkUrl: 'https://pntr.gov.ph/' },
}

/**
 * Handoff profile for a destination. Only the five countries above have a reviewed profile; any other
 * destination gets a generic one (marked `generic`, no links) so the worksheet still opens for it.
 */
export const profileFor = country => countryProfiles[country] || {
  generic: true, authority: `Customs authority of ${country || 'the destination'}`, filing: 'Import declaration', importerId: 'Importer registration / tax ID',
  responsibility: `The importer in ${country || 'the destination country'}, or its appointed customs agent, lodges the import declaration. TradeGrid has no reviewed customs profile for this destination, so confirm the filing route with them.`,
  checks: 'Ask the importer which permits, licences and product registrations apply to these goods before shipping.', url: '', portal: '', checkUrl: ''
}

export function newCustomsDraft(shipment) {
  return {
    reference: shipment?.id || '', invoiceNumber: shipment?.invoiceNumber || '', invoiceDate: '',
    exporter: { companyName: '', registrationNumber: '', address: '', email: '', ...(shipment?.exporter || {}) },
    buyer: { companyName: '', address: '', email: '', ...(shipment?.buyer || {}) },
    shipment: { originCountry: 'Malaysia', destinationCountry: 'Singapore', mode: 'Air', currency: 'USD', incoterm: 'FCA', departureDate: '', preferentialTariff: false, ...(shipment?.shipment || {}) },
    products: (shipment?.products?.length ? shipment.products : [{}]).map(p => ({ name: '', description: '', hsCode: '', countryOfOrigin: '', quantity: '', unit: 'pieces', unitPrice: '', netWeight: '', grossWeight: '', cartonCount: '', ...p, hsConfirmed: false })),
    customs: { importerId: '', agentName: '', agentEmail: '', loadingPort: '', dischargePort: '', carrier: '', transportReference: '', marks: '', freight: '0', insurance: '0', restrictionReviewed: false, permitReview: 'Not checked', permitAuthority: '', permitReferences: '', notes: '' },
    origin: { manufacturer: '', manufacturerAddress: '', originRule: '', evidence: '', costAnalysisReference: '', eligibilityReviewed: false },
    external: { status: 'Not submitted', declarationReference: '', originReference: '', evidenceNote: '' },
  }
}

export function validateCustomsDraft(d) {
  const issues = []
  const need = (value, label, step) => { if (!String(value ?? '').trim()) issues.push({ label, step }) }
  need(d.exporter?.companyName, 'Exporter legal name', 0); need(d.exporter?.registrationNumber, 'Exporter registration number', 0)
  need(d.exporter?.address, 'Exporter address', 0); need(d.exporter?.email, 'Exporter email', 0)
  need(d.buyer?.companyName, 'Buyer / consignee name', 0); need(d.buyer?.address, 'Buyer / consignee address', 0)
  need(d.customs?.importerId, 'Destination importer identification', 0); need(d.customs?.agentName, 'Responsible importer / agent', 0)
  for (const party of ['exporter', 'buyer']) if (d[party]?.email && !/^\S+@\S+\.\S+$/.test(d[party].email)) issues.push({ label: `Valid ${party} email`, step: 0 })
  if (!countryProfiles[d.shipment?.destinationCountry]) issues.push({ label: 'Supported destination country', step: 1 })
  if (d.shipment?.originCountry !== 'Malaysia') issues.push({ label: 'This workflow supports exports from Malaysia only', step: 1 })
  for (const [value, label] of [[d.invoiceNumber,'Invoice number'],[d.invoiceDate,'Invoice date'],[d.shipment?.departureDate,'Departure date'],[d.customs?.loadingPort,'Loading / exit point'],[d.customs?.dischargePort,'Destination entry point'],[d.shipment?.currency,'Currency'],[d.shipment?.incoterm,'Incoterm']]) need(value,label,1)
  if (!d.products?.length) issues.push({ label: 'At least one product', step: 1 })
  for (const [i, p] of (d.products || []).entries()) {
    const name = `Product ${i + 1}`
    for (const key of ['name','description','countryOfOrigin','unit']) need(p[key], `${name}: ${key === 'countryOfOrigin' ? 'country of origin' : key}`, 1)
    if (!/^\d{6,10}$/.test(String(p.hsCode || '').replace(/[.\s]/g, ''))) issues.push({ label: `${name}: HS code with 6–10 digits`, step: 1 })
    if (p.hsConfirmed !== true) issues.push({ label: `${name}: confirm HS classification with importer / agent`, step: 1 })
    const labels = {quantity:'quantity',unitPrice:'unit value',netWeight:'net weight',grossWeight:'gross weight',cartonCount:'package count'}
    for (const key of Object.keys(labels)) if (!Number.isFinite(Number(p[key])) || Number(p[key]) <= 0) issues.push({label:`${name}: enter a positive ${labels[key]}`,step:1})
    if (Number(p.grossWeight) < Number(p.netWeight)) issues.push({ label: `${name}: gross weight must be at least net weight`, step: 1 })
    if (p.cartonCount && !Number.isInteger(Number(p.cartonCount))) issues.push({ label: `${name}: package count must be a whole number`, step: 1 })
  }
  for (const key of ['freight','insurance']) if (!Number.isFinite(Number(d.customs?.[key])) || Number(d.customs?.[key]) < 0) issues.push({label:`Non-negative ${key} amount`,step:1})
  if (d.customs?.restrictionReviewed !== true) issues.push({ label: 'Review export restrictions and strategic-goods controls', step: 2 })
  if (!['Permits required','Confirmed not required'].includes(d.customs?.permitReview)) issues.push({ label: 'Confirm destination product permit requirements', step: 2 })
  if (d.customs?.permitReview === 'Permits required') {
    need(d.customs.permitAuthority, 'Responsible permit authority', 2); need(d.customs.permitReferences, 'Permit requirements / application references for agent review', 2)
  }
  if (d.shipment?.preferentialTariff) {
    for (const [key, label] of [['manufacturer','Manufacturer'],['manufacturerAddress','Manufacturer address'],['originRule','Applicable origin rule'],['evidence','Origin and production evidence'],['costAnalysisReference','MITI Cost Analysis reference / preparation notes']]) need(d.origin?.[key],label,3)
    if (d.origin?.eligibilityReviewed !== true) issues.push({ label: 'Review product-specific origin eligibility', step: 3 })
  }
  if (d.external?.status !== 'Not submitted' && d.external?.status) {
    need(d.external.declarationReference, 'Externally submitted declaration reference', 4)
    need(d.external.evidenceNote, 'External submission / approval evidence notes', 4)
  }
  return issues
}

export const customsTotals = d => (d.products || []).reduce((t,p) => ({ value:t.value+Number(p.quantity||0)*Number(p.unitPrice||0), net:t.net+Number(p.netWeight||0), gross:t.gross+Number(p.grossWeight||0), packages:t.packages+Number(p.cartonCount||0) }), {value:0,net:0,gross:0,packages:0})
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function customsPackHtml(d) {
  const profile = countryProfiles[d.shipment?.destinationCountry]
  const issues = validateCustomsDraft(d), totals = customsTotals(d)
  const row = (label, value) => `<tr><th>${esc(label)}</th><td>${esc(value || 'Not provided')}</td></tr>`
  const table = rows => `<table>${rows.map(([k,v])=>row(k,v)).join('')}</table>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TradeGrid preparation pack ${esc(d.reference)}</title><style>body{font:15px system-ui;color:#18253d;max-width:1000px;margin:32px auto;padding:24px;line-height:1.5}h1,h2{color:#145ce6}h2{margin-top:32px}table{width:100%;border-collapse:collapse;margin:16px 0;overflow-wrap:anywhere}th,td{border:1px solid #cad3e0;text-align:left;padding:9px;vertical-align:top}th{background:#edf3fb}p,td{white-space:pre-wrap}.notice{padding:18px;background:#fff4d9;border:1px solid #e6c06a}.muted{color:#56647a}@media print{body{font-size:10pt;margin:0;padding:0}h2{break-after:avoid}tr{break-inside:avoid}@page{size:A4;margin:16mm}}</style></head><body><h1>TradeGrid · Export preparation pack</h1><p class="notice"><b>DRAFT WORKSHEET — NOT AN OFFICIAL DECLARATION OR CERTIFICATE</b><br>Not submitted by TradeGrid. No authority approval is implied. An exporter, importer or authorised agent must review and lodge the applicable official forms. Use your browser’s Print / Save as PDF to retain this pack.</p><p>Reference: ${esc(d.reference)} · Prepared ${esc(new Date().toISOString().slice(0,10))} · Guidance reviewed ${CUSTOMS_REVIEWED}</p><h2>1. Malaysia export declaration preparation (K2)</h2>${table([['Exporter',d.exporter.companyName],['Registration',d.exporter.registrationNumber],['Exporter address',d.exporter.address],['Exporter email',d.exporter.email],['Consignee',d.buyer.companyName],['Consignee address',d.buyer.address],['Origin / destination',`${d.shipment.originCountry} / ${d.shipment.destinationCountry}`],['Invoice number / date',`${d.invoiceNumber} / ${d.invoiceDate}`],['Transport / Incoterm / Currency',`${d.shipment.mode} / ${d.shipment.incoterm} / ${d.shipment.currency}`],['Departure',d.shipment.departureDate],['Loading / exit point',d.customs.loadingPort],['Destination entry point',d.customs.dischargePort],['Carrier / transport reference',`${d.customs.carrier} / ${d.customs.transportReference}`],['Shipping marks',d.customs.marks]])}<table><thead><tr><th>Goods / HS / origin</th><th>Quantity × unit value</th><th>Net / gross kg</th><th>Packages</th></tr></thead><tbody>${d.products.map(p=>`<tr><td>${esc(p.name)}<br>${esc(p.description)}<br>HS ${esc(p.hsCode)} · ${esc(p.countryOfOrigin)}<br>Classification reviewed: ${p.hsConfirmed?'Yes':'No'}</td><td>${esc(p.quantity)} ${esc(p.unit)} × ${esc(p.unitPrice)}</td><td>${esc(p.netWeight)} / ${esc(p.grossWeight)}</td><td>${esc(p.cartonCount)}</td></tr>`).join('')}</tbody></table>${table([['Goods value',`${d.shipment.currency} ${totals.value.toFixed(2)}`],['Freight (separately declared)',d.customs.freight],['Insurance (separately declared)',d.customs.insurance],['Totals',`${totals.packages} packages; ${totals.net} kg net; ${totals.gross} kg gross`]])}<p class="muted">Freight and insurance are shown separately. Your agent determines the customs valuation basis; TradeGrid does not calculate duties or assume a valuation method.</p><h2>2. ${esc(d.shipment.destinationCountry)} importer handoff</h2><p>${esc(profile?.responsibility)}</p>${table([['Filing route',profile?.filing],['Importer identification',d.customs.importerId],['Responsible importer / agent',d.customs.agentName],['Agent email',d.customs.agentEmail],['Product permit review',d.customs.permitReview],['Permit authority',d.customs.permitAuthority],['Requirements / application references',d.customs.permitReferences],['Export restrictions / strategic controls reviewed',d.customs.restrictionReviewed?'Yes — user recorded':'Not reviewed'],['Notes',d.customs.notes]])}<p>${esc(profile?.checks)}</p><h2>3. ATIGA origin / e-Form D preparation</h2><p>${d.shipment.preferentialTariff?'Preferential treatment requested. Origin qualification and MITI approval remain external.':'No preferential tariff claim selected. Confirm whether the buyer or authority separately needs non-preferential origin evidence.'}</p>${d.shipment.preferentialTariff?table([['Manufacturer',d.origin.manufacturer],['Manufacturer address',d.origin.manufacturerAddress],['Applicable origin rule',d.origin.originRule],['Production / origin evidence',d.origin.evidence],['Cost Analysis reference / notes',d.origin.costAnalysisReference],['Origin eligibility reviewed',d.origin.eligibilityReviewed?'User recorded review':'Not reviewed']]):''}<p>MITI normally requires Customs-endorsed K2 and K2 Chit as supporting evidence; a draft K2 is not accepted. Check the separate pre-exportation procedure where relevant. This pack cannot replace endorsed documents or an issued CO.</p><h2>4. Outstanding preparation checks</h2>${issues.length?`<ul>${issues.map(i=>`<li>${esc(i.label)}</li>`).join('')}</ul>`:'<p>All TradeGrid preparation fields complete. Professional review and external filing are still required.</p>'}<h2>5. External filing record (user entered, not verified)</h2>${table([['Status',d.external.status],['Declaration reference',d.external.declarationReference],['Issued origin reference',d.external.originReference],['Evidence / follow-up notes',d.external.evidenceNote]])}<h2>Official references</h2><ul>${[customsSources.k2,customsSources.origin,{name:profile?.authority,url:profile?.url},{name:'Destination product checks',url:profile?.checkUrl}].filter(x=>x.url).map(s=>`<li><a href="${esc(s.url)}">${esc(s.name)}</a></li>`).join('')}</ul><p class="muted">Product-specific requirements may change. This is a reusable information worksheet, not the full official form schema. No certification or customs clearance is guaranteed.</p></body></html>`
}
