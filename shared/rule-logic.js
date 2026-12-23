// Pure evaluation logic for the rules engine. No legal text lives here: rules.js supplies titles, sources and notes,
// and this module decides applicability from the shipment record.
// Every evaluator returns { applicability: 'applies' | 'not_applicable' | 'unknown', reason, missing, hints }.
// "unknown" never counts as a pass.
import { DESTINATION_COVERAGE, ASEAN_MEMBERS, ORIGIN_COUNTRY, EU_MEMBERS, EXPORT_PROCEDURES } from './reference.js'
import { hsCodeSyntaxOk } from './shipment.js'
import { controlById, lineControlState, indicator, HS_INDICATORS, formatHs } from './controls.js'
import { agreementByCode, agreementsFor, isPreferentialClaim, NON_PREFERENTIAL } from './fta.js'

export const APPLIES = (reason, missing = [], hints = []) => ({ applicability: 'applies', reason, missing, hints })
export const NOT_APPLICABLE = (reason, hints = []) => ({ applicability: 'not_applicable', reason, missing: [], hints })
export const UNKNOWN = (reason, missing = [], hints = []) => ({ applicability: 'unknown', reason, missing, hints })

const products = shipment => shipment.products || []
const screening = shipment => shipment.shipment?.screening || {}
const destinationOf = shipment => shipment.shipment?.destinationCountry || ''
const lineNo = index => `line ${index + 1}`
const lineList = indexes => (indexes.length === 1 ? lineNo(indexes[0]) : `lines ${indexes.map(i => i + 1).join(', ')}`)
const hsText = product => (product.hsCode ? `HS ${product.hsCode}` : 'no HS code')
const unique = list => [...new Set(list)]

/** Lines matched by an HS indicator table: { strong: [index], weak: [index], noHs: [index], prefixes: {index: prefix} }. */
export function indicated(shipment, table) {
  const out = { strong: [], weak: [], noHs: [], prefixes: {} }
  products(shipment).forEach((product, index) => {
    if (!hsCodeSyntaxOk(product.hsCode)) { out.noHs.push(index); return }
    const hit = indicator(product.hsCode, table)
    if (hit) { out[hit.strength].push(index); out.prefixes[index] = hit.prefix }
  })
  return out
}
const describeHits = (shipment, indexes, prefixes) => indexes.map(i => `${lineNo(i)} (${hsText(products(shipment)[i])}, ${formatHs(prefixes[i])})`).join('; ')

// ---------- per-line goods controls ----------
/**
 * Generic evaluator for a licensing regime that attaches to a kind of goods.
 * applies        – a line is declared under the regime, or its HS heading is specific to it
 * unknown        – a line's HS heading sometimes falls under the regime and the exporter has not answered,
 *                  the exporter's "no" contradicts a specific heading, or a line has no HS code
 * not_applicable – every line has an HS code and none is declared or indicated
 */
export function evaluateControl(shipment, controlId, { applies, subject }) {
  const control = controlById(controlId)
  const lines = products(shipment)
  if (!lines.length) return UNKNOWN('No product lines have been entered yet.', ['products'])
  const states = lines.map((product, index) => ({ index, product, ...lineControlState(product, controlId) }))
  const pick = state => states.filter(item => item.state === state)
  const declared = pick('yes'), specific = pick('indicated'), suggested = pick('suggested'), noHs = pick('no_hs')
  const contradicted = states.filter(item => item.state === 'no' && item.contradicts)
  const excluded = states.filter(item => item.state === 'no' && !item.contradicts)
  const path = item => `products[${item.index}].screening.controls.${controlId}`
  const hints = []
  if (suggested.length) hints.push(`${lineList(suggested.map(s => s.index))}: ${suggested.map(s => formatHs(s.prefix)).filter((v, i, a) => a.indexOf(v) === i).join(', ')} sometimes covers ${subject}; answer the question on the product line.`)
  if (noHs.length) hints.push(`${lineList(noHs.map(s => s.index))} ${noHs.length === 1 ? 'has' : 'have'} no HS code, so ${subject} cannot be ruled out.`)

  if (declared.length || specific.length) {
    const parts = []
    if (declared.length) parts.push(`the exporter declared ${lineList(declared.map(s => s.index))} as ${subject}`)
    if (specific.length) parts.push(`${specific.map(s => `${lineNo(s.index)} (${hsText(s.product)})`).join(', ')} ${specific.length === 1 ? 'falls' : 'fall'} under ${unique(specific.map(s => formatHs(s.prefix))).join(', ')}, which is specific to ${subject}`)
    const missing = [...suggested.map(path), ...noHs.map(item => `products[${item.index}].hsCode`)]
    return APPLIES(`${applies} Triggered because ${parts.join(' and ')}.`, missing, hints)
  }
  if (contradicted.length) return UNKNOWN(`${lineList(contradicted.map(s => s.index))} ${contradicted.length === 1 ? 'is' : 'are'} declared as not ${subject}, but the HS code falls under ${unique(contradicted.map(s => formatHs(s.prefix))).join(', ')}, which is specific to this regime. A reviewer must resolve the conflict and record the reason.`, [], hints)
  if (suggested.length) return UNKNOWN(`${suggested.map(s => `${lineNo(s.index)} (${hsText(s.product)})`).join(', ')} may be ${subject}. Confirm on the product line whether this regime applies.`, suggested.map(path), hints)
  if (noHs.length) return UNKNOWN(`This regime is identified from the HS code. ${lineList(noHs.map(s => s.index))} ${noHs.length === 1 ? 'has' : 'have'} no HS code yet.`, noHs.map(item => `products[${item.index}].hsCode`), hints)
  return NOT_APPLICABLE(excluded.length
    ? `No line is ${subject}: the exporter confirmed this for ${lineList(excluded.map(s => s.index))} and no HS code points to the regime.`
    : `No line is declared as ${subject} and no HS code points to this regime.`)
}
export const controlLabel = controlId => controlById(controlId)?.label || controlId

// ---------- customs ----------
export function evaluateDeclaration(shipment) {
  const missing = []
  if (!shipment.exporter?.registrationNumber?.trim()) missing.push('exporter.registrationNumber')
  if (!shipment.shipment?.departurePoint?.trim()) missing.push('shipment.departurePoint')
  const procedure = EXPORT_PROCEDURES[shipment.shipment?.exportProcedure || 'standard'] || EXPORT_PROCEDURES.standard
  return APPLIES(`Goods leaving Malaysia must be declared to Royal Malaysian Customs before export. For this shipment (${procedure.label.toLowerCase()}) the declaration is ${procedure.form}.`, missing)
}

export function evaluateSpecialProcedure(shipment, reasons) {
  const code = shipment.shipment?.exportProcedure || 'standard'
  if (code === 'standard') return NOT_APPLICABLE('The goods are a standard export from the principal customs area.')
  return APPLIES(reasons[code] || 'A special customs procedure was selected.')
}

/**
 * Screening against the Prohibition of Exports Order. Always applies. `match(hsCode, { destination })` returns the
 * items of the Order whose printed codes cover a line, and `describe(hit)` turns one into a sentence.
 */
export function evaluateProhibitedScreening(shipment, { match = () => [], describe = () => '' } = {}) {
  const lines = products(shipment)
  const missing = lines.map((p, i) => (!hsCodeSyntaxOk(p.hsCode) ? `products[${i}].hsCode` : null)).filter(Boolean)
  const answer = screening(shipment).restrictedGoodsChecked
  if (answer === 'unknown' || answer === undefined) missing.push('shipment.screening.restrictedGoodsChecked')
  const hints = []
  const definite = []
  lines.forEach((product, index) => {
    if (!hsCodeSyntaxOk(product.hsCode)) return
    const hits = match(product.hsCode, { destination: destinationOf(shipment) })
    if (hits.some(hit => hit.match === 'listed')) definite.push(index)
    hits.slice(0, 4).forEach(hit => hints.push(`${lineNo(index)} (${hsText(product)}): ${describe(hit)}`))
    if (hits.length > 4) hints.push(`${lineNo(index)}: ${hits.length - 4} more item${hits.length - 4 === 1 ? '' : 's'} of the Order print this heading. Use the HS code lookup on the Regulations page to see them all.`)
  })
  const found = definite.length
    ? ` The tariff code of ${lineList(definite)} is printed in the Order: see the items below and obtain the licence or approval named.`
    : hints.length ? ' Some headings in this shipment are printed in the Order for narrower goods: read the items below and record whether they apply.' : ''
  return APPLIES(`Every export must be checked against the schedules of the Customs (Prohibition of Exports) Order 2023 before declaration.${found}`, missing, hints)
}

/** Substances that may not be exported at all (First Schedule). HS codes are indicative. */
export function evaluateAbsoluteProhibition(shipment, table) {
  const lines = products(shipment)
  if (!lines.length) return UNKNOWN('No product lines have been entered yet.', ['products'])
  const hit = indicated(shipment, table)
  if (hit.strong.length) return APPLIES(`${describeHits(shipment, hit.strong, hit.prefixes)}: this subheading covers substances whose export is absolutely prohibited. The shipment cannot proceed unless a reviewer records why the goods are not a listed substance.`, [], hit.weak.length ? [`${describeHits(shipment, hit.weak, hit.prefixes)} may also contain a listed substance.`] : [])
  if (hit.weak.length) return UNKNOWN(`${describeHits(shipment, hit.weak, hit.prefixes)} may contain a substance whose export is absolutely prohibited. Check the safety data sheet; a reviewer records the outcome.`)
  if (hit.noHs.length) return UNKNOWN(`This check uses the HS code. ${lineList(hit.noHs)} ${hit.noHs.length === 1 ? 'has' : 'have'} no HS code yet.`, hit.noHs.map(i => `products[${i}].hsCode`))
  return NOT_APPLICABLE('No line falls under a subheading that TradeGrid associates with the absolutely prohibited substances. The substances are listed by name, so the screening rule still asks for a check of the goods description.')
}

/** A licence that every shipment to the listed destinations needs, whatever the goods. */
export function evaluateDestinationLicence(shipment, { countries, applies }) {
  const destination = destinationOf(shipment)
  if (!destination) return UNKNOWN('Destination country is needed.', ['shipment.destinationCountry'])
  return countries.includes(destination) ? APPLIES(applies) : NOT_APPLICABLE(`The destination is ${destination}.`)
}

export function evaluateExportDuty(shipment) {
  const lines = products(shipment)
  if (!lines.length) return UNKNOWN('No product lines have been entered yet.', ['products'])
  const hit = indicated(shipment, HS_INDICATORS.exportDuty)
  if (hit.strong.length) return APPLIES(`Export duty is listed for ${describeHits(shipment, hit.strong, hit.prefixes)}. Confirm the current rate for the full tariff code and declare it on the export declaration.`, hit.noHs.map(i => `products[${i}].hsCode`))
  if (hit.weak.length) return UNKNOWN(`${describeHits(shipment, hit.weak, hit.prefixes)}: export duty is listed for some tariff codes under ${hit.weak.length === 1 ? 'this heading' : 'these headings'}. Check the full 10-digit code in the Customs Duties Order; a reviewer records the outcome.`)
  if (hit.noHs.length) return UNKNOWN(`Export duty depends on the tariff code. ${lineList(hit.noHs)} ${hit.noHs.length === 1 ? 'has' : 'have'} no HS code yet.`, hit.noHs.map(i => `products[${i}].hsCode`))
  return NOT_APPLICABLE('No line falls under a heading for which this ruleset lists export duty. Most Malaysian exports carry no export duty.')
}

// ---------- strategic trade and end-user screening ----------
export function evaluateStrategic(shipment) {
  const answer = screening(shipment).strategicGoods
  const lines = products(shipment)
  const lineYes = lines.some(p => p.screening?.strategicItem === 'yes')
  const lineUnknown = lines.some(p => !p.screening?.strategicItem || p.screening.strategicItem === 'unknown')
  const hit = indicated(shipment, HS_INDICATORS.strategic)
  const flagged = [...hit.strong, ...hit.weak]
  const hints = flagged.length ? [`${describeHits(shipment, flagged, hit.prefixes)}: strategic items are often classified under ${flagged.length === 1 ? 'this heading' : 'these headings'}. Classification follows the item description and technical parameters, not the HS code, so make sure the screening record covers ${flagged.length === 1 ? 'it' : 'them'}.`] : []
  if (answer === 'yes' || lineYes) return APPLIES('The exporter has indicated that one or more items may be strategic items or that the end-use or end-user is controlled.', [], hints)
  if (answer === 'no' && !lineUnknown && screening(shipment).endUserKnown === 'yes') return NOT_APPLICABLE('Based on the exporter\'s screening answers: no product is a strategic item and the end-user is known. Keep the screening record on file.', hints)
  const missing = []
  if (!answer || answer === 'unknown') missing.push('shipment.screening.strategicGoods')
  if (screening(shipment).endUserKnown !== 'yes') missing.push('shipment.screening.endUserKnown')
  if (lineUnknown) missing.push('products[].screening.strategicItem')
  return UNKNOWN('Strategic-item status cannot be determined from the information recorded. Screen every line against the Strategic Items List and confirm the end-user.', missing, hints)
}

export function evaluateEndUserScreening(shipment, { heightened = {} } = {}) {
  const destination = destinationOf(shipment)
  const answer = screening(shipment).endUserKnown
  const missing = []
  if (!shipment.buyer?.companyName?.trim()) missing.push('buyer.companyName')
  if (!destination) missing.push('shipment.destinationCountry')
  if (!answer || answer === 'unknown') missing.push('shipment.screening.endUserKnown')
  const hints = heightened[destination] ? [`${destination}: ${heightened[destination]}`] : []
  if (answer === 'no') return APPLIES('The exporter reported that the end-user is not identified or may be on a restricted list. Do not ship until the parties are identified and cleared; a reviewer must record how this was resolved.', missing, hints)
  return APPLIES(`The buyer, consignee and end-user must be screened against restricted and prohibited end-user lists and sanctions lists before export${heightened[destination] ? `. ${destination} needs heightened screening` : ''}.`, missing, hints)
}

// ---------- plants, animals, food ----------
export function evaluatePlantAnimal(shipment) {
  const category = shipment.shipment?.productCategory
  const answer = screening(shipment).plantOrAnimalMaterial
  const lines = products(shipment)
  const lineYes = lines.some(p => p.screening?.plantOrAnimalMaterial === 'yes')
  const hit = indicated(shipment, HS_INDICATORS.plantOrAnimal)
  const strongOpen = hit.strong.filter(i => lines[i].screening?.plantOrAnimalMaterial !== 'no')
  const strongDenied = hit.strong.filter(i => lines[i].screening?.plantOrAnimalMaterial === 'no')
  const weakOpen = hit.weak.filter(i => !['yes', 'no'].includes(lines[i].screening?.plantOrAnimalMaterial))
  const hints = weakOpen.length ? [`${describeHits(shipment, weakOpen, hit.prefixes)} may contain regulated plant or animal material.`] : []
  if (category === 'Agriculture' || answer === 'yes' || lineYes) return APPLIES('Plant, animal or agricultural material is declared, so quarantine and inspection requirements must be checked for these goods and the destination.', [], hints)
  if (strongOpen.length) return APPLIES(`${describeHits(shipment, strongOpen, hit.prefixes)}: HS chapters 01 to 14 cover live animals, animal products, plants and plant products, which are subject to quarantine and inspection control.`, [], hints)
  if (strongDenied.length) return UNKNOWN(`${lineList(strongDenied)} ${strongDenied.length === 1 ? 'is' : 'are'} declared as containing no plant or animal material, but the HS code is in chapters 01 to 14. A reviewer must resolve the conflict and record the reason.`, [], hints)
  if (answer === 'no' && lines.length > 0 && lines.every(p => p.screening?.plantOrAnimalMaterial === 'no')) return NOT_APPLICABLE('Based on the exporter\'s screening answers: no line contains plant, animal or regulated agricultural material.')
  if (weakOpen.length) return UNKNOWN(`${describeHits(shipment, weakOpen, hit.prefixes)} may contain regulated plant or animal material. Answer the screening question for each of these lines.`, weakOpen.map(i => `products[${i}].screening.plantOrAnimalMaterial`), hints)
  if (category === 'Food') return UNKNOWN('Food products may contain regulated plant or animal material. Answer the screening question for the shipment and each line.', ['shipment.screening.plantOrAnimalMaterial', 'products[].screening.plantOrAnimalMaterial'])
  if (!answer || answer === 'unknown') return UNKNOWN('Confirm whether any line contains plant, animal or regulated agricultural material.', ['shipment.screening.plantOrAnimalMaterial'])
  return NOT_APPLICABLE('The exporter has indicated that no plant or animal material is included; product-line answers were not all completed, so keep the screening record on file.')
}

/** True/false/null (cannot tell yet) for "this shipment contains food for human consumption". */
export function foodSignal(shipment) {
  const category = shipment.shipment?.productCategory
  const hit = indicated(shipment, HS_INDICATORS.food)
  if (category === 'Food' || hit.strong.length) return { food: true, hit }
  if (hit.weak.length || category === 'Agriculture') return { food: null, hit }
  if (hit.noHs.length && products(shipment).length === hit.noHs.length) return { food: null, hit }
  return { food: false, hit }
}

/** A three-way answer that only matters for food (health certificate, halal description). */
export function evaluateFoodQuestion(shipment, key, { yes, no, ask, notFood, alsoControls = [] }) {
  const answer = screening(shipment)[key]
  if (answer === 'yes') return APPLIES(yes)
  if (answer === 'no') return NOT_APPLICABLE(no)
  const signal = foodSignal(shipment)
  const otherTrigger = alsoControls.some(id => products(shipment).some(p => ['yes', 'indicated'].includes(lineControlState(p, id).state)))
  if (signal.food === false && !otherTrigger) return NOT_APPLICABLE(notFood)
  return UNKNOWN(ask, [`shipment.screening.${key}`])
}

// ---------- transport ----------
const DG_BY_MODE = {
  Air: 'By air the shipper must classify, pack, mark and label the goods under the ICAO Technical Instructions (IATA Dangerous Goods Regulations) and sign a Shipper\'s Declaration for Dangerous Goods; staff who prepare the shipment must hold current dangerous goods training.',
  Courier: 'Couriers move goods by air, so the ICAO Technical Instructions (IATA Dangerous Goods Regulations) apply and many couriers accept dangerous goods only under a prior account agreement.',
  Sea: 'By sea the shipper must classify, pack, mark and label the goods under the IMDG Code and give the carrier a dangerous goods declaration (and container packing certificate); the port authority must also be notified.',
  Land: 'By road the haulier needs the classification, UN number and a safety data sheet; cross-border carriage must meet the rules of both countries.'
}
export function evaluateDangerousGoods(shipment) {
  const answer = screening(shipment).dangerousGoods
  const mode = shipment.shipment?.mode
  const hit = indicated(shipment, HS_INDICATORS.dangerousGoods)
  const modeText = DG_BY_MODE[mode] || 'The carrier needs the classification, UN number and a dangerous goods declaration.'
  const hints = hit.weak.length ? [`${describeHits(shipment, hit.weak, hit.prefixes)}: goods under ${hit.weak.length === 1 ? 'this heading' : 'these headings'} are often dangerous goods. Check section 14 of the safety data sheet for a UN number.`] : []
  if (hit.strong.length) return APPLIES(`${describeHits(shipment, hit.strong, hit.prefixes)}: goods under ${hit.strong.length === 1 ? 'this heading' : 'these headings'} are dangerous goods for transport. ${modeText}`, [], answer === 'no' ? ['The shipment-level answer says there are no dangerous goods, which conflicts with the HS code. Correct the answer or ask a reviewer to record why the goods are not regulated.', ...hints] : hints)
  if (answer === 'yes') return APPLIES(`The exporter declared dangerous goods. ${modeText}`, [], hints)
  if (answer === 'no') return NOT_APPLICABLE('The exporter declared that no item is dangerous goods for transport. Keep the safety data sheets on file.', hints)
  return UNKNOWN('Confirm whether any item is classified as dangerous goods for transport (it has a UN number). Lithium batteries, aerosols, paints, perfumes and many chemicals are.', ['shipment.screening.dangerousGoods'], hints)
}

export function evaluateWoodPackaging(shipment) {
  const answer = screening(shipment).woodPackaging
  const wooden = products(shipment).map((p, i) => (['Crate', 'Pallet'].includes(p.packageType) ? i : null)).filter(i => i !== null)
  const hints = wooden.length ? [`${lineList(wooden)} ${wooden.length === 1 ? 'is' : 'are'} packed on pallets or in crates, which are usually solid wood.`] : []
  if (answer === 'yes') return APPLIES('Solid-wood packaging is used. Most importing countries require it to be heat-treated or fumigated and stamped with the ISPM 15 mark by an accredited treatment provider.', [], hints)
  if (answer === 'no') return NOT_APPLICABLE('The exporter declared that no solid-wood packaging is used (cartons, plastic pallets and processed wood such as plywood are outside ISPM 15).', hints)
  return UNKNOWN('Confirm whether any pallet, crate, box or dunnage in the shipment is made of solid wood.', ['shipment.screening.woodPackaging'], hints)
}

export function evaluateTransportDocument(shipment) {
  const mode = shipment.shipment?.mode
  if (!mode) return UNKNOWN('Select the transport mode to identify the carrier document.', ['shipment.mode'])
  const label = { Air: 'an Air Waybill', Sea: 'a Bill of Lading or sea waybill', Land: 'a road consignment note', Courier: 'a courier air waybill' }[mode]
  return APPLIES(`${mode} freight requires ${label} issued by the carrier or forwarder.`)
}

// ---------- origin ----------
export function evaluatePreferentialOrigin(shipment) {
  const claim = shipment.shipment?.originClaim || ''
  const wanted = shipment.shipment?.preferentialTariff === true || isPreferentialClaim(claim)
  if (!wanted) return NOT_APPLICABLE('No preferential tariff treatment has been requested for this shipment.')
  const destination = destinationOf(shipment)
  if (!destination) return UNKNOWN('Destination country is needed to decide which agreement applies.', ['shipment.destinationCountry'])
  const available = agreementsFor(destination)
  const options = available.length ? `Agreements in force that cover ${destination}: ${available.map(a => a.short).join(', ')}.` : `No agreement in this ruleset covers ${destination}.`
  // Older records only carry the preferential-tariff flag; for ASEAN destinations that always meant ATIGA.
  const agreement = isPreferentialClaim(claim) ? agreementByCode(claim) : (ASEAN_MEMBERS.includes(destination) ? agreementByCode('ATIGA') : null)
  if (!agreement) return UNKNOWN(`A preferential tariff claim is requested but no agreement is selected. ${options}`, ['shipment.originClaim'])
  if (agreement.status !== 'in_force') return UNKNOWN(`${agreement.short} is not in force (${agreement.note || 'not yet usable'}), so it cannot support a preferential claim. ${options}`, ['shipment.originClaim'])
  if (!agreement.partners.includes(destination)) return UNKNOWN(`${destination} is not listed as a party to ${agreement.short} in this ruleset. ${options} Manual review required.`, agreement.partners.length ? ['shipment.originClaim'] : [])
  const lines = products(shipment)
  const missing = lines.flatMap((p, i) => [!hsCodeSyntaxOk(p.hsCode) ? `products[${i}].hsCode` : null, !p.countryOfOrigin ? `products[${i}].countryOfOrigin` : null]).filter(Boolean)
  if (lines.some(p => p.countryOfOrigin && p.countryOfOrigin !== ORIGIN_COUNTRY)) return UNKNOWN(`At least one product line has a non-Malaysian country of origin. Origin under ${agreement.short} for that line depends on cumulation and transformation rules; manual review required.`, missing)
  const others = available.filter(a => a.code !== agreement.code).map(a => a.short)
  return APPLIES(`A ${agreement.short} preferential tariff claim in ${destination} needs valid proof of origin for each product line: ${agreement.proof}. ${agreement.issuer}.${agreement.selfCertification?.startsWith('Yes') ? ` Self-certification: ${agreement.selfCertification.slice(5)}` : ''}`, missing, others.length ? [`Other agreements that cover ${destination}: ${others.join(', ')}. Compare the tariff rate and the origin rule for each product before choosing.`] : [])
}

export function evaluateNonPreferentialOrigin(shipment) {
  if (shipment.shipment?.originClaim !== NON_PREFERENTIAL) return NOT_APPLICABLE('No non-preferential certificate of origin was requested.')
  const hints = destinationOf(shipment) === 'United States' ? ['For goods bound for the United States, press reports say MITI has been the only issuer of non-preferential certificates of origin since 6 May 2025. Apply to MITI and confirm the current arrangement.'] : []
  return APPLIES('The buyer needs a non-preferential certificate of origin. It states where the goods were made and gives no tariff reduction.', [], hints)
}

// ---------- destination ----------
export function evaluateDestination(shipment) {
  const destination = destinationOf(shipment)
  if (!destination) return UNKNOWN('Destination country is needed.', ['shipment.destinationCountry'])
  const tier = DESTINATION_COVERAGE[destination]
  if (!tier) return UNKNOWN(`${destination} is outside the declared coverage of this ruleset. Record the shipment, but a reviewer must confirm the destination's import requirements manually before approval.`)
  return APPLIES(`${destination}: ${tier.note}`)
}

/** A destination-side regime that bites on goods identified by HS code (EUDR, CBAM). */
export function evaluateDestinationGoods(shipment, { countries, regionLabel, table, applies, subject }) {
  const destination = destinationOf(shipment)
  if (!destination) return UNKNOWN('Destination country is needed.', ['shipment.destinationCountry'])
  if (!countries.includes(destination)) return NOT_APPLICABLE(`${destination} is not ${regionLabel}.`)
  const lines = products(shipment)
  if (!lines.length) return UNKNOWN('No product lines have been entered yet.', ['products'])
  const hit = indicated(shipment, table)
  if (hit.strong.length) return APPLIES(`${describeHits(shipment, hit.strong, hit.prefixes)}: ${applies}`, hit.noHs.map(i => `products[${i}].hsCode`), hit.weak.length ? [`${describeHits(shipment, hit.weak, hit.prefixes)} may also be covered.`] : [])
  if (hit.weak.length) return UNKNOWN(`${describeHits(shipment, hit.weak, hit.prefixes)} may be ${subject}. Coverage depends on the exact product; confirm with the importer and record the outcome.`)
  if (hit.noHs.length) return UNKNOWN(`Whether the goods are ${subject} depends on the HS code. ${lineList(hit.noHs)} ${hit.noHs.length === 1 ? 'has' : 'have'} no HS code yet.`, hit.noHs.map(i => `products[${i}].hsCode`))
  return NOT_APPLICABLE(`No line falls under a heading listed for ${subject}.`)
}

/** A destination-side food regime (FDA, GACC…): applies when the shipment is food bound for the listed countries. */
export function evaluateDestinationFood(shipment, { countries, regionLabel, applies, ask }) {
  const destination = destinationOf(shipment)
  if (!destination) return UNKNOWN('Destination country is needed.', ['shipment.destinationCountry'])
  if (!countries.includes(destination)) return NOT_APPLICABLE(`${destination} is not ${regionLabel}.`)
  const signal = foodSignal(shipment)
  if (signal.food === true) return APPLIES(applies)
  if (signal.food === null) return UNKNOWN(ask, signal.hit.noHs.map(i => `products[${i}].hsCode`))
  return NOT_APPLICABLE('No line is food for human consumption according to the product category and HS codes.')
}

export const always = reason => () => APPLIES(reason)
export { EU_MEMBERS }
