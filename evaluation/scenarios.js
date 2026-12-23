// Evaluation scenarios for the rules engine.
//
// Each scenario is a shipment plus the outcome a practitioner would expect for the rules it is meant to exercise.
// "expect" lists only the rules that differ from the baseline; every other rule takes the baseline outcome, so each
// scenario still carries an expectation for every rule in the ruleset. "basis" says why, in terms of the legal register.
//
// The labels were written by hand by the developer from the legal register (shared/sources.js) and the text of the
// Customs (Prohibition of Exports) Order 2023, before the scenarios were run. They are a specification check
// (verification), not a comparison with decisions of Customs or a licensing agency (validation).
import { emptyShipment } from '../shared/shipment.js'
import { rules } from '../shared/rules.js'
import { NON_PREFERENTIAL } from '../shared/fta.js'

const A = 'applies', U = 'unknown', N = 'not_applicable'

// Rules that apply to every export, whatever the goods or destination.
const ALWAYS = ['MY-COMMERCIAL-DOCUMENTS', 'MY-HS-CLASSIFICATION', 'MY-CUSTOMS-K2-DECLARATION', 'MY-PROHIBITED-RESTRICTED-SCREENING', 'MY-CUSTOMS-RECORD-KEEPING',
  'MY-END-USER-SANCTIONS-SCREENING', 'MY-TRANSPORT-DOCUMENT', 'MY-BNM-EXPORT-PROCEEDS', 'MY-LHDN-E-INVOICE']
// Baseline: ordinary manufactured goods, every screening question answered "no", going to a destination with a profile.
const BASELINE = Object.fromEntries(rules.map(rule => [rule.id, ALWAYS.includes(rule.id) || rule.id === 'DEST-IMPORT-REQUIREMENTS' ? A : N]))

const CLEAN = { strategicGoods: 'no', restrictedGoodsChecked: 'yes', plantOrAnimalMaterial: 'no', endUserKnown: 'yes', dangerousGoods: 'no', woodPackaging: 'no', halalClaim: 'no', healthCertificateRequested: 'no' }
const UNANSWERED = Object.fromEntries(Object.keys(CLEAN).map(key => [key, 'unknown']))

const line = (hsCode, name, { controls = {}, plant = 'no', strategic = 'no', packageType = 'Carton', origin = 'Malaysia' } = {}) => ({
  name, description: name, sku: '', hsCode, countryOfOrigin: origin, quantity: '10', unit: 'cartons', unitPrice: '100', netWeight: '100', grossWeight: '110', packageCount: '10', packageType,
  screening: { hsConfirmed: Boolean(hsCode), strategicItem: strategic, plantOrAnimalMaterial: plant, controls }
})

function make({ destination = 'Singapore', mode = 'Sea', category = 'General', procedure = 'standard', originClaim = '', screening = {}, lines }) {
  const s = emptyShipment()
  s.reference = 'EVAL'; s.invoiceNumber = 'EVAL-INV'
  s.exporter = { companyName: 'Evaluation Exporter Sdn. Bhd. (fictional)', registrationNumber: '000000-T', address: '1 Test Street, Shah Alam', country: 'Malaysia', contactPerson: 'Test Person', email: 'exporter@example.com', phone: '' }
  s.buyer = { companyName: 'Evaluation Buyer (fictional)', registrationNumber: '', address: '2 Test Road', country: destination, contactPerson: 'Buyer Person', email: 'buyer@example.com', phone: '' }
  Object.assign(s.shipment, { destinationCountry: destination, mode, incoterm: mode === 'Sea' ? 'FOB' : 'FCA', namedPlace: 'Port Klang', currency: 'USD', departureDate: '2027-02-01', arrivalDate: '2027-02-20', departurePoint: 'Port Klang', arrivalPoint: 'Destination port', productCategory: category, originClaim, preferentialTariff: Boolean(originClaim) && originClaim !== NON_PREFERENTIAL, exportProcedure: procedure, paymentTerms: '30 days', screening: { ...CLEAN, ...screening } })
  s.products = lines
  return s
}
const plantYes = { plantOrAnimalMaterial: 'yes' }
const goodsRules = rules.filter(rule => rule.controlId).map(rule => rule.id)

export const scenarios = [
  { id: 'steel-parts-singapore', title: 'Steel fabricated parts to Singapore, every question answered',
    basis: 'Ordinary manufactured goods: only the requirements common to every export apply.',
    shipment: make({ lines: [line('7326.90', 'Steel brackets')] }), expect: {} },

  { id: 'crude-palm-oil-netherlands', title: 'Crude palm oil to the Netherlands',
    basis: 'HS 1511.10 is printed in the Second Schedule (MPOB export licence) and carries export duty; palm oil is a relevant product under the EU Deforestation Regulation; MAQIS controls agricultural produce.',
    shipment: make({ destination: 'Netherlands', category: 'Agriculture', screening: plantYes, lines: [line('1511.10', 'Crude palm oil in bulk', { plant: 'yes' })] }),
    expect: { 'MY-MPOB-PALM-OIL': A, 'MY-EXPORT-DUTY': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'DEST-EU-EUDR': A } },

  { id: 'medical-gloves-usa', title: 'Nitrile examination gloves to the United States',
    basis: 'HS 4015.12 needs the Malaysian Rubber Board glove export licence and the gloves are medical devices. They are not food, so FDA food rules do not apply.',
    shipment: make({ destination: 'United States', lines: [line('4015.12', 'Nitrile examination gloves')] }),
    expect: { 'MY-LGM-RUBBER': A, 'MY-MEDICAL-DEVICE': A } },

  { id: 'plywood-australia', title: 'Plywood to Australia on wooden pallets',
    basis: 'Heading 44.12 needs an MTIB export licence; solid-wood pallets fall under ISPM 15.',
    shipment: make({ destination: 'Australia', screening: { woodPackaging: 'yes' }, lines: [line('4412.33', 'Tropical hardwood plywood', { packageType: 'Pallet' })] }),
    expect: { 'MY-MTIB-TIMBER': A, 'MY-WOOD-PACKAGING-ISPM15': A } },

  { id: 'sawlogs-japan', title: 'Sawlogs to Japan, species not yet checked against CITES',
    basis: 'Heading 44.03 needs an export licence and carries 15% export duty; logs are plant material; a CITES listing depends on the species, which has not been answered.',
    shipment: make({ destination: 'Japan', category: 'Agriculture', screening: plantYes, lines: [line('4403.49', 'Tropical sawlogs', { plant: 'yes' })] }),
    expect: { 'MY-MTIB-TIMBER': A, 'MY-EXPORT-DUTY': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'MY-CITES-WILDLIFE': U } },

  { id: 'frozen-durian-china', title: 'Frozen durian to China with a health certificate requested',
    basis: 'HS 0811.90 above 3 kg needs a FAMA certificate of conformity and MAQIS inspection; food for China needs GACC registration; the buyer asked for a health certificate; the exporter confirmed it is not pineapple.',
    shipment: make({ destination: 'China', category: 'Food', screening: { ...plantYes, healthCertificateRequested: 'yes' }, lines: [line('0811.90', 'Frozen durian pulp', { plant: 'yes', controls: { pineapple: 'no' } })] }),
    expect: { 'MY-FAMA-FRESH-PRODUCE': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'DEST-CN-GACC-FOOD': A, 'MY-FOOD-HEALTH-CERTIFICATE': A } },

  { id: 'frozen-fruit-draft', title: 'Frozen fruit to China, saved as a draft with no screening answers',
    basis: 'The HS code alone settles FAMA, MAQIS and GACC. HS 0811.90 can also be frozen pineapple, and the strategic, dangerous-goods, packaging, halal and health-certificate questions are open, so those must be unknown, never cleared.',
    shipment: make({ destination: 'China', category: 'Food', screening: UNANSWERED, lines: [line('0811.90', 'Frozen fruit pulp', { plant: 'unknown', strategic: 'unknown' })] }),
    expect: { 'MY-FAMA-FRESH-PRODUCE': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'DEST-CN-GACC-FOOD': A, 'MY-LPNM-PINEAPPLE': U, 'MY-FOOD-HEALTH-CERTIFICATE': U, 'MY-HALAL-CLAIM': U, 'MY-STA-STRATEGIC-ITEMS': U, 'MY-DANGEROUS-GOODS-TRANSPORT': U, 'MY-WOOD-PACKAGING-ISPM15': U } },

  { id: 'frozen-tuna-spain', title: 'Frozen tuna to Spain',
    basis: 'HS chapter 3 needs a MAQIS export permit; the EU requires a Ministry of Health health certificate. Fish is not an EUDR or CBAM product.',
    shipment: make({ destination: 'Spain', category: 'Food', screening: { ...plantYes, healthCertificateRequested: 'yes' }, lines: [line('0303.42', 'Frozen yellowfin tuna', { plant: 'yes' })] }),
    expect: { 'MY-FISHERIES': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'MY-FOOD-HEALTH-CERTIFICATE': A } },

  { id: 'birds-nest-china', title: 'Edible bird\'s nest to China',
    basis: 'HS 0410 is an animal product: MAQIS export permit and veterinary health certificate; food for China needs GACC registration.',
    shipment: make({ destination: 'China', category: 'Food', screening: { ...plantYes, healthCertificateRequested: 'yes' }, lines: [line('0410.10', 'Cleaned edible bird\'s nest', { plant: 'yes' })] }),
    expect: { 'MY-DVS-ANIMAL-PRODUCTS': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'DEST-CN-GACC-FOOD': A, 'MY-FOOD-HEALTH-CERTIFICATE': A } },

  { id: 'rice-brunei-halal', title: 'Rice to Brunei, labelled halal',
    basis: 'HS 10.06 needs an export permit from the Director General of Padi and Rice Control and MAQIS inspection; a halal description needs a certificate.',
    shipment: make({ destination: 'Brunei', category: 'Food', screening: { ...plantYes, halalClaim: 'yes' }, lines: [line('1006.30', 'Milled rice', { plant: 'yes' })] }),
    expect: { 'MY-PADI-RICE': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'MY-HALAL-CLAIM': A } },

  { id: 'sugar-indonesia-atiga', title: 'Refined sugar to Indonesia with an ATIGA claim',
    basis: 'HS 17.01 needs a KPDN export licence; Indonesia is an ATIGA party, so the Form D claim needs proof of origin.',
    shipment: make({ destination: 'Indonesia', category: 'Food', originClaim: 'ATIGA', lines: [line('1701.99', 'Refined white sugar')] }),
    expect: { 'MY-CONTROLLED-SUPPLIES': A, 'MY-PREFERENTIAL-ORIGIN': A } },

  { id: 'black-pepper-germany', title: 'Black pepper to Germany',
    basis: 'Pepper is licensed and graded by the Malaysian Pepper Board and is plant produce under MAQIS. Heading 09.04 is not among the spices printed for the FAMA item, and pepper is not an EUDR commodity.',
    shipment: make({ destination: 'Germany', category: 'Agriculture', screening: plantYes, lines: [line('0904.11', 'Black pepper, whole', { plant: 'yes' })] }),
    expect: { 'MY-MPB-PEPPER': A, 'MY-MAQIS-PLANT-ANIMAL': A } },

  { id: 'fresh-ginger-singapore', title: 'Fresh ginger to Singapore',
    basis: 'HS 0910.11 is printed for the FAMA item (spices above 3 kg) and is plant produce under MAQIS.',
    shipment: make({ category: 'Agriculture', mode: 'Land', screening: plantYes, lines: [line('0910.11', 'Fresh ginger', { plant: 'yes' })] }),
    expect: { 'MY-FAMA-FRESH-PRODUCE': A, 'MY-MAQIS-PLANT-ANIMAL': A } },

  { id: 'biscuits-usa', title: 'Packaged biscuits to the United States',
    basis: 'Heading 19.05 is food: the facility must be FDA-registered and Prior Notice filed. No Malaysian licence attaches to biscuits.',
    shipment: make({ destination: 'United States', category: 'Food', lines: [line('1905.31', 'Sweet biscuits')] }),
    expect: { 'DEST-US-FDA-FOOD': A } },

  { id: 'leather-italy', title: 'Tanned bovine leather to Italy, animal-product question not answered',
    basis: 'Heading 41.04 is printed for the MAQIS hides and skins item, but whether an export permit or only inspection applies depends on the goods, so the engine must ask. Leather of cattle is a relevant product under the EU Deforestation Regulation.',
    shipment: make({ destination: 'Italy', lines: [line('4104.11', 'Full-grain bovine leather, wet-blue')] }),
    expect: { 'MY-DVS-ANIMAL-PRODUCTS': U, 'DEST-EU-EUDR': A } },

  { id: 'cocoa-beans-belgium', title: 'Cocoa beans to Belgium',
    basis: 'Cocoa beans are licensed and graded by the Malaysian Cocoa Board, are plant produce, and are a relevant product under the EU Deforestation Regulation.',
    shipment: make({ destination: 'Belgium', category: 'Agriculture', screening: plantYes, lines: [line('1801.00', 'Fermented dried cocoa beans', { plant: 'yes' })] }),
    expect: { 'MY-LKM-COCOA': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'DEST-EU-EUDR': A } },

  { id: 'canned-pineapple-uae', title: 'Canned pineapple to the United Arab Emirates, labelled halal',
    basis: 'HS 2008.20 is printed in the Second Schedule (Pineapple Industry Board export licence); a halal description needs a certificate.',
    shipment: make({ destination: 'United Arab Emirates', category: 'Food', screening: { halalClaim: 'yes' }, lines: [line('2008.20', 'Canned pineapple slices')] }),
    expect: { 'MY-LPNM-PINEAPPLE': A, 'MY-HALAL-CLAIM': A } },

  { id: 'acetone-thailand', title: 'Acetone in drums to Thailand',
    basis: 'HS 2914.11 is printed in the Second Schedule as a 1988 Convention precursor (Pharmaceutical Services export licence); it is a chemical and a flammable liquid.',
    shipment: make({ destination: 'Thailand', category: 'Chemicals', screening: { dangerousGoods: 'yes' }, lines: [line('2914.11', 'Acetone, technical grade', { packageType: 'Drum' })] }),
    expect: { 'MY-POISONS-DRUGS-PRECURSORS': A, 'MY-CHEMICALS-SCREENING': A, 'MY-DANGEROUS-GOODS-TRANSPORT': A } },

  { id: 'paraquat-vietnam', title: 'Paraquat herbicide to Vietnam',
    basis: 'Paraquat dichloride is a listed pesticide (Pesticides Board letter of approval); the exporter confirmed the line is a pesticide; it is a chemical and dangerous goods.',
    shipment: make({ destination: 'Vietnam', category: 'Chemicals', screening: { dangerousGoods: 'yes' }, lines: [line('3808.93', 'Paraquat dichloride herbicide', { controls: { pesticides: 'yes' }, packageType: 'Drum' })] }),
    expect: { 'MY-PESTICIDES': A, 'MY-CHEMICALS-SCREENING': A, 'MY-DANGEROUS-GOODS-TRANSPORT': A } },

  { id: 'hfc-refrigerant-india', title: 'HFC-134a refrigerant gas to India',
    basis: 'HS 2903.45 is printed in the Second Schedule (Department of Environment export licence). HFCs are licensed, not prohibited.',
    shipment: make({ destination: 'India', category: 'Chemicals', screening: { dangerousGoods: 'yes' }, lines: [line('2903.45', 'HFC-134a refrigerant in cylinders')] }),
    expect: { 'MY-ODS-HFC': A, 'MY-CHEMICALS-SCREENING': A, 'MY-DANGEROUS-GOODS-TRANSPORT': A } },

  { id: 'cfc-bangladesh', title: 'CFC-12 refrigerant to Bangladesh',
    basis: 'CFCs are in the First Schedule: export is absolutely prohibited. Bangladesh has no destination profile, so the import side needs manual review.',
    shipment: make({ destination: 'Bangladesh', category: 'Chemicals', screening: { dangerousGoods: 'yes' }, lines: [line('2903.77', 'CFC-12 refrigerant in cylinders')] }),
    expect: { 'MY-ABSOLUTE-PROHIBITION': A, 'MY-CHEMICALS-SCREENING': A, 'MY-DANGEROUS-GOODS-TRANSPORT': A, 'DEST-IMPORT-REQUIREMENTS': U } },

  { id: 'e-waste-japan', title: 'Electronic scrap to Japan for recovery',
    basis: 'Heading 85.49 is electrical and electronic waste: the Director General of Environmental Quality must approve in writing first.',
    shipment: make({ destination: 'Japan', category: 'Electronics', lines: [line('8549.21', 'Printed circuit board scrap')] }),
    expect: { 'MY-SCHEDULED-WASTE': A } },

  { id: 'used-laptops-nigeria', title: 'Used laptops to Nigeria',
    basis: 'Used computers are listed in the Third Schedule (DOE letter of approval), which the exporter confirmed; laptops contain lithium batteries; Nigeria has no destination profile.',
    shipment: make({ destination: 'Nigeria', category: 'Electronics', mode: 'Sea', screening: { dangerousGoods: 'yes' }, lines: [line('8471.30', 'Used laptop computers', { controls: { scheduled_waste: 'yes' } })] }),
    expect: { 'MY-SCHEDULED-WASTE': A, 'MY-DANGEROUS-GOODS-TRANSPORT': A, 'DEST-IMPORT-REQUIREMENTS': U } },

  { id: 'new-laptops-singapore', title: 'New laptops to Singapore, used-equipment question not answered',
    basis: 'Heading 84.71 is listed only for used computers, so the engine cannot tell from the code and must ask rather than clear the rule.',
    shipment: make({ category: 'Electronics', mode: 'Air', screening: { dangerousGoods: 'yes' }, lines: [line('8471.30', 'Laptop computers, new')] }),
    expect: { 'MY-SCHEDULED-WASTE': U, 'MY-DANGEROUS-GOODS-TRANSPORT': A } },

  { id: 'integrated-circuits-china', title: 'Integrated circuits to China, declared as possible strategic items',
    basis: 'The exporter declared the goods may be strategic items, so a Strategic Trade Act permit or a documented determination is needed.',
    shipment: make({ destination: 'China', category: 'Electronics', mode: 'Air', screening: { strategicGoods: 'yes' }, lines: [line('8542.31', 'Processor integrated circuits', { strategic: 'yes' })] }),
    expect: { 'MY-STA-STRATEGIC-ITEMS': A } },

  { id: 'machine-tool-unscreened', title: 'CNC machining centre to Vietnam, strategic screening not done',
    basis: 'Machine tools are commonly strategic items; with no screening answer the status is unknown, never cleared.',
    shipment: make({ destination: 'Vietnam', screening: { strategicGoods: 'unknown', endUserKnown: 'unknown' }, lines: [line('8457.10', 'Five-axis machining centre', { strategic: 'unknown' })] }),
    expect: { 'MY-STA-STRATEGIC-ITEMS': U } },

  { id: 'copper-scrap-china', title: 'Copper scrap to China',
    basis: 'HS 7404 is printed in the Second Schedule (MITI export licence) and carries 10% export duty.',
    shipment: make({ destination: 'China', lines: [line('7404.00', 'Copper wire scrap')] }),
    expect: { 'MY-MITI-SCRAP': A, 'MY-EXPORT-DUTY': A } },

  { id: 'tin-ore-china', title: 'Tin ore concentrate to China',
    basis: 'Chapter 26 ores need an export licence from the natural resources ministry.',
    shipment: make({ destination: 'China', lines: [line('2609.00', 'Tin ore concentrate', { packageType: 'Bag' })] }),
    expect: { 'MY-MINERALS-SAND': A } },

  { id: 'silica-sand-singapore', title: 'Silica sand to Singapore',
    basis: 'Natural sands (25.05) need an export licence.',
    shipment: make({ lines: [line('2505.10', 'Silica sand', { packageType: 'Bag' })] }),
    expect: { 'MY-MINERALS-SAND': A } },

  { id: 'cement-bangladesh', title: 'Portland cement to Bangladesh',
    basis: 'HS 2523.29 needs a KPDN export licence. Cement is expressly excluded from the chapter 25 minerals item. CBAM applies only to the EU.',
    shipment: make({ destination: 'Bangladesh', lines: [line('2523.29', 'Ordinary Portland cement', { packageType: 'Bag' })] }),
    expect: { 'MY-CONTROLLED-SUPPLIES': A, 'DEST-IMPORT-REQUIREMENTS': U } },

  { id: 'steel-coil-germany', title: 'Hot-rolled steel coil to Germany',
    basis: 'Heading 72.08 is a CBAM good: the EU declarant needs embedded-emissions data. No Malaysian export licence attaches to new steel.',
    shipment: make({ destination: 'Germany', lines: [line('7208.39', 'Hot-rolled steel coil', { packageType: 'Roll' })] }),
    expect: { 'DEST-EU-CBAM': A } },

  { id: 'furniture-usa-coo', title: 'Wooden furniture to the United States with a non-preferential certificate of origin',
    basis: 'Wooden furniture (chapter 94) is exempt from the MTIB permit; the buyer asked for a non-preferential certificate of origin.',
    shipment: make({ destination: 'United States', originClaim: NON_PREFERENTIAL, lines: [line('9403.60', 'Rubberwood dining tables')] }),
    expect: { 'MY-NON-PREFERENTIAL-ORIGIN': A } },

  { id: 'furniture-netherlands', title: 'Wooden furniture to the Netherlands',
    basis: 'Wooden furniture is in Annex I of the EU Deforestation Regulation only when made of wood, so the heading is an indicator and the outcome must be unknown until confirmed.',
    shipment: make({ destination: 'Netherlands', lines: [line('9403.60', 'Rubberwood dining tables')] }),
    expect: { 'DEST-EU-EUDR': U } },

  { id: 'televisions-japan-rcep', title: 'New televisions to Japan with an RCEP claim',
    basis: 'Japan is an RCEP party, so the claim needs proof of origin. The exporter confirmed the sets are not used equipment.',
    shipment: make({ destination: 'Japan', category: 'Electronics', originClaim: 'RCEP', lines: [line('8528.72', 'LED television sets', { controls: { scheduled_waste: 'no' } })] }),
    expect: { 'MY-PREFERENTIAL-ORIGIN': A } },

  { id: 'atiga-claim-japan', title: 'ATIGA claimed for a shipment to Japan',
    basis: 'Japan is not an ATIGA party, so the claim cannot be supported as entered: unknown, for manual review.',
    shipment: make({ destination: 'Japan', originClaim: 'ATIGA', lines: [line('7326.90', 'Steel brackets')] }),
    expect: { 'MY-PREFERENTIAL-ORIGIN': U } },

  { id: 'any-goods-israel', title: 'Ordinary goods to Israel',
    basis: 'Second Schedule item 15: all goods to Israel need a MITI export licence. No destination profile exists.',
    shipment: make({ destination: 'Israel', lines: [line('7326.90', 'Steel brackets')] }),
    expect: { 'MY-ISRAEL-EXPORT-LICENCE': A, 'DEST-IMPORT-REQUIREMENTS': U } },

  { id: 'free-zone-export', title: 'Electronics exported from a free zone',
    basis: 'Goods leaving a free zone move on the free-zone form, so the special-procedure rule applies.',
    shipment: make({ category: 'Electronics', procedure: 'free_zone', lines: [line('8534.00', 'Printed circuit boards, bare')] }),
    expect: { 'MY-SPECIAL-PROCEDURE': A } },

  { id: 'medicine-myanmar', title: 'Paracetamol tablets to Myanmar',
    basis: 'Heading 30.04 is a medicine: NPRA registration, including the export-only route. Myanmar has no destination profile.',
    shipment: make({ destination: 'Myanmar', lines: [line('3004.90', 'Paracetamol 500 mg tablets')] }),
    expect: { 'MY-NPRA-PHARMA-COSMETICS': A, 'DEST-IMPORT-REQUIREMENTS': U } },

  { id: 'cosmetics-saudi-halal', title: 'Skincare products to Saudi Arabia, labelled halal, product type not confirmed',
    basis: 'Heading 33.04 is usually a cosmetic but the exporter has not confirmed it, so the NPRA rule is unknown; a halal description needs a certificate.',
    shipment: make({ destination: 'Saudi Arabia', screening: { halalClaim: 'yes' }, lines: [line('3304.99', 'Facial moisturiser')] }),
    expect: { 'MY-NPRA-PHARMA-COSMETICS': U, 'MY-HALAL-CLAIM': A } },

  { id: 'whisky-re-export-thailand', title: 'Imported whisky re-exported to Thailand',
    basis: 'Heading 22.08 is excisable; a re-export is a special customs procedure.',
    shipment: make({ destination: 'Thailand', category: 'Food', procedure: 're_export', lines: [line('2208.30', 'Blended Scotch whisky', { origin: 'United Kingdom' })] }),
    expect: { 'MY-EXCISE-GOODS': A, 'MY-SPECIAL-PROCEDURE': A } },

  { id: 'x-ray-indonesia', title: 'Medical X-ray apparatus to Indonesia',
    basis: 'Heading 90.22 needs the Atomic Energy Department\'s letter of approval; the exporter confirmed it is a medical device.',
    shipment: make({ destination: 'Indonesia', lines: [line('9022.14', 'Digital radiography system', { controls: { medical_device: 'yes' }, packageType: 'Crate' })] }),
    expect: { 'MY-RADIOACTIVE-NUCLEAR': A, 'MY-MEDICAL-DEVICE': A } },

  { id: 'firearm-parts-philippines', title: 'Firearm parts to the Philippines',
    basis: 'Heading 93.05 needs a police export licence; military items are also strategic items, which the exporter declared.',
    shipment: make({ destination: 'Philippines', screening: { strategicGoods: 'yes' }, lines: [line('9305.20', 'Shotgun barrels', { strategic: 'yes' })] }),
    expect: { 'MY-ARMS-EXPLOSIVES': A, 'MY-STA-STRATEGIC-ITEMS': A } },

  { id: 'rough-diamonds-uae', title: 'Rough diamonds to the United Arab Emirates',
    basis: 'HS 7102.31 needs a Kimberley Process Certificate from MITI.',
    shipment: make({ destination: 'United Arab Emirates', mode: 'Air', lines: [line('7102.31', 'Rough diamonds, non-industrial', { packageType: 'Box' })] }),
    expect: { 'MY-KIMBERLEY-DIAMONDS': A } },

  { id: 'agarwood-uae', title: 'Agarwood chips to the United Arab Emirates',
    basis: 'Aquilaria is CITES-listed, which the exporter confirmed; chapter 12 plant material falls under MAQIS.',
    shipment: make({ destination: 'United Arab Emirates', category: 'Agriculture', mode: 'Air', screening: plantYes, lines: [line('1211.90', 'Agarwood (Aquilaria) chips', { plant: 'yes', controls: { wildlife_cites: 'yes' } })] }),
    expect: { 'MY-CITES-WILDLIFE': A, 'MY-MAQIS-PLANT-ANIMAL': A } },

  { id: 'lithium-batteries-air', title: 'Lithium-ion batteries by air to Hong Kong, declared as not dangerous goods',
    basis: 'HS 8507.60 is always dangerous goods for transport. The engine must not accept the exporter\'s "no".',
    shipment: make({ destination: 'Hong Kong', category: 'Electronics', mode: 'Air', lines: [line('8507.60', 'Lithium-ion battery packs')] }),
    expect: { 'MY-DANGEROUS-GOODS-TRANSPORT': A } },

  { id: 'kenaf-fibre-china', title: 'Kenaf fibre to China',
    basis: 'Kenaf needs a National Kenaf and Tobacco Board licence to export; heading 53.03 also covers jute, so the exporter\'s confirmation decides.',
    shipment: make({ destination: 'China', lines: [line('5303.10', 'Raw kenaf fibre', { controls: { tobacco_kenaf: 'yes' }, packageType: 'Bale' })] }),
    expect: { 'MY-LKTN-TOBACCO-KENAF': A } },

  { id: 'live-cattle-brunei', title: 'Live cattle to Brunei',
    basis: 'Heading 01.02 needs a MAQIS export permit and veterinary certification, and carries 5% export duty.',
    shipment: make({ destination: 'Brunei', category: 'Agriculture', mode: 'Land', screening: plantYes, lines: [line('0102.29', 'Live cattle', { plant: 'yes', packageType: 'Other' })] }),
    expect: { 'MY-DVS-ANIMAL-PRODUCTS': A, 'MY-MAQIS-PLANT-ANIMAL': A, 'MY-EXPORT-DUTY': A } },

  { id: 'general-goods-iran', title: 'Ordinary goods to Iran',
    basis: 'No goods licence attaches, but Iran has no destination profile and needs heightened end-user screening (which applies to every export anyway).',
    shipment: make({ destination: 'Iran', lines: [line('7326.90', 'Steel brackets')] }),
    expect: { 'DEST-IMPORT-REQUIREMENTS': U } },

  { id: 'rubber-declared-not-rubber', title: 'Technically specified rubber to China, declared by the exporter as not rubber',
    basis: 'Heading 40.01 is specific to natural rubber. An exporter\'s "no" that contradicts it must go to a reviewer, not clear the rule.',
    shipment: make({ destination: 'China', lines: [line('4001.22', 'SMR 20 rubber', { controls: { rubber: 'no' }, packageType: 'Pallet' })] }),
    expect: { 'MY-LGM-RUBBER': U } },

  { id: 'no-hs-code-draft', title: 'Draft with no HS code and no screening answers',
    basis: 'Nothing can be inferred without a tariff code. Every regime identified by code must be unknown; none may be cleared.',
    shipment: make({ screening: UNANSWERED, lines: [line('', 'Goods to be classified', { plant: 'unknown', strategic: 'unknown' })] }),
    expect: { ...Object.fromEntries(goodsRules.map(id => [id, U])), 'MY-EXPORT-DUTY': U, 'MY-ABSOLUTE-PROHIBITION': U, 'MY-CHEMICALS-SCREENING': U, 'MY-MAQIS-PLANT-ANIMAL': U, 'MY-STA-STRATEGIC-ITEMS': U,
      'MY-DANGEROUS-GOODS-TRANSPORT': U, 'MY-WOOD-PACKAGING-ISPM15': U, 'MY-FOOD-HEALTH-CERTIFICATE': U, 'MY-HALAL-CLAIM': U } }
]

/** The expected outcome for every rule in the ruleset: the baseline with the scenario's differences applied. */
export function expectedFor(scenario) {
  for (const id of Object.keys(scenario.expect)) if (!(id in BASELINE)) throw new Error(`Scenario ${scenario.id} names an unknown rule: ${id}`)
  return { ...BASELINE, ...scenario.expect }
}
