// Reference data shared by the browser and the server.
// Everything here is deterministic configuration, not regulatory advice.

export const ORIGIN_COUNTRY = 'Malaysia'

// Destinations with a coverage tier. "reviewed" was checked against the destination's customs authority;
// "handoff" profiles tell the exporter what the buyer will ask for and must be confirmed with the importer or a broker.
// Any other country can still be recorded, but the rules engine flags it as "unsupported: manual review required".
const EU_NOTE = 'EU member state: the importer lodges the customs declaration and needs an EORI number. Check the EU Deforestation Regulation (from 30 December 2026), CBAM, REACH and product-safety rules for these goods; TradeGrid raises separate rules where the HS code points to them.'
export const EU_MEMBERS = ['Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany', 'Greece', 'Hungary', 'Ireland', 'Italy', 'Latvia', 'Lithuania', 'Luxembourg', 'Malta', 'Netherlands', 'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden']
export const DESTINATION_COVERAGE = {
  Singapore: { tier: 'reviewed', note: 'Import permit via TradeNet by the Singapore importer or Declaring Agent, who needs a UEN and an activated Customs Account. Reviewed against Singapore Customs guidance.' },
  Thailand: { tier: 'handoff', note: 'The Thai importer declares through Thai e-Customs with a registered digital certificate. Confirm product-specific import licences with the importer or a licensed broker.' },
  Indonesia: { tier: 'handoff', note: 'The Indonesian importer needs a NIB that serves as importer ID (API-U or API-P) and files through INSW. Product-specific SNI certification may apply. Halal certification for imported food and beverages becomes mandatory on 18 October 2028.' },
  Vietnam: { tier: 'handoff', note: 'The Vietnamese importer files an e-declaration in VNACCS/VCIS under its tax code. Confirm specialised inspections with the importer or a licensed broker.' },
  Philippines: { tier: 'handoff', note: 'The Philippine importer must hold Bureau of Customs accreditation (Accounts Management Office). Confirm product permits with the importer or a licensed broker.' },
  Brunei: { tier: 'handoff', note: 'ASEAN member. Confirm import permit and halal requirements for food with the importer.' },
  Cambodia: { tier: 'handoff', note: 'ASEAN member. Confirm the import declaration and any product licence with the importer or broker.' },
  Laos: { tier: 'handoff', note: 'ASEAN member. Confirm the import declaration and any product licence with the importer or broker.' },
  China: { tier: 'handoff', note: 'Food manufacturers must be registered with GACC (Decree 280 replaced Decree 248 from 1 June 2026) before shipping. Fresh durian and edible bird\'s nest move only under bilateral protocols from approved facilities.' },
  'Hong Kong': { tier: 'handoff', note: 'The importer lodges an import declaration within 14 days of import. Confirm food importer registration with the buyer.' },
  Japan: { tier: 'handoff', note: 'For food, the importer files an import notification under the Food Sanitation Act at an MHLW quarantine station and will ask for ingredients, process details and certificates.' },
  'Korea (South)': { tier: 'handoff', note: 'For food, the overseas manufacturing facility must be registered with MFDS before the import declaration (valid two years).' },
  Taiwan: { tier: 'handoff', note: 'For food, the importer applies for TFDA import inspection. Confirm product registration needs with the buyer.' },
  India: { tier: 'handoff', note: 'Products under a BIS Quality Control Order need a BIS licence held by the foreign manufacturer. For preferential claims the importer must hold origin information under CAROTAR 2020.' },
  Australia: { tier: 'handoff', note: 'Import conditions are set in BICON. Solid-wood packaging must be ISPM 15 marked and a packing declaration is expected. For timber and wood products the importer must do illegal-logging due diligence and will ask for species, harvest origin and legality evidence.' },
  'New Zealand': { tier: 'handoff', note: 'Biosecurity conditions apply to plant and animal products and to wood packaging. Confirm the import health standard with the importer.' },
  'United States': { tier: 'handoff', note: 'The importer files the entry and, for ocean cargo, the Importer Security Filing at least 24 hours before lading. Food needs FDA facility registration and Prior Notice. US duties on Malaysian goods changed several times in 2026: the importer must confirm the current rate. Expect forced-labour supply-chain questions.' },
  'United Kingdom': { tier: 'handoff', note: 'The importer declares in the Customs Declaration Service and needs a GB EORI. CPTPP preference is available with a certification of origin.' },
  'United Arab Emirates': { tier: 'handoff', note: 'Food needs a halal certificate from a body registered with MoIAT, product registration and Arabic labelling. Confirm with the importer.' },
  'Saudi Arabia': { tier: 'handoff', note: 'Regulated products need SABER product and shipment certificates requested by the importer. Food goes through SFDA with a halal certificate from an SFDA-recognised body.' },
  ...Object.fromEntries(EU_MEMBERS.map(country => [country, { tier: 'handoff', note: EU_NOTE }]))
}
export const SUPPORTED_DESTINATIONS = Object.keys(DESTINATION_COVERAGE)
export const ASEAN_MEMBERS = ['Brunei', 'Cambodia', 'Indonesia', 'Laos', 'Malaysia', 'Myanmar', 'Philippines', 'Singapore', 'Thailand', 'Vietnam']

// ISO 3166 short names (English). Used for validation of destination and party countries.
export const COUNTRIES = ['Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Antigua and Barbuda', 'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaijan', 'Bahamas', 'Bahrain', 'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize', 'Benin', 'Bhutan', 'Bolivia', 'Bosnia and Herzegovina', 'Botswana', 'Brazil', 'Brunei', 'Bulgaria', 'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cambodia', 'Cameroon', 'Canada', 'Central African Republic', 'Chad', 'Chile', 'China', 'Colombia', 'Comoros', 'Congo', 'Congo (Democratic Republic)', 'Costa Rica', "Côte d'Ivoire", 'Croatia', 'Cuba', 'Cyprus', 'Czechia', 'Denmark', 'Djibouti', 'Dominica', 'Dominican Republic', 'Ecuador', 'Egypt', 'El Salvador', 'Equatorial Guinea', 'Eritrea', 'Estonia', 'Eswatini', 'Ethiopia', 'Fiji', 'Finland', 'France', 'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana', 'Greece', 'Grenada', 'Guatemala', 'Guinea', 'Guinea-Bissau', 'Guyana', 'Haiti', 'Honduras', 'Hong Kong', 'Hungary', 'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy', 'Jamaica', 'Japan', 'Jordan', 'Kazakhstan', 'Kenya', 'Kiribati', 'Korea (North)', 'Korea (South)', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon', 'Lesotho', 'Liberia', 'Libya', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Macao', 'Madagascar', 'Malawi', 'Malaysia', 'Maldives', 'Mali', 'Malta', 'Marshall Islands', 'Mauritania', 'Mauritius', 'Mexico', 'Micronesia', 'Moldova', 'Monaco', 'Mongolia', 'Montenegro', 'Morocco', 'Mozambique', 'Myanmar', 'Namibia', 'Nauru', 'Nepal', 'Netherlands', 'New Zealand', 'Nicaragua', 'Niger', 'Nigeria', 'North Macedonia', 'Norway', 'Oman', 'Pakistan', 'Palau', 'Palestine', 'Panama', 'Papua New Guinea', 'Paraguay', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania', 'Russia', 'Rwanda', 'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines', 'Samoa', 'San Marino', 'Sao Tome and Principe', 'Saudi Arabia', 'Senegal', 'Serbia', 'Seychelles', 'Sierra Leone', 'Singapore', 'Slovakia', 'Slovenia', 'Solomon Islands', 'Somalia', 'South Africa', 'South Sudan', 'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Sweden', 'Switzerland', 'Syria', 'Taiwan', 'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo', 'Tonga', 'Trinidad and Tobago', 'Tunisia', 'Türkiye', 'Turkmenistan', 'Tuvalu', 'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'United States', 'Uruguay', 'Uzbekistan', 'Vanuatu', 'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe']

export const CURRENCIES = ['MYR', 'USD', 'SGD', 'THB', 'IDR', 'VND', 'PHP', 'EUR', 'GBP', 'AUD', 'JPY', 'CNY']
export const TRANSPORT_MODES = ['Air', 'Sea', 'Land', 'Courier']

// ICC Incoterms® 2020. FAS, FOB, CFR and CIF are defined for sea and inland waterway transport only;
// the other seven rules apply to any mode. Source: ICC, Incoterms® 2020 (https://iccwbo.org/business-solutions/incoterms-rules/incoterms-2020/).
export const INCOTERMS = {
  EXW: { label: 'Ex Works', modes: ['Air', 'Sea', 'Land', 'Courier'] },
  FCA: { label: 'Free Carrier', modes: ['Air', 'Sea', 'Land', 'Courier'] },
  CPT: { label: 'Carriage Paid To', modes: ['Air', 'Sea', 'Land', 'Courier'] },
  CIP: { label: 'Carriage and Insurance Paid To', modes: ['Air', 'Sea', 'Land', 'Courier'] },
  DAP: { label: 'Delivered at Place', modes: ['Air', 'Sea', 'Land', 'Courier'] },
  DPU: { label: 'Delivered at Place Unloaded', modes: ['Air', 'Sea', 'Land', 'Courier'] },
  DDP: { label: 'Delivered Duty Paid', modes: ['Air', 'Sea', 'Land', 'Courier'] },
  FAS: { label: 'Free Alongside Ship', modes: ['Sea'] },
  FOB: { label: 'Free on Board', modes: ['Sea'] },
  CFR: { label: 'Cost and Freight', modes: ['Sea'] },
  CIF: { label: 'Cost, Insurance and Freight', modes: ['Sea'] }
}
export const INCOTERM_CODES = Object.keys(INCOTERMS)
export const incotermAllowsMode = (incoterm, mode) => Boolean(INCOTERMS[incoterm]?.modes.includes(mode))

export const PRODUCT_CATEGORIES = ['General', 'Food', 'Agriculture', 'Electronics', 'Textiles', 'Chemicals']
export const UNITS = ['pieces', 'sets', 'pairs', 'boxes', 'cartons', 'kg', 'g', 'litres', 'metres', 'square metres', 'cubic metres', 'tonnes', 'dozens', 'rolls', 'bags', 'drums', 'pallets']
export const PACKAGE_TYPES = ['Carton', 'Box', 'Crate', 'Pallet', 'Drum', 'Bag', 'Bale', 'Roll', 'Bundle', 'Container', 'Other']
export const ZERO_VALUE_REASONS = {
  sample: 'Commercial sample with no commercial value',
  warranty_replacement: 'Warranty or replacement goods',
  return: 'Returned goods',
  free_of_charge: 'Free-of-charge goods (promotional or gift)'
}

export { ORIGIN_CLAIM_CODES, ORIGIN_CLAIM_LABELS, isPreferentialClaim, NON_PREFERENTIAL } from './fta.js'

// How the goods leave Malaysia. Decides which customs declaration form the K2 rule asks for.
export const EXPORT_PROCEDURES = {
  standard: { label: 'Standard export from the principal customs area', form: 'Customs Form No. 2 (K2)' },
  free_zone: { label: 'Export from a free zone (free industrial or free commercial zone)', form: 'Free Zone Form ZB No. 1 for goods going straight overseas, or Customs Form No. 8 (K8) where they cross the principal customs area on the way out' },
  lmw: { label: 'Export from a licensed manufacturing warehouse (LMW)', form: 'Customs Form No. 2 (K2) under the LMW licence conditions (confirm with the controlling customs station)' },
  re_export: { label: 'Re-export of imported goods (including drawback or temporary import)', form: 'Customs Form No. 2 (K2) with reference to the import declaration' },
  transhipment: { label: 'Transhipment or transit through Malaysia', form: 'Customs Form No. 8 (K8), or Free Zone Form ZB No. 1 for transhipment inside a free zone' }
}
export const EXPORT_PROCEDURE_CODES = Object.keys(EXPORT_PROCEDURES)

// Three-way screening answers used by the rules engine.
export const SCREENING_ANSWERS = ['unknown', 'yes', 'no']

export const SHIPMENT_STATUSES = ['draft', 'ready_for_review', 'changes_requested', 'approved', 'archived']
export const SHIPMENT_STATUS_LABELS = {
  draft: 'Draft',
  ready_for_review: 'Ready for internal review',
  changes_requested: 'Changes requested',
  approved: 'Document package approved',
  archived: 'Archived'
}

export const EVIDENCE_STATUSES = ['not_assessed', 'information_missing', 'action_required', 'evidence_uploaded', 'pending_review', 'verified', 'rejected', 'not_applicable']
export const EVIDENCE_STATUS_LABELS = {
  not_assessed: 'Not assessed',
  information_missing: 'Information missing',
  action_required: 'Action required',
  evidence_uploaded: 'Evidence uploaded',
  pending_review: 'Pending review',
  verified: 'Verified by reviewer',
  rejected: 'Rejected by reviewer',
  not_applicable: 'Not applicable'
}
// What the submitting user reports about the external world. Never presented as government verification.
export const REPORTED_STATES = ['not_started', 'in_progress', 'filed', 'issued', 'accepted', 'not_required']
export const REPORTED_STATE_LABELS = {
  not_started: 'Not started',
  in_progress: 'In progress / applied',
  filed: 'Filed (user-reported)',
  issued: 'Issued (user-reported)',
  accepted: 'Accepted by authority (user-reported)',
  not_required: 'Not required (user-reported)'
}

export const ROLES = ['admin', 'operations', 'reviewer', 'readonly']
export const ROLE_LABELS = { admin: 'Administrator', operations: 'Export operations', reviewer: 'Reviewer / manager', readonly: 'Read-only' }

export const DOCUMENT_TYPES = ['commercial-invoice', 'packing-list', 'shipment-summary']
export const DOCUMENT_TYPE_LABELS = { 'commercial-invoice': 'Commercial invoice', 'packing-list': 'Packing list', 'shipment-summary': 'Shipment summary' }

export const LIMITS = {
  text: 1000,
  shortText: 200,
  products: 50,
  charges: 20,
  quantity: 1e9,
  price: 1e9,
  weight: 1e9,
  packages: 1e9,
  lineValue: 1e12,
  uploadBytes: 5 * 1024 * 1024,
  jsonBytes: 512 * 1024
}
