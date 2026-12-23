// Conversion of prototype-era records (server/data/shipments.json, src/data.js seeds, tradegrid-workspace-v1 backups)
// into the current shipment model. Used by the import CLI and by the legacy read-only sample API.
import { ORIGIN_COUNTRY } from './reference.js'
import { normalizeShipmentInput } from './shipment.js'

const guessCountry = (address = '', fallback = '') => {
  const text = String(address)
  for (const country of ['Singapore', 'Thailand', 'Indonesia', 'Vietnam', 'Philippines', 'Malaysia']) if (new RegExp(country, 'i').test(text)) return country
  return fallback
}

/** Maps the legacy nested shape to the current shape. Legacy screening dropdowns become user-reported evidence hints. */
export function legacyToShipment(old) {
  const s = old?.shipment || {}
  const destination = s.destinationCountry || ''
  const converted = normalizeShipmentInput({
    reference: old?.id || '', invoiceNumber: old?.invoiceNumber || '',
    exporter: { ...old?.exporter, country: ORIGIN_COUNTRY },
    buyer: { ...old?.buyer, country: guessCountry(old?.buyer?.address, destination) },
    consignee: { sameAsBuyer: true },
    shipment: {
      originCountry: ORIGIN_COUNTRY, destinationCountry: destination, mode: s.mode || '', incoterm: s.incoterm || '', namedPlace: '', currency: s.currency || '',
      departureDate: s.departureDate || '', arrivalDate: s.arrivalDate || '', departurePoint: '', arrivalPoint: '', productCategory: s.productCategory || 'General',
      preferentialTariff: s.preferentialTariff === true, paymentTerms: s.paymentTerms || '', notes: '',
      screening: {
        strategicGoods: s.strategicGoods === 'Yes' ? 'yes' : s.strategicGoods === 'No' ? 'no' : 'unknown',
        restrictedGoodsChecked: s.customsRestrictionChecked === true ? 'yes' : 'unknown',
        plantOrAnimalMaterial: ['Food', 'Agriculture'].includes(s.productCategory) ? 'unknown' : 'unknown',
        endUserKnown: 'unknown'
      }
    },
    charges: [], zeroValueReason: '',
    products: (old?.products || []).map(p => ({
      name: p.name, description: p.description, sku: '', hsCode: p.hsCode || '', countryOfOrigin: p.countryOfOrigin || ORIGIN_COUNTRY, quantity: p.quantity, unit: p.unit || 'pieces',
      unitPrice: p.unitPrice, netWeight: p.netWeight, grossWeight: p.grossWeight, packageCount: p.cartonCount, packageType: 'Carton',
      screening: { hsConfirmed: false, strategicItem: s.strategicGoods === 'No' ? 'no' : 'unknown', plantOrAnimalMaterial: 'unknown' }
    }))
  })
  // Legacy user-reported statuses, carried over as hints for evidence records (never as verified evidence).
  const reported = {}
  if (s.customsDeclarationStatus === 'Filed / accepted') reported['MY-CUSTOMS-K2-DECLARATION'] = { reportedState: 'accepted', note: 'Imported from prototype record: user reported "Filed / accepted".' }
  else if (s.customsDeclarationStatus === 'Filed / awaiting acceptance') reported['MY-CUSTOMS-K2-DECLARATION'] = { reportedState: 'filed', note: 'Imported from prototype record.' }
  if (s.transportDocumentStatus === 'Issued') reported['MY-TRANSPORT-DOCUMENT'] = { reportedState: 'issued', note: 'Imported from prototype record.' }
  if (s.staPermitStatus === 'Obtained') reported['MY-STA-STRATEGIC-ITEMS'] = { reportedState: 'issued', note: 'Imported from prototype record: user reported permit obtained.' }
  if (['Issued', 'Certified exporter declaration'].includes(s.originDocumentStatus)) reported['MY-PREFERENTIAL-ORIGIN'] = { reportedState: 'issued', note: `Imported from prototype record: ${s.originDocumentStatus}.` }
  if (s.maqisStatus === 'Obtained') reported['MY-MAQIS-PLANT-ANIMAL'] = { reportedState: 'issued', note: 'Imported from prototype record.' }
  else if (s.maqisStatus === 'Verified not required') reported['MY-MAQIS-PLANT-ANIMAL'] = { reportedState: 'not_required', note: 'Imported from prototype record: user reported "Verified not required".' }
  if (s.customsRestrictionChecked === true) reported['MY-PROHIBITED-RESTRICTED-SCREENING'] = { reportedState: 'not_required', note: 'Imported from prototype record: screening box was ticked.' }
  return { shipment: converted, reportedEvidence: reported, legacyCreatedAt: old?.createdAt || null }
}

/** Accepts the prototype JSON file ({shipments:[...]} or an array) or a tradegrid-workspace-v1 backup. */
export function legacyRecords(value) {
  if (Array.isArray(value)) return value
  if (value?.format === 'tradegrid-workspace-v1' && Array.isArray(value.shipments)) return value.shipments
  if (Array.isArray(value?.shipments)) return value.shipments
  throw new Error('Unrecognised prototype data: expected an array of shipments or a tradegrid-workspace-v1 backup.')
}
