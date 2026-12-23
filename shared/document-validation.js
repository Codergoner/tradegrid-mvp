const normalise = value => String(value || '').toLowerCase()

export function classifyDocument(fileName = '') {
  const name = normalise(fileName)
  if (/commercial|invoice/.test(name)) return 'invoice'
  if (/packing|pack-list|pack_list/.test(name)) return 'packing-list'
  if (/bill.of.lading|\bbl\b|air.?waybill|\bawb\b|consignment/.test(name)) return 'transport'
  if (/certificate.of.origin|form.?d|origin/.test(name)) return 'origin'
  if (/k2|export.?permit|customs.?permit|declaration/.test(name)) return 'permit'
  return 'supporting'
}

export function validateDocumentPacket(shipment, files = []) {
  const products = shipment?.products || []
  const route = shipment?.shipment || {}
  const kinds = new Set(files.map(file => classifyDocument(file.name)))
  const critical = []
  const warnings = []
  const passed = []

  if (kinds.has('invoice')) passed.push('A file name suggests a commercial invoice is included. Contents are not checked.')
  else critical.push('Commercial invoice is missing from the document packet.')

  if (kinds.has('packing-list')) passed.push('A file name suggests a packing list is included. Contents are not checked.')
  else critical.push('Packing list is missing from the document packet.')

  if(!products.length)critical.push('No product lines are available in this shipment.')
  products.forEach((product,index)=>{
    const label=`Product ${index+1}`
    if (typeof product.hsCode==='string'&&/^\d{6,10}$/.test(product.hsCode.replace(/[.\s]/g,''))) passed.push(`${label}: an HS code is recorded; classification still needs official review.`)
    else critical.push(`${label}: HS code is missing or invalid. Confirm classification before customs declaration.`)
    const description=String(product.description||'').trim()
    if(description.length<18||/^(parts|accessories|samples|goods)$/i.test(description))warnings.push(`${label}: description may be too vague for customs review.`)
    else passed.push(`${label}: description is specific enough for a first-pass record check.`)
    const net=Number(product.netWeight),gross=Number(product.grossWeight)
    if(!Number.isFinite(net)||!Number.isFinite(gross)||net<=0||gross<=0||gross<net)critical.push(`${label}: packing weights are incomplete, non-positive, or gross weight is below net weight.`)
    else if(kinds.has('packing-list'))passed.push(`${label}: shipment-record net and gross weights are consistent. File values were not extracted.`)
  })

  if (['Air', 'Sea'].includes(route.mode) && !kinds.has('transport')) {
    warnings.push(`Add the carrier-issued ${route.mode === 'Air' ? 'Air Waybill' : 'Bill of Lading'} before handing the packet to your forwarder.`)
  } else if (kinds.has('transport')) passed.push('A file name suggests a transport document; carrier issuance is not verified.')

  if (!kinds.has('permit')) warnings.push('Attach the accepted K2/customs export declaration when it becomes available.')
  else passed.push('A file name suggests a customs declaration or permit; official acceptance is not verified.')

  if (route.preferentialTariff && !kinds.has('origin')) {
    warnings.push('Preferential tariff is selected, but the packet does not include Form D or other origin evidence.')
  } else if (kinds.has('origin')) passed.push('A file name suggests origin evidence; issuance and eligibility are not verified.')

  if (route.destinationCountry === 'Singapore') {
    warnings.push('Confirm the Singapore importer or declaring agent has checked TradeNet permit and controlled-goods requirements.')
  }

  if (route.strategicGoods === 'Yes' && route.staPermitStatus !== 'Obtained') {
    critical.push('Strategic goods are flagged but an obtained MITI permit is not recorded.')
  }

  const regulated = ['Food', 'Agriculture'].includes(route.productCategory)
  if (regulated && !['Obtained', 'Verified not required'].includes(route.maqisStatus)) {
    warnings.push('MAQIS permit or inspection requirements still need confirmation.')
  }

  const score = Math.max(0, Math.min(100, 100 - critical.length * 24 - warnings.length * 7))
  const status = critical.length ? 'Needs review' : warnings.length ? 'Review recommended' : 'No metadata blockers'
  return { status, score, critical, warnings, passed, documentTypes: [...kinds], filesChecked: files.length }
}
