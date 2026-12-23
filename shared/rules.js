// Deterministic, versioned rules engine. No UI, no AI, no network.
// Each rule answers: does it apply to this shipment ("applies" | "not_applicable" | "unknown"), why,
// and which inputs are missing. "unknown" never counts as a pass.
//
// Layout: sources.js holds the legal register, controls.js the goods-control regimes and HS indicators,
// fta.js the trade agreements, rule-logic.js the pure evaluators. This file binds them into rules.
import { DESTINATION_COVERAGE, EU_MEMBERS } from './reference.js'
import { hsCodeSyntaxOk, completenessIssues, normalizeHsCode } from './shipment.js'
import { regulationSources, sourceById } from './sources.js'
import { CONTROLS, HS_INDICATORS, hsControlHints, indicator } from './controls.js'
import { matchProhibitionOrder, describeOrderHit } from './prohibition-match.js'
import { AGREEMENTS } from './fta.js'
import {
  APPLIES, UNKNOWN, NOT_APPLICABLE, evaluateControl, evaluateAbsoluteProhibition, evaluateDestinationLicence, evaluateDeclaration, evaluateSpecialProcedure, evaluateProhibitedScreening, evaluateExportDuty,
  evaluateStrategic, evaluateEndUserScreening, evaluatePlantAnimal, evaluateFoodQuestion, evaluateDangerousGoods, evaluateWoodPackaging,
  evaluateTransportDocument, evaluatePreferentialOrigin, evaluateNonPreferentialOrigin, evaluateDestination, evaluateDestinationGoods, evaluateDestinationFood
} from './rule-logic.js'

export { regulationSources }

export const RULESET_VERSION = 'MY-EXPORT-2026.12.2'
export const RULESET_REVIEWED = '2026-12-23'
export const RULESET_NOTES = 'Malaysian export-side requirements across customs, strategic trade, commodity boards, quarantine, health products, environment, transport, origin and finance, with importer-handoff rules for the main destination regimes. Each source in the legal register states how it was checked: read in the official instrument, confirmed through a secondary source, or not independently verified. The schedules of the Customs (Prohibition of Exports) Order 2023 are held as data and matched by tariff code. Licensing regimes are identified from HS-code indicators and the exporter\'s answers; they are prompts to confirm with the responsible authority, not legal determinations.'

export const PREVIOUS_RULESETS = [
  { version: 'MY-EXPORT-2026.12.1', reviewed: '2026-12-23', notes: 'Same 55 rules and 62 sources. Replaced by a correction: the destination import rule showed the Singapore Customs import-permit page as its legal basis for every destination; it is now cited only for shipments to Singapore. No requirement changed whether it applies.' },
  { version: 'MY-EXPORT-2026.10.1', reviewed: '2026-10-27', notes: 'Ten rules covering the export declaration, prohibited-goods screening, strategic trade, ATIGA origin, MAQIS and Singapore import handoff. Replaced by the full legal register with commodity, health, environment, transport, finance and destination rules.' },
  { version: 'MY-EXPORT-2026.07.2', reviewed: '2026-07-15', notes: 'Prototype checklist of nine fixed items. Replaced by three-way applicability rules and per-rule evidence records.' }
]

// Destinations where end-user and sanctions screening needs particular care. Text is shown as a hint on the screening rule.
const STA_ORDER = 'the Strategic Trade (Restricted End-Users and Prohibited End-Users) Order 2010'
const PROHIBITED_NOTE = `persons and entities on the United Nations Security Council lists for this country are prohibited end-users under ${STA_ORDER}: no strategic item may be exported to them. United Nations measures also restrict other goods. Check the current lists before any shipment.`
const RESTRICTED_NOTE = `a restricted end-user entry under ${STA_ORDER}: a strategic item needs a special permit. Check the current Order and the United Nations Security Council measures.`
const RESTRICTED_SECONDARY_NOTE = `reported as a restricted end-user entry under ${STA_ORDER} (from MITI excerpts; the Schedule itself was not read). Check the current Order before any shipment.`
const UN_NOTE = 'subject to United Nations Security Council sanctions measures according to general knowledge that was not re-verified for this ruleset. Check the current resolutions and the Ministry of Home Affairs list before any shipment.'
const REEXPORT_NOTE = 'not sanctioned under Malaysian law, but goods that contain foreign-origin parts, software or technology may be barred from this destination by the supplier\'s re-export licence terms. Check supplier conditions and the end-use.'
const ISRAEL_NOTE = 'every export to Israel needs an export licence from MITI, and Bank Negara Malaysia prohibits dealings with Israeli parties unless the trade is licensed under the Customs Act 1967.'
export const HEIGHTENED_SCREENING = {
  'Korea (North)': PROHIBITED_NOTE, Iran: PROHIBITED_NOTE, Sudan: RESTRICTED_NOTE, Libya: RESTRICTED_NOTE,
  'Congo (Democratic Republic)': RESTRICTED_SECONDARY_NOTE, Eritrea: RESTRICTED_SECONDARY_NOTE,
  Somalia: UN_NOTE, 'South Sudan': UN_NOTE, 'Central African Republic': UN_NOTE, Yemen: UN_NOTE, Iraq: UN_NOTE, Lebanon: UN_NOTE, Afghanistan: UN_NOTE, Haiti: UN_NOTE,
  Russia: REEXPORT_NOTE, Belarus: REEXPORT_NOTE, Israel: ISRAEL_NOTE
}

const L = RULESET_REVIEWED
const LIMIT_INDICATOR = 'TradeGrid identifies this regime from the HS code and the exporter\'s answer. An HS code is an indicator, not a legal determination: whether a particular product is licensable depends on its description, and from Sabah or Sarawak the issuing authority differs. Confirm with the agency.'
const permit = (label, referenceLabel = 'Licence / permit number', expiry = true) => ({ kind: 'external_permit', label, referenceLabel, expiry })
const handoff = (label, referenceLabel = 'Importer reference (if provided)') => ({ kind: 'handoff', label, referenceLabel, expiry: false })
const advisory = label => ({ kind: 'advisory', label, referenceLabel: '', expiry: false })

/** A licensing regime that attaches to a kind of goods, driven by a goods control in controls.js. */
const goods = ({ id, controlId, title, scope, severity = 'critical', category, sourceId, relatedSourceIds = [], evidence, notes, limitations = LIMIT_INDICATOR, applies, subject, effective = null }) => ({
  id, title, jurisdiction: 'Malaysia', scope, severity, category, controlId,
  requiredInputs: ['products[].hsCode', `products[].screening.controls.${controlId}`],
  evidence, sourceId, relatedSourceIds, effective, lastReviewed: L, notes, limitations,
  evaluate: shipment => evaluateControl(shipment, controlId, { applies, subject })
})

/**
 * Rule shape:
 * id, title, jurisdiction, scope, severity ('critical'|'high'|'medium'|'info'), category, requiredInputs (field paths),
 * evidence: { kind: 'internal'|'screening'|'external_filing'|'external_permit'|'handoff'|'review'|'advisory', label, referenceLabel, expiry },
 * sourceId (primary legal basis), relatedSourceIds, effective, lastReviewed, notes, limitations,
 * evaluate(shipment) → { applicability, reason, missing, hints }
 * Rules whose evidence kind is 'advisory' describe continuing obligations: they are shown but never block review or approval.
 */
export const rules = [
  // ================= customs =================
  {
    id: 'MY-COMMERCIAL-DOCUMENTS', title: 'Commercial invoice and packing list prepared internally', jurisdiction: 'Malaysia', scope: 'All exports', category: 'customs',
    severity: 'high', requiredInputs: ['exporter', 'buyer', 'products', 'shipment.currency', 'shipment.incoterm'],
    evidence: { kind: 'internal', label: 'Finalised commercial invoice and packing list from this workspace', referenceLabel: 'Document version', expiry: false },
    sourceId: 'matrade-docs', relatedSourceIds: ['icc-incoterms'], effective: null, lastReviewed: L,
    notes: 'The commercial invoice and packing list are prepared from the stored shipment record and must be finalised at the current shipment revision. Status is derived automatically from the Documents tab; it cannot be marked verified by hand.',
    limitations: 'Internal preparation only. These documents are not customs declarations or certificates.',
    evaluate: () => APPLIES('Every export shipment needs an itemised commercial invoice and a packing list for the carrier, the buyer and the customs declaration.')
  },
  {
    id: 'MY-HS-CLASSIFICATION', title: 'HS code supplied and confirmed for every product line', jurisdiction: 'Malaysia', scope: 'All exports', category: 'customs',
    severity: 'high', requiredInputs: ['products[].hsCode', 'products[].screening.hsConfirmed'],
    evidence: { kind: 'screening', label: 'Classification confirmed by the exporter (customs ruling or agent advice recommended)', referenceLabel: 'Customs ruling / agent reference (optional)', expiry: false },
    sourceId: 'customs-export', relatedSourceIds: ['customs-ruling'], effective: null, lastReviewed: L,
    notes: 'TradeGrid checks HS code syntax only (6 to 10 digits). Authoritative classification is the responsibility of the exporter, a licensed customs agent or Royal Malaysian Customs; a binding customs ruling can be requested in advance. Malaysian tariff lines are 10 digits under the Customs Duties Order. Almost every other rule in this ruleset depends on the code being right.',
    limitations: 'No automatic classification. A syntactically valid code is not a verified classification.',
    evaluate: shipment => {
      const products = shipment.products || []
      if (!products.length) return UNKNOWN('No product lines have been entered yet.', ['products'])
      const missing = products.map((p, i) => (!hsCodeSyntaxOk(p.hsCode) ? `products[${i}].hsCode` : null)).filter(Boolean)
      return APPLIES('The export declaration, origin claims and every licensing check depend on the HS classification of each line.', missing)
    }
  },
  {
    id: 'MY-CUSTOMS-K2-DECLARATION', title: 'Export declaration (Customs Form No. 2) lodged before export', jurisdiction: 'Malaysia', scope: 'All exports from Malaysia', category: 'customs',
    severity: 'critical', requiredInputs: ['exporter.registrationNumber', 'products[].hsCode', 'shipment.departurePoint', 'shipment.exportProcedure'],
    evidence: { kind: 'external_filing', label: 'Export declaration submitted by the exporter or appointed customs agent and accepted in the Customs system', referenceLabel: 'Declaration / registration number', expiry: false },
    sourceId: 'customs-export', relatedSourceIds: ['customs-records', 'customs-free-zones'], effective: null, lastReviewed: L,
    notes: 'Section 80 of the Customs Act 1967 requires the exporter, personally or through an approved customs agent, to declare the goods before export in the form set by the Director General, with a full and true account including value and destination. Standard exports use Customs Form No. 2 (K2), lodged electronically. Where a licence or permit applies, it is produced at the time of export. An incorrect declaration is an offence under section 133.',
    limitations: 'TradeGrid records the user-reported filing outcome. It does not submit declarations or confirm acceptance with Customs.',
    evaluate: evaluateDeclaration
  },
  {
    id: 'MY-SPECIAL-PROCEDURE', title: 'Free zone, licensed warehouse, re-export or transhipment conditions', jurisdiction: 'Malaysia', scope: 'Exports that do not start in the principal customs area, re-exports and transhipments', category: 'customs',
    severity: 'high', requiredInputs: ['shipment.exportProcedure'],
    evidence: { kind: 'external_filing', label: 'Zone authority or Customs approval for the movement (free-zone removal form, LMW licence conditions, import declaration reference for a re-export, or transhipment approval)', referenceLabel: 'Approval / form reference', expiry: false },
    sourceId: 'customs-free-zones', relatedSourceIds: ['customs-export', 'sales-tax-export', 'excise-act'], effective: null, lastReviewed: L,
    notes: 'Royal Malaysian Customs publishes the form for each movement: free zone to overseas, Form ZB No. 1; principal customs area to overseas through a free zone, K2; free zone to overseas through the principal customs area, K8; transhipment inside a zone, Form ZB No. 1. Goods in a licensed manufacturing warehouse are held under bond and leave under the licence conditions. A re-export that claims drawback or discharges a temporary import must be tied to the original import declaration.',
    limitations: 'TradeGrid does not know the conditions of a particular zone or licence. Confirm the form and procedure with the zone authority, the controlling customs station or the agent.',
    evaluate: shipment => evaluateSpecialProcedure(shipment, {
      free_zone: 'The goods leave from a free zone. Goods going straight overseas are declared on Free Zone Form ZB No. 1; goods that cross the principal customs area on the way out move on Customs Form No. 8.',
      lmw: 'The goods leave from a licensed manufacturing warehouse, so the export must follow the LMW licence conditions and be accounted for in the warehouse records.',
      re_export: 'The goods are a re-export of imported goods. Tie the export declaration to the import declaration, especially if drawback is claimed or a temporary import is being discharged.',
      transhipment: 'The goods are in transhipment or transit. They move on Customs Form No. 8, or Form ZB No. 1 inside a free zone. Strategic items in transit or transhipment still need a Strategic Trade Act permit, and absolutely prohibited goods may not transit at all.'
    })
  },
  {
    id: 'MY-PROHIBITED-RESTRICTED-SCREENING', title: 'Goods screened against the Customs (Prohibition of Exports) Order 2023', jurisdiction: 'Malaysia', scope: 'All exports', category: 'customs',
    severity: 'critical', requiredInputs: ['products[].hsCode', 'shipment.screening.restrictedGoodsChecked'],
    evidence: { kind: 'screening', label: 'Screening outcome recorded against the Prohibition of Exports Order schedules (who checked, when, which items were considered, result)', referenceLabel: 'Licence / permit number if the goods are listed', expiry: true },
    sourceId: 'customs-prohibition', effective: '2023-04-15', lastReviewed: L,
    notes: 'The Order lists goods whose export is absolutely prohibited (First Schedule), prohibited except under an export licence (Second Schedule), or prohibited except in the manner provided (Third Schedule). TradeGrid matches the tariff code of each line against the codes printed in the schedules and shows the items it finds, with the licensing body. Many items are narrower than their heading (used equipment, waste, goods with military insignia, quantities above a threshold), so the goods description decides. Trade samples accepted by Customs and goods sent abroad for repair and return are exempt, except plants.',
    limitations: 'The schedules are a transcription of the gazette text and may not include every amendment; see the legal register. A tariff-code match is not a legal determination, and the absence of a match does not prove the goods are unlisted: the First Schedule and the CITES list name goods without tariff codes. The exporter records the outcome of the screening.',
    evaluate: shipment => evaluateProhibitedScreening(shipment, { match: matchProhibitionOrder, describe: describeOrderHit })
  },
  {
    id: 'MY-ABSOLUTE-PROHIBITION', title: 'Goods whose export is absolutely prohibited', jurisdiction: 'Malaysia', scope: 'Listed asbestos types, PBB, PCB, PCT, tris(2,3-dibromopropyl) phosphate, CFCs, halons and carbon tetrachloride', category: 'customs',
    severity: 'critical', requiredInputs: ['products[].hsCode'],
    evidence: { kind: 'screening', label: 'Written determination, with the safety data sheet or product specification, that the goods are not a substance listed in the First Schedule. If they are listed, the shipment cannot proceed', referenceLabel: 'Determination reference', expiry: false },
    sourceId: 'customs-prohibition', relatedSourceIds: ['ods-hfc'], effective: '2023-04-15', lastReviewed: L,
    notes: 'The First Schedule prohibits the export, to every country and including goods in transit, of actinolite, amosite, anthophyllite, crocidolite and tremolite asbestos, polybrominated biphenyls, polychlorinated biphenyls and terphenyls, tris(2,3-dibromopropyl) phosphate, and the Montreal Protocol substances CFCs, halons and carbon tetrachloride, including mixtures that contain them. No licence can be issued.',
    limitations: 'The Schedule names substances and prints no tariff codes. The HS subheadings used here were assigned by TradeGrid and are indicative: a match means "check the substance", and no match does not prove the goods are free of a listed substance.',
    evaluate: shipment => evaluateAbsoluteProhibition(shipment, HS_INDICATORS.absolutelyProhibited)
  },
  {
    id: 'MY-EXPORT-DUTY', title: 'Export duty checked and declared', jurisdiction: 'Malaysia', scope: 'Goods with an export duty rate in the Customs Duties Order', category: 'fiscal',
    severity: 'high', requiredInputs: ['products[].hsCode'],
    evidence: { kind: 'screening', label: 'Export duty rate confirmed for the full tariff code of each affected line (rate, basis, and payment receipt if duty is payable)', referenceLabel: 'Customs receipt number (if duty paid)', expiry: false },
    sourceId: 'customs-duties-order', relatedSourceIds: ['customs-export'], effective: '2025-11-01', lastReviewed: L,
    notes: 'Most Malaysian exports carry no export duty. Under the Customs Duties Order 2025 a rate is listed for crude palm oil, crude palm kernel oil, palm nuts and kernels, crude petroleum (10%), logs (15%), rattan, live animals (5%), and scrap or unwrought iron, copper, nickel, aluminium, lead and zinc (5% to 15%). Duty is declared and paid with the export declaration. Crude palm oil duty is charged on a value gazetted every month.',
    limitations: 'TradeGrid does not calculate duty. The lines with a rate were found by an automated scan of the Order and are indicative; the rate depends on the full 10-digit code and on any exemption order.',
    evaluate: evaluateExportDuty
  },
  {
    id: 'MY-CUSTOMS-RECORD-KEEPING', title: 'Export records kept for seven years', jurisdiction: 'Malaysia', scope: 'All exports', category: 'customs',
    severity: 'info', requiredInputs: [],
    evidence: advisory('The export declaration, invoice, packing list, transport document, permits, origin documents and payment records for this shipment, kept in Malaysia and retrievable for seven years'),
    sourceId: 'customs-records', relatedSourceIds: ['sales-tax-export'], effective: null, lastReviewed: L,
    notes: 'Section 100A of the Customs Act 1967 requires records to be kept for seven years from the latest date they relate to. The Sales Tax Act 2018 sets the same period. The document package and audit trail in TradeGrid help, but the declaration and permits issued by the authorities must be kept too.',
    limitations: 'Information only. TradeGrid is not a certified archive.',
    evaluate: () => APPLIES('Every exporter must keep the records of each export and produce them to Customs on request.')
  },

  // ================= strategic trade and security =================
  {
    id: 'MY-STA-STRATEGIC-ITEMS', title: 'Strategic Trade Act 2010 permit for strategic items or controlled end-use', jurisdiction: 'Malaysia', scope: 'Strategic items, related technology, restricted end-users or end-use', category: 'strategic',
    severity: 'critical', requiredInputs: ['shipment.screening.strategicGoods', 'shipment.screening.endUserKnown', 'products[].screening.strategicItem'],
    evidence: permit('Strategic Trade Act permit from MITI (with the end-use statement), or a documented determination that the goods are not strategic items', 'Permit number'),
    sourceId: 'strategic-trade', relatedSourceIds: ['sta-end-users'], effective: '2025-06-02', lastReviewed: L,
    notes: 'Section 9 of the Act requires a permit to export, tranship or bring in transit an item listed in the Strategic Trade (Strategic Items) Order 2010, as last amended with effect from 2 June 2025; a restricted end-user needs a special permit. Classification follows the item description and technical parameters, not the HS code. Catch-all (section 12): for an unlisted item, notify the authority at least 30 days before export if you know or have reason to believe it may be used in a restricted activity. A 2025 MITI directive applies this to listed high-performance AI chips. Encryption and dual-use electronics are controlled only under this Act; there is no separate communications-regulator export permit.',
    limitations: 'TradeGrid cannot classify goods against the Strategic Items List. A "No" answer is the exporter\'s self-declaration and should be supported by a documented check. HS headings shown as indicators are prompts only.',
    evaluate: evaluateStrategic
  },
  {
    id: 'MY-END-USER-SANCTIONS-SCREENING', title: 'Buyer, consignee and end-user screened against restricted-party and sanctions lists', jurisdiction: 'Malaysia', scope: 'All exports', category: 'strategic',
    severity: 'critical', requiredInputs: ['buyer.companyName', 'shipment.destinationCountry', 'shipment.screening.endUserKnown'],
    evidence: { kind: 'screening', label: 'Screening record for the buyer, consignee and end-user (lists checked, date, result, who checked)', referenceLabel: 'Screening record reference (optional)', expiry: true },
    sourceId: 'sta-end-users', relatedSourceIds: ['unsc-sanctions', 'strategic-trade'], effective: null, lastReviewed: L,
    notes: 'Check the parties against the restricted and prohibited end-user schedules of the Strategic Trade (Restricted End-Users and Prohibited End-Users) Order 2010, the Ministry of Home Affairs list of specified entities and the United Nations Security Council consolidated list. Financing or supplying a restricted (proliferation) activity is an offence under the anti-money-laundering Act as amended in 2025. Where the goods contain foreign-origin content, also check the supplier\'s re-export conditions.',
    limitations: 'TradeGrid does not hold or query any sanctions list. It records that screening was done and by whom; it does not perform it.',
    evaluate: shipment => evaluateEndUserScreening(shipment, { heightened: HEIGHTENED_SCREENING })
  },
  {
    id: 'MY-ISRAEL-EXPORT-LICENCE', title: 'MITI export licence for any goods to Israel', jurisdiction: 'Malaysia', scope: 'Every export whose destination is Israel', category: 'strategic',
    severity: 'critical', requiredInputs: ['shipment.destinationCountry'],
    evidence: permit('Export licence issued by the Ministry of Investment, Trade and Industry for this consignment to Israel', 'Export licence number'),
    sourceId: 'customs-prohibition', relatedSourceIds: ['bnm-specified-person'], effective: '2023-04-15', lastReviewed: L,
    notes: 'Second Schedule item 15 of the Prohibition of Exports Order covers all goods, chapters 1 to 98, when the destination is Israel. Bank Negara Malaysia separately prohibits dealings with Israeli parties and in Israeli currency; payment for goods is allowed only where the trade is licensed under the Customs Act 1967.',
    limitations: 'TradeGrid looks only at the destination country on the shipment record. It cannot see a diversion through a third country.',
    evaluate: shipment => evaluateDestinationLicence(shipment, { countries: ['Israel'], applies: 'Every export to Israel is prohibited unless MITI has issued an export licence for it. Payment may be received only if the trade is licensed.' })
  },
  goods({ id: 'MY-ARMS-EXPLOSIVES', controlId: 'arms_explosives', title: 'Export licence for arms, ammunition, explosives or military-pattern goods', scope: 'Firearms, parts, ammunition, paintball markers, stun guns, explosives, fireworks, and clothing or gear with Malaysian Armed Forces camouflage or insignia', category: 'strategic', sourceId: 'arms-explosives', relatedSourceIds: ['customs-prohibition', 'strategic-trade'],
    evidence: permit('Export licence from the Chief Police Officer of the State under the Arms Act 1960, the explosives licence for explosives or fireworks, or the Ministry of Defence export licence for military-pattern clothing and gear'),
    notes: 'Section 19 of the Arms Act 1960 forbids exporting arms or ammunition without a licence; the Prohibition of Exports Order lists headings 93.01 to 93.06, including paintball markers and stun guns. Explosives are licensed under the Explosives Act 1957. Clothing, headgear, footwear and gear with Malaysian Armed Forces camouflage or insignia need an export licence from the Ministry of Defence. Military items are also strategic items, so a Strategic Trade Act permit is usually needed as well.',
    applies: 'Arms, ammunition, explosives and military-pattern goods may be exported only under licence.', subject: 'arms, ammunition, explosives, fireworks or military-pattern goods' }),
  goods({ id: 'MY-CWC-CHEMICALS', controlId: 'cwc_chemicals', title: 'Permit and authorisation for Chemical Weapons Convention scheduled chemicals', scope: 'Schedule 1, 2 and 3 chemicals', category: 'strategic', sourceId: 'cwc-act', relatedSourceIds: ['strategic-trade'],
    evidence: permit('Strategic Trade Act export permit from MITI for the scheduled chemical, with the National Authority\'s authorisation (Schedule 1) or the end-user certificate (Schedule 3 to a state outside the Convention); or a documented check by CAS number that the chemical is not scheduled'),
    notes: 'Identify the chemical by CAS number and compare it with the Convention schedules. The export permit is issued by MITI under the Strategic Trade Act 2010. A Schedule 1 transfer also needs the National Authority\'s authorisation; a Schedule 2 chemical may not go to a state outside the Convention; a Schedule 3 export to such a state needs an end-user certificate. Exports above the thresholds are declared to the National Authority every year.',
    applies: 'Scheduled chemicals may be exported only with a permit, and Schedule 1 chemicals only with the National Authority\'s authorisation.', subject: 'a Chemical Weapons Convention scheduled chemical' }),
  goods({ id: 'MY-RADIOACTIVE-NUCLEAR', controlId: 'radioactive', title: 'Atomic Energy approval for radioactive or nuclear material and irradiating apparatus', scope: 'Radioactive material, nuclear material, X-ray and other irradiating apparatus, alarm devices containing a radioactive substance', category: 'strategic', sourceId: 'atomic-energy', relatedSourceIds: ['customs-prohibition', 'strategic-trade'],
    evidence: permit('Letter of approval from the Director General of the Department of Atomic Energy for the export, and the licence under the Atomic Energy Act 1984'),
    notes: 'The Prohibition of Exports Order allows export of HS 28.44, 28.45, 90.22 and listed alarm devices only with a letter of approval from the Director General of the Department of Atomic Energy. The Act was renamed the Atomic Energy Act 1984 on 1 December 2025; its new export permit provision was not yet in force when this ruleset was reviewed. Nuclear-related items are also strategic items.',
    applies: 'Radioactive and nuclear material and irradiating apparatus may be exported only with the Atomic Energy Department\'s approval.', subject: 'radioactive or nuclear material or an irradiating apparatus' }),
  goods({ id: 'MY-KIMBERLEY-DIAMONDS', controlId: 'rough_diamonds', title: 'Kimberley Process Certificate for rough diamonds', scope: 'Rough diamonds (HS 7102.10, 7102.21, 7102.31)', category: 'strategic', severity: 'high', sourceId: 'customs-prohibition',
    evidence: permit('Kimberley Process Certificate issued by the Ministry of Investment, Trade and Industry for the consignment', 'Certificate number'),
    notes: 'The Prohibition of Exports Order allows rough diamonds to be exported only with a Kimberley Process Certificate issued by MITI.',
    applies: 'Rough diamonds may be exported only with a Kimberley Process Certificate.', subject: 'rough diamonds' }),

  // ================= commodity boards =================
  goods({ id: 'MY-MPOB-PALM-OIL', controlId: 'palm_oil', title: 'MPOB licence, export licence and contract registration for oil palm products', scope: 'Palm oil, palm kernel oil, palm kernels, palm kernel cake, palm fatty acids, oleochemicals and oil palm planting material', category: 'commodity', sourceId: 'mpob', relatedSourceIds: ['customs-prohibition', 'customs-duties-order'],
    evidence: permit('MPOB licence for the export activity, the MPOB export licence for listed palm oil codes, and the MPOB contract registration for this sale'),
    notes: 'Regulation 5 of the MPOB (Licensing) Regulations 2005 requires an MPOB licence to export oil palm planting material, fruit, palm oil, palm kernel, palm kernel cake, palm fatty acids and oleochemicals. The Prohibition of Exports Order also requires an MPOB export licence for the listed palm oil tariff codes, and a licence from the Ministry of Plantation and Commodities for planting material, fruit bunches, seeds and pollen. Each contract is registered with MPOB by 3 pm on the next working day. Export duty applies to crude palm oil. MSPO certification is a licence criterion for several categories, and buyers in several markets ask for it.',
    applies: 'Oil palm products may be exported only by an MPOB licensee, with an export licence for the listed codes.', subject: 'an oil palm product' }),
  goods({ id: 'MY-LGM-RUBBER', controlId: 'rubber', title: 'Malaysian Rubber Board export licence and permit for rubber and rubber gloves', scope: 'Natural and synthetic rubber in primary forms, compounded and unvulcanised rubber, and rubber gloves', category: 'commodity', sourceId: 'lgm', relatedSourceIds: ['customs-prohibition', 'medical-device-act'],
    evidence: permit('Malaysian Rubber Board licence to export rubber with the export permit for this consignment, or the licence to export rubber gloves (or the Board\'s letter of exemption)'),
    notes: 'Under the Malaysian Rubber Board (Licensing and Permit) Regulations 2014 and the Prohibition of Exports Order, rubber under headings 40.01, 40.02, 40.05 and 40.06 leaves Peninsular Malaysia and Labuan only with a Board export licence and an export permit (valid six months; the counterfoil is returned within 14 days of customs endorsement). Rubber gloves (HS 4015.12 and 4015.19) need a Board licence to export rubber gloves or a letter of exemption. Rubber planting material needs a letter of approval from the Ministry of Plantation and Commodities. Medical gloves are also medical devices.',
    applies: 'Rubber and rubber gloves may be exported only under the Malaysian Rubber Board\'s licence.', subject: 'rubber or rubber gloves' }),
  goods({ id: 'MY-MTIB-TIMBER', controlId: 'timber', title: 'Timber exporter registration and export licence', scope: 'Bamboo, rattan, logs, sawn timber, veneer, plywood, board, mouldings, joinery, wooden packaging and other timber products (headings 44.01 to 44.21)', category: 'commodity', sourceId: 'mtib', relatedSourceIds: ['customs-prohibition', 'cites-act', 'customs-duties-order'],
    evidence: permit('MTIB exporter registration and export licence (Peninsular Malaysia and Labuan), or the Sabah Forestry Department or STIDC licence for timber from those states; MyTLAS certificate where the product is in scope'),
    notes: 'The Prohibition of Exports Order requires an export licence for bamboo, rattan and timber products in headings 44.01 to 44.21 from the Malaysian Timber Industry Board (Peninsular Malaysia and Labuan), the Sabah Forestry Department or the Sarawak Timber Industry Development Corporation. MTIB registers exporters first; its permit is valid 60 days and the goods are physically inspected. MTIB states that wooden furniture is exempt from its permit. Logs carry export duty. Species such as ramin and agarwood also need a CITES permit.',
    applies: 'Timber and listed timber products may be exported only by a registered exporter under an export licence.', subject: 'timber, a timber product, bamboo or rattan' }),
  goods({ id: 'MY-LKM-COCOA', controlId: 'cocoa', title: 'Malaysian Cocoa Board licence and grading for cocoa', scope: 'Cocoa beans and semi-finished cocoa products', category: 'commodity', severity: 'high', sourceId: 'lkm-cocoa',
    evidence: permit('Malaysian Cocoa Board licence for the trade (L1 for cocoa beans, L2 for semi-finished products) and the grading certificate for cocoa beans, or the Board\'s confirmation that no licence is needed for this export'),
    notes: 'The Malaysian Cocoa Board licenses cocoa bean traders (L1), traders of semi-finished cocoa products (L2) and grinders (L3), and grades cocoa beans to MS 2672. Cocoa is not in the Prohibition of Exports Order, so there is no customs export licence. Which licence an exporter needs was not confirmed from the regulations: ask the Board.',
    limitations: 'Confirmed through secondary sources only. TradeGrid identifies this regime from the HS code and the exporter\'s answer; confirm the licence category with the Malaysian Cocoa Board.',
    applies: 'Dealing in cocoa beans and semi-finished cocoa products is licensed by the Malaysian Cocoa Board.', subject: 'cocoa beans or a semi-finished cocoa product' }),
  goods({ id: 'MY-MPB-PEPPER', controlId: 'pepper', title: 'Malaysian Pepper Board exporter licence and grading', scope: 'Black and white pepper', category: 'commodity', severity: 'high', sourceId: 'mpb-pepper', relatedSourceIds: ['fama'],
    evidence: permit('Malaysian Pepper Board exporter licence (MPB/L1) and the grade certificate for the consignment'),
    notes: 'The Malaysian Pepper Board issues an exporter licence (MPB/L1, for more than 500 kg) and grades pepper for export. Licensing, permit and grading regulations were in draft in 2026 and had not been gazetted when this ruleset was reviewed, so confirm the current requirement with the Board.',
    limitations: 'Confirmed through secondary sources only. TradeGrid identifies this regime from the HS code and the exporter\'s answer.',
    applies: 'Pepper exporters are licensed by the Malaysian Pepper Board and the consignment is graded.', subject: 'pepper' }),
  goods({ id: 'MY-LPNM-PINEAPPLE', controlId: 'pineapple', title: 'Malaysian Pineapple Industry Board registration and export licence', scope: 'Pineapple slips and fresh, chilled, frozen, canned or preserved pineapple', category: 'commodity', severity: 'high', sourceId: 'lpnm-pineapple', relatedSourceIds: ['customs-prohibition', 'maqis'],
    evidence: permit('Malaysian Pineapple Industry Board registration and export licence for the consignment'),
    notes: 'The Prohibition of Exports Order requires an export licence from the Malaysian Pineapple Industry Board for pineapple slips (HS 0602.10.90) and for pineapple that is fresh, chilled, frozen or preserved (HS 0804.30, 0811.90, 2008.20). Exporters of canned pineapple and juice register with the Board as exporters; fresh pineapple moves through registered transporters and sellers. Fresh fruit is also subject to quarantine inspection.',
    applies: 'Pineapple may be exported only under the Malaysian Pineapple Industry Board\'s export licence.', subject: 'pineapple or pineapple slips' }),
  goods({ id: 'MY-LKTN-TOBACCO-KENAF', controlId: 'tobacco_kenaf', title: 'National Kenaf and Tobacco Board licence', scope: 'Kenaf and kenaf products; unmanufactured tobacco', category: 'commodity', severity: 'high', sourceId: 'lktn', relatedSourceIds: ['smoking-products-act'],
    evidence: permit('National Kenaf and Tobacco Board licence to import and export kenaf or kenaf products, or the Board licence that covers the tobacco activity'),
    notes: 'The Licensing of Kenaf and Kenaf Products Regulations 2011 require a Board licence to import and export kenaf or kenaf products. For tobacco the 2011 regulations license curing, purchasing, manufacturing, blending and distributing; there is no separate export licence category, so the exporter needs the licence for its own activity. Neither is in the Prohibition of Exports Order.',
    applies: 'Kenaf may be exported only under a Board licence, and tobacco dealers must hold the Board licence for their activity.', subject: 'kenaf or tobacco leaf' }),
  goods({ id: 'MY-PADI-RICE', controlId: 'rice_padi', title: 'Export permit for rice, padi and rice products', scope: 'Rice and padi, rice flour, rice vermicelli and noodles, rice bran', category: 'commodity', sourceId: 'padi-rice', relatedSourceIds: ['customs-prohibition', 'maqis'],
    evidence: permit('Export permit issued by or for the Director General of Padi and Rice Control, with the MAQIS inspection record'),
    notes: 'Rice is a controlled staple. The Prohibition of Exports Order allows rice and padi (HS 10.06), rice flour, rice vermicelli and noodles, and rice bran to be exported only with an export permit from the Director General of Padi and Rice Control and subject to MAQIS inspection (the state Department of Agriculture in Sabah and Sarawak).',
    applies: 'Rice, padi and listed rice products may be exported only under an export permit.', subject: 'rice, padi or a rice product' }),
  goods({ id: 'MY-CONTROLLED-SUPPLIES', controlId: 'controlled_supplies', title: 'KPDN export licence or letter of approval for controlled goods', scope: 'Sugar, wheat flour, cement and clinker, diesel, RON95 petrol, liquefied petroleum gas, face masks, pure palm cooking oil in polybags', category: 'commodity', sourceId: 'control-of-supplies', relatedSourceIds: ['customs-prohibition', 'petroleum'],
    evidence: permit('KPDN export licence (sugar, cement, clinker) or the Controller of Supplies\' letter of approval (wheat flour, diesel, RON95 petrol, LPG, face masks, polybag cooking oil), or a documented check that the product is not one of these'),
    notes: 'Under the Prohibition of Exports Order, sugar (HS 17.01), cement clinker and Portland cement need an export licence from the Ministry of Domestic Trade and Cost of Living. Wheat flour, diesel, RON95 petrol, liquefied petroleum gas, face masks and pure palm cooking oil in polybags need a letter of approval from the Controller of Supplies under the Control of Supplies Act 1961. The petroleum Acts contain no separate export licence. Chicken and eggs are controlled through MAQIS, not KPDN.',
    applies: 'Controlled goods may be exported only with the licence or approval of the Ministry of Domestic Trade and Cost of Living.', subject: 'a controlled good' }),

  // ================= plants, animals and food =================
  {
    id: 'MY-MAQIS-PLANT-ANIMAL', title: 'MAQIS permit, inspection or certificate for plant, animal or related products', jurisdiction: 'Malaysia', scope: 'Agricultural, plant, animal, fish and related food products', category: 'agriculture',
    severity: 'critical', requiredInputs: ['shipment.productCategory', 'shipment.screening.plantOrAnimalMaterial', 'products[].screening.plantOrAnimalMaterial', 'products[].hsCode'],
    evidence: permit('MAQIS export permit and inspection record, phytosanitary or health certificate, or documented MAQIS confirmation that none is required for these goods and destination', 'Permit / certificate number'),
    sourceId: 'maqis', relatedSourceIds: ['plant-quarantine', 'animals-act', 'fisheries'], effective: '2013', lastReviewed: L,
    notes: 'Section 11(2) of Act 728 forbids exporting any plant, animal, carcass, fish, agricultural produce, soil or microorganism without a permit or licence. Under the Prohibition of Exports Order, animals and animal products need a MAQIS export permit, and plants and plant products are subject to MAQIS inspection and approval. Exporters register with MAQIS first. Where the importing country asks for one, the phytosanitary certificate comes from the Department of Agriculture, the veterinary health certificate from the Department of Veterinary Services and the fish health certificate from the Department of Fisheries. Sabah and Sarawak use their own authorities.',
    limitations: 'HS chapters are indicators. The exporter must confirm with MAQIS which permit, inspection or certificate applies to these goods and this destination.',
    evaluate: evaluatePlantAnimal
  },
  goods({ id: 'MY-DVS-ANIMAL-PRODUCTS', controlId: 'animal_products', title: 'MAQIS export permit and veterinary health certificate', scope: 'Live animals, meat, dairy, eggs, edible bird\'s nest and other animal products', category: 'agriculture', sourceId: 'animals-act', relatedSourceIds: ['maqis', 'customs-prohibition'],
    evidence: permit('MAQIS export permit and the veterinary health certificate from the Department of Veterinary Services', 'Permit / certificate number'),
    notes: 'The Prohibition of Exports Order allows animals and animal products to leave Peninsular Malaysia and Labuan only with a MAQIS export permit and subject to MAQIS inspection; Sabah and Sarawak use their state veterinary authorities. The Department of Veterinary Services certifies the goods against the importing country\'s conditions. Some markets accept products only from approved plants or with a Veterinary Health Mark (for example edible bird\'s nest for China, poultry and eggs for Japan).',
    applies: 'Animals and animal products need an export permit and veterinary certification before export.', subject: 'a live animal or animal product' }),
  goods({ id: 'MY-FISHERIES', controlId: 'fish', title: 'Export permit and health certificate for fish and fishery products', scope: 'Live fish, fish, crustaceans, molluscs and fishery products', category: 'agriculture', sourceId: 'fisheries', relatedSourceIds: ['maqis', 'customs-prohibition', 'cites-act'],
    evidence: permit('MAQIS export permit (Peninsular Malaysia and Labuan) or the state fisheries permit with an LKIM export licence (Sabah and Sarawak), and the health certificate the destination requires', 'Permit / certificate number'),
    notes: 'Under the Prohibition of Exports Order, fish and fishery products (HS chapter 3, 16.04 and 16.05, and the other headings the Order prints for item 8, which include pearls) leave Peninsular Malaysia and Labuan with a MAQIS export permit, and Sabah and Sarawak with the state fisheries permit and an export licence from the Fisheries Development Authority (LKIM). For the European Union the Ministry of Health is the competent authority: the establishment must be on the EU list and each consignment carries a Ministry of Health health certificate. Live fish health certificates come from the Department of Fisheries. CITES-listed species need a CITES permit.',
    applies: 'Fish and fishery products need an export permit, and the health certificate the destination asks for.', subject: 'fish or a fishery product' }),
  goods({ id: 'MY-FAMA-FRESH-PRODUCE', controlId: 'fresh_produce', title: 'FAMA certificate of conformity for fresh produce', scope: 'Fresh cut flowers above 5 kg; vegetables, fruit, coconuts, unroasted coffee, ginger, turmeric, nutmeg and raw groundnuts above 3 kg; sugar cane above 20 kg per consignment', category: 'agriculture', severity: 'high', sourceId: 'fama', relatedSourceIds: ['customs-prohibition', 'maqis', 'plant-quarantine'],
    evidence: permit('FAMA certificate of conformity of agricultural produce, or FAMA\'s letter of exemption, with the MAQIS inspection record', 'Certificate / letter reference'),
    notes: 'The Prohibition of Exports Order allows fresh flowers above 5 kg per consignment, and fresh, chilled or frozen vegetables and fruit, coconuts, unroasted coffee, the spices it prints (nutmeg, ginger, turmeric and other spices of 09.10), raw groundnuts above 3 kg per consignment and sugar cane above 20 kg, to leave Malaysia only with a certificate of conformity or a letter of exemption from the Federal Agricultural Marketing Authority, and subject to MAQIS inspection. Pepper and the other spices of headings 09.04 to 09.07 and 09.09 are not printed for this item. Pineapple is handled by the Pineapple Industry Board instead. Some fruit moves only under a bilateral protocol, for example durian for China.',
    applies: 'Fresh produce above the weight threshold may be exported only with a FAMA certificate of conformity or letter of exemption.', subject: 'fresh flowers, vegetables, fruit, coconuts, unroasted coffee, listed spices, groundnuts or sugar cane' }),
  goods({ id: 'MY-CITES-WILDLIFE', controlId: 'wildlife_cites', title: 'CITES export permit or wildlife export licence', scope: 'Protected wildlife and CITES-listed species, parts and derivatives', category: 'agriculture', sourceId: 'cites-act', relatedSourceIds: ['wildlife-act', 'customs-prohibition'],
    evidence: permit('CITES export or re-export permit from the management authority for the species (applied for through MyCITES), or the PERHILITAN export licence for wildlife that is not CITES-listed', 'CITES permit number'),
    notes: 'A scheduled species, part or derivative may be exported or re-exported only with a permit under the International Trade in Endangered Species Act 2008 from the management authority for that kind of species: PERHILITAN for land animals, the Department of Fisheries for fish and marine species, the Department of Agriculture for plants, MTIB for timber species, with separate authorities in Sabah and Sarawak. Applications have been online-only through MyCITES since 1 January 2026. Wildlife that is not CITES-listed needs a PERHILITAN export licence and MAQIS inspection. Agarwood, ramin, reptile skins, corals and many orchids are common examples.',
    applies: 'Scheduled species, their parts and derivatives may be exported only with a CITES permit.', subject: 'a protected or CITES-listed species or a product of one' }),
  {
    id: 'MY-FOOD-HEALTH-CERTIFICATE', title: 'Health certificate or certificate of free sale for food', jurisdiction: 'Malaysia', scope: 'Food exports where the buyer or importing country asks for certification', category: 'agriculture',
    severity: 'medium', requiredInputs: ['shipment.screening.healthCertificateRequested', 'shipment.productCategory', 'products[].hsCode'],
    evidence: permit('Health Certificate or Certificate of Free Sale issued by the Ministry of Health for this consignment or product', 'Certificate number'),
    sourceId: 'food-act', effective: null, lastReviewed: L,
    notes: 'The Ministry of Health issues a Health Certificate and a Free Sale Certificate on application through FoSIM, where the importing country asks for one. They are not required by Malaysian law for every export; the importing country or the buyer decides. A health certificate is mandatory for fish and fishery products going to the European Union.',
    limitations: 'TradeGrid does not know each country\'s food import conditions. Ask the buyer which certificate they need and in what wording.',
    evaluate: shipment => evaluateFoodQuestion(shipment, 'healthCertificateRequested', {
      yes: 'The buyer or the destination country asks for a health certificate or certificate of free sale.',
      no: 'The exporter confirmed that neither the buyer nor the destination country asks for a health or free-sale certificate.',
      ask: 'The shipment contains or may contain food. Confirm whether the buyer or the destination country asks for a health certificate or certificate of free sale.',
      notFood: 'No line is food according to the product category and HS codes.'
    })
  },
  {
    id: 'MY-HALAL-CLAIM', title: 'Halal certification behind any halal description', jurisdiction: 'Malaysia', scope: 'Goods described, labelled or marketed as halal', category: 'agriculture',
    severity: 'high', requiredInputs: ['shipment.screening.halalClaim', 'shipment.productCategory', 'products[].hsCode'],
    evidence: permit('Halal certificate from JAKIM, a state Islamic religious authority, or a foreign halal body recognised by JAKIM, covering the products', 'Halal certificate number'),
    sourceId: 'halal-tda', effective: '2012-01-01', lastReviewed: L,
    notes: 'Halal certification is voluntary, but under the Trade Descriptions (Certification and Marking of Halal) Order 2011 goods may be described as halal only if certified by JAKIM, a state Islamic religious council or a foreign body JAKIM recognises. Many destination markets also require the certificate to come from a body they recognise. No export-specific halal rule was found in Malaysian law.',
    limitations: 'TradeGrid does not check certificates against JAKIM\'s register or the destination country\'s list of recognised bodies.',
    evaluate: shipment => evaluateFoodQuestion(shipment, 'halalClaim', {
      yes: 'The goods are described or marked as halal, so a valid halal certificate must stand behind the description.',
      no: 'The exporter confirmed that the goods are not described or marked as halal.',
      ask: 'The shipment contains or may contain food, cosmetics or medicines. Confirm whether the goods, labels or documents describe them as halal.',
      notFood: 'No line is food, a cosmetic or a medicine according to the product category and HS codes, and no halal description was declared.',
      alsoControls: ['pharma_cosmetics']
    })
  },

  // ================= health products and chemicals =================
  goods({ id: 'MY-NPRA-PHARMA-COSMETICS', controlId: 'pharma_cosmetics', title: 'NPRA registration, notification and export certificates for medicines and cosmetics', scope: 'Pharmaceuticals, traditional medicines, health supplements, cosmetics', category: 'health', sourceId: 'sale-of-drugs', relatedSourceIds: ['poisons-act'],
    evidence: permit('Product registration (including "For Export Only" registration, MAL number with code E) or cosmetic notification, and any Certificate of Pharmaceutical Product or Certificate of Free Sale the destination requires', 'Registration / certificate number'),
    notes: 'Under the Control of Drugs and Cosmetics Regulations 1984 a product made in Malaysia only for export is registered as "For Export Only" through QUEST, on evidence from the importing country\'s authority. Destination regulators commonly ask for a Certificate of Pharmaceutical Product, a Good Manufacturing Practice certificate or, for notified cosmetics, a Certificate of Free Sale, which NPRA issues on request.',
    applies: 'Medicines, supplements and cosmetics must hold the registration or notification that covers export.', subject: 'a medicine, supplement or cosmetic' }),
  goods({ id: 'MY-POISONS-DRUGS-PRECURSORS', controlId: 'poisons_drugs_precursors', title: 'Export authorisation or licence for psychotropic substances, dangerous drugs, precursors and mercury', scope: 'Psychotropic substances, dangerous drugs, precursor chemicals, mercury and mercury compounds', category: 'health', sourceId: 'poisons-act', relatedSourceIds: ['dangerous-drugs-act', 'customs-prohibition'],
    evidence: permit('Export authorisation (dangerous drugs, psychotropic substances) or export licence (precursor chemicals, mercury) from the Pharmaceutical Services Programme, with the importing country\'s import authorisation where required', 'Export authorisation / licence number'),
    notes: 'A dangerous drug or psychotropic substance moves under an export authorisation for the consignment, issued against the importing country\'s import authorisation. The Prohibition of Exports Order requires an export licence from the Pharmaceutical Services Programme for acetyl bromide and chloride, for the precursor chemicals of the 1988 United Nations Convention (among them acetone, toluene, sulphuric and hydrochloric acid, acetic anhydride, ephedrine, pseudoephedrine and potassium permanganate, with fentanyl and amphetamine precursors added on 15 January 2026), and for mercury and its compounds under the Minamata Convention.',
    applies: 'These substances may be exported only with an export authorisation or licence from the pharmacy regulator.', subject: 'a psychotropic substance, dangerous drug, precursor chemical or mercury' }),
  goods({ id: 'MY-MEDICAL-DEVICE', controlId: 'medical_device', title: 'Medical Device Authority establishment licence and registration or export-only exemption', scope: 'Medical devices including medical and surgical gloves', category: 'health', severity: 'high', sourceId: 'medical-device-act', relatedSourceIds: ['lgm'],
    evidence: permit('Establishment licence, and the device registration or the Authority\'s export-only exemption letter; any Certificate of Free Sale or export certificate the destination requires', 'Licence / registration / exemption number'),
    notes: 'Under the Medical Device Act 2012 a device may be exported only if it is registered (section 5) and only by a licensed establishment (section 15). A device made only for export is exempt from registration under the Medical Device (Exemption) Order 2024, but the exemption must be obtained from the Authority before the first shipment and is valid for five years. Destination regulators (for example the US FDA or EU notified bodies) set their own market-entry requirements. Rubber gloves also need the Malaysian Rubber Board licence.',
    applies: 'Medical devices may be exported only by a licensed establishment, registered or under an export-only exemption.', subject: 'a medical device' }),
  goods({ id: 'MY-PESTICIDES', controlId: 'pesticides', title: 'Pesticides Board letter of approval for listed pesticides', scope: 'Pesticides listed in the Prohibition of Exports Order, as technical grades or formulated products', category: 'health', severity: 'high', sourceId: 'pesticides-act', relatedSourceIds: ['customs-prohibition'],
    evidence: permit('Letter of approval from the Pesticides Board for the listed pesticide, or a documented check of the active ingredient against the Order\'s list'),
    notes: 'The Prohibition of Exports Order allows the listed pesticides (among them aldrin, DDT, dieldrin, dinoseb, HCH, paraquat dichloride, carbofuran and quinalphos) to be exported only with a letter of approval from the Pesticides Board. Check the active ingredient, not only the tariff code. Some pesticides are also subject to prior informed consent under the Rotterdam Convention.',
    applies: 'A listed pesticide may be exported only with the Pesticides Board\'s letter of approval.', subject: 'a pesticide' }),
  {
    id: 'MY-CHEMICALS-SCREENING', title: 'Chemical products identified and screened against the chemical control lists', jurisdiction: 'Malaysia', scope: 'Product category Chemicals and HS chapters 28, 29 and 38', category: 'health',
    severity: 'high', requiredInputs: ['shipment.productCategory', 'products[].hsCode'],
    evidence: { kind: 'screening', label: 'Screening record: each chemical identified by CAS number and checked against the Poisons List, precursor lists, Chemical Weapons Convention schedules, Strategic Items List, pesticide, scheduled-waste and ozone-depleting-substance controls; safety data sheet on file', referenceLabel: 'Screening record reference (optional)', expiry: false },
    sourceId: 'customs-prohibition', relatedSourceIds: ['poisons-act', 'cwc-act', 'strategic-trade', 'pesticides-act', 'eqa-scheduled-waste', 'ods-hfc', 'class-regs'], effective: null, lastReviewed: L,
    notes: 'Chemicals can fall under several regimes at once, and the HS code rarely identifies a chemical precisely. The dependable method is to identify each substance by CAS number, compare it with each control list, and keep the safety data sheet. The Malaysian CLASS Regulations bind suppliers to workplaces in Malaysia; for export, the safety data sheet follows the destination country\'s rules.',
    limitations: 'TradeGrid does not hold CAS-number lists. This rule makes sure a chemical shipment is never shown as fully assessed by HS code alone.',
    evaluate: shipment => {
      const chemicalLines = (shipment.products || []).map((p, i) => (hsCodeSyntaxOk(p.hsCode) && ['28', '29', '38'].includes(normalizeHsCode(p.hsCode).slice(0, 2)) ? i : null)).filter(i => i !== null)
      if (shipment.shipment?.productCategory === 'Chemicals') return APPLIES('The shipment is declared as chemicals, so each substance must be identified and screened against the chemical control lists.')
      if (chemicalLines.length) return APPLIES(`Line${chemicalLines.length === 1 ? '' : 's'} ${chemicalLines.map(i => i + 1).join(', ')} ${chemicalLines.length === 1 ? 'is' : 'are'} classified in HS chapters 28, 29 or 38 (chemicals), so each substance must be identified and screened against the chemical control lists.`)
      const noHs = (shipment.products || []).map((p, i) => (!hsCodeSyntaxOk(p.hsCode) ? i : null)).filter(i => i !== null)
      if (!(shipment.products || []).length) return UNKNOWN('No product lines have been entered yet.', ['products'])
      if (noHs.length) return UNKNOWN(`Whether a line is a chemical is identified from the HS code. Line${noHs.length === 1 ? '' : 's'} ${noHs.map(i => i + 1).join(', ')} ${noHs.length === 1 ? 'has' : 'have'} no HS code yet.`, noHs.map(i => `products[${i}].hsCode`))
      return { applicability: 'not_applicable', reason: 'The product category is not Chemicals and no line is classified in HS chapters 28, 29 or 38.', missing: [], hints: [] }
    }
  },

  // ================= environment =================
  goods({ id: 'MY-SCHEDULED-WASTE', controlId: 'scheduled_waste', title: 'Department of Environment approval to export scheduled waste or used electrical equipment', scope: 'Scheduled wastes, electrical and electronic waste, and used televisions, washing machines, refrigerators, air-conditioners, computers and mobile phones', category: 'environment', sourceId: 'eqa-scheduled-waste', relatedSourceIds: ['customs-prohibition'],
    evidence: permit('Prior written approval (letter of approval) of the Director General of Environmental Quality, with the importing country\'s consent under the Basel Convention', 'DOE approval reference'),
    notes: 'Section 34B of the Environmental Quality Act 1974 forbids sending scheduled waste out of Malaysia without the Director General\'s prior written approval. The Prohibition of Exports Order applies the same requirement to toxic and hazardous wastes and to used televisions, washing machines, refrigerators, air-conditioners, computers and mobile phones. The Department allows export only where the importing country has better recovery technology or Malaysia lacks capacity. Tributyltin compounds and paints containing them also need the Director General\'s letter.',
    applies: 'Scheduled waste and used electrical equipment may be exported only with the Director General of Environmental Quality\'s prior written approval.', subject: 'scheduled waste, e-waste or used electrical equipment' }),
  goods({ id: 'MY-MITI-SCRAP', controlId: 'scrap_recovered', title: 'MITI export licence for metal scrap and recovered paper', scope: 'Waste and scrap of iron and steel, copper, nickel, aluminium, lead and zinc; recovered paper and paperboard', category: 'environment', severity: 'high', sourceId: 'customs-prohibition', relatedSourceIds: ['customs-duties-order'],
    evidence: permit('Export licence from the Ministry of Investment, Trade and Industry for the scrap or recovered paper'),
    notes: 'Second Schedule items 13 and 14 of the Prohibition of Exports Order require an export licence from the Ministry of Investment, Trade and Industry for waste and scrap of iron and steel (HS 72.04), copper (7404), nickel (7503), aluminium (7602), lead (7802) and zinc (7902), and for recovered paper and paperboard (4707). Most metal scrap also carries export duty.',
    applies: 'Metal scrap and recovered paper may be exported only under a MITI export licence.', subject: 'metal scrap or recovered paper' }),
  goods({ id: 'MY-ODS-HFC', controlId: 'ods_hfc', title: 'Department of Environment export licence for HCFCs and HFCs', scope: 'Hydrochlorofluorocarbons, hydrofluorocarbons and blends containing them', category: 'environment', severity: 'high', sourceId: 'ods-hfc', relatedSourceIds: ['customs-prohibition'],
    evidence: permit('Export licence issued by the Department of Environment for the controlled substance'),
    notes: 'The Prohibition of Exports Order requires an export licence from the Department of Environment for HCFCs (HS 2903.71 to 2903.79), HFCs (2903.41 to 2903.49) and blends containing HFCs (3827.51 to 3827.69), so that Malaysia can meet its Montreal Protocol and Kigali Amendment obligations. CFCs, halons and carbon tetrachloride cannot be exported at all: see the absolute prohibition rule.',
    applies: 'HCFCs, HFCs and their blends may be exported only under a Department of Environment export licence.', subject: 'an HCFC or HFC refrigerant' }),

  // ================= minerals and energy =================
  goods({ id: 'MY-MINERALS-SAND', controlId: 'minerals_sand', title: 'Export licence for minerals, ores, coal, rare earths and sand', scope: 'Minerals (HS chapter 25 except salt, sulphur, cement and borates), ores (chapter 26), coal, lignite, peat, coke, rare-earth metals and compounds, natural sands, tin slag', category: 'resources', sourceId: 'mineral-development', relatedSourceIds: ['customs-prohibition'],
    evidence: permit('Export licence from the ministry responsible for natural resources, with the state authority\'s removal and royalty documents'),
    notes: 'Second Schedule items 6 to 8 of the Prohibition of Exports Order require an export licence from the ministry responsible for natural resources for minerals, ores, coal, lignite, peat, coke, rare-earth metals and their compounds, natural sands and tin slag. Minerals are also a state matter: removal and royalty are controlled by the state. Policy positions from secondary sources: unprocessed rare-earth exports have been banned since January 2024, with conditional licences under 2026 guidelines, and sea sand exports have been banned since 2018.',
    applies: 'Minerals, ores, coal, rare earths and sand may be exported only under an export licence.', subject: 'a mineral, ore, coal, rare-earth material, sand or rock material' }),

  // ================= heritage and biological resources =================
  goods({ id: 'MY-HERITAGE-ANTIQUITIES', controlId: 'heritage', title: 'Licence to export a heritage item or antiquity', scope: 'Antiques, archaeological objects, heritage items (HS chapter 97)', category: 'culture', sourceId: 'national-heritage', relatedSourceIds: ['customs-prohibition'],
    evidence: permit('Export licence from the Commissioner of Heritage (or the Sabah or Sarawak museum authority), or written confirmation that the item is not a heritage item'),
    notes: 'Section 83 of the National Heritage Act 2005 forbids exporting a heritage item without a licence from the Commissioner of Heritage, and the licence is refused for an item of national importance. The Prohibition of Exports Order applies this to antiquities and heritage items in HS chapter 97; Sabah and Sarawak antiquities fall under the state museums.',
    applies: 'Heritage items and antiquities may be exported only with a licence from the Commissioner of Heritage.', subject: 'an antiquity or heritage item' }),
  goods({ id: 'MY-BIOLOGICAL-MATERIALS', controlId: 'biological_materials', title: 'Permit or notification for pathogens, human tissue, living modified organisms or biological resources', scope: 'Pathogens, human tissue and specimens, living modified organisms, biological resources', category: 'culture', sourceId: 'biological-materials', relatedSourceIds: ['strategic-trade', 'maqis'],
    evidence: permit('Ministry of Health export permit (human tissue, pathogens), acknowledgement of notification to the National Biosafety Board (living modified organisms), or the access and benefit-sharing permit under which the resource was collected, as applicable'),
    notes: 'Section 9 of the Prevention and Control of Infectious Diseases Act 1988 allows human remains, tissues and pathogenic organisms to be exported only as its regulations provide (a Ministry of Health permit). Sections 22 and 23 of the Biosafety Act 2007 require prior notification to the National Biosafety Board before a living modified organism is exported. Biological resources need an access permit when they are collected. Microorganisms also fall under MAQIS, and many pathogens and toxins are strategic items.',
    applies: 'Pathogens, human tissue, living modified organisms and biological resources may be exported only with the relevant permit or notification.', subject: 'a pathogen, human tissue, living modified organism or biological resource' }),

  // ================= duties and excise =================
  goods({ id: 'MY-EXCISE-GOODS', controlId: 'excise_goods', title: 'Excise control on exported alcohol, tobacco products and vape liquids', scope: 'Liquor, manufactured tobacco, e-cigarette liquids', category: 'fiscal', severity: 'high', sourceId: 'excise-act', relatedSourceIds: ['smoking-products-act', 'customs-export'],
    evidence: { kind: 'external_filing', label: 'Customs approval to remove the goods from the licensed premises or warehouse for export, or the drawback claim reference', referenceLabel: 'Customs approval / claim reference', expiry: false },
    notes: 'Under the Excise Act 1976 excisable goods are made under a manufacturing licence and stored in a licensed warehouse, and may be removed without duty for export. Drawback of duty already paid must be noted on the export declaration and claimed within six months of export (minimum RM200). Tobacco and vape products made or distributed in Malaysia are registered under the Control of Smoking Products for Public Health Act 2024, which does not itself create an export permit.',
    applies: 'Excisable goods leave licensed premises for export under Customs control.', subject: 'an excisable good' }),

  // ================= transport and packaging =================
  {
    id: 'MY-TRANSPORT-DOCUMENT', title: 'Carrier transport document for the selected mode', jurisdiction: 'Malaysia', scope: 'All exports', category: 'transport',
    severity: 'high', requiredInputs: ['shipment.mode'],
    evidence: { kind: 'external_filing', label: 'Carrier-issued transport document (Air Waybill, Bill of Lading or sea waybill, road consignment note, or courier waybill)', referenceLabel: 'AWB / B/L / consignment note number', expiry: false },
    sourceId: 'matrade-docs', effective: null, lastReviewed: L,
    notes: 'Air: Air Waybill. Sea: Bill of Lading or sea waybill. Land: road consignment note from the haulier. Courier: courier air waybill. The document is issued by the carrier or forwarder after booking.',
    limitations: 'TradeGrid records the reference the user enters; it does not book carriers or verify issuance.',
    evaluate: evaluateTransportDocument
  },
  {
    id: 'MY-DANGEROUS-GOODS-TRANSPORT', title: 'Dangerous goods classified, packed and declared to the carrier', jurisdiction: 'Malaysia / international', scope: 'Goods with a UN number, including lithium batteries', category: 'transport',
    severity: 'critical', requiredInputs: ['shipment.screening.dangerousGoods', 'shipment.mode', 'products[].hsCode'],
    evidence: { kind: 'external_filing', label: 'Dangerous goods declaration accepted by the carrier (Shipper\'s Declaration for air, IMDG dangerous goods declaration for sea), with the safety data sheet', referenceLabel: 'UN number(s) / declaration reference', expiry: false },
    sourceId: 'dg-air', relatedSourceIds: ['dg-sea', 'class-regs'], effective: null, lastReviewed: L,
    notes: 'The shipper is responsible for classifying, packing, marking, labelling and documenting dangerous goods. By air, Civil Aviation Directive 18 applies the ICAO Technical Instructions: two signed copies of the dangerous goods transport document, and staff trained under a programme approved by the Civil Aviation Authority of Malaysia. By sea the IMDG Code applies and the port wants advance notice. There is no shipper permit. Lithium cells and batteries are always dangerous goods, including when packed with or contained in equipment.',
    limitations: 'TradeGrid does not classify dangerous goods or check packing instructions. HS headings shown are indicators only; the safety data sheet and a trained dangerous-goods person decide.',
    evaluate: evaluateDangerousGoods
  },
  {
    id: 'MY-WOOD-PACKAGING-ISPM15', title: 'Solid-wood packaging treated and marked to ISPM 15', jurisdiction: 'International standard applied by importing countries', scope: 'Shipments using solid-wood pallets, crates, boxes or dunnage', category: 'transport',
    severity: 'medium', requiredInputs: ['shipment.screening.woodPackaging'],
    evidence: { kind: 'external_filing', label: 'Treatment certificate or supplier confirmation that all solid-wood packaging carries the ISPM 15 mark from an accredited treatment provider', referenceLabel: 'Treatment provider / certificate reference', expiry: false },
    sourceId: 'ispm15', relatedSourceIds: ['plant-quarantine'], effective: null, lastReviewed: L,
    notes: 'Importing countries reject, treat or destroy consignments on unmarked solid-wood packaging at the exporter\'s cost. In Malaysia the Department of Agriculture accredits treatment providers under its heat-treatment (MAHTAS) and fumigation (MAFAS) schemes. Plywood, particle board and other processed wood, and plastic or metal pallets, are outside the standard.',
    limitations: 'TradeGrid cannot see the packaging. The answer is the exporter\'s self-declaration.',
    evaluate: evaluateWoodPackaging
  },

  // ================= origin =================
  {
    id: 'MY-PREFERENTIAL-ORIGIN', title: 'Proof of origin for a preferential tariff claim under a trade agreement', jurisdiction: 'Malaysia and the agreement partner', scope: 'Shipments where the buyer will claim a preferential tariff', category: 'origin',
    severity: 'high', requiredInputs: ['shipment.originClaim', 'shipment.destinationCountry', 'products[].hsCode', 'products[].countryOfOrigin'],
    evidence: permit('Certificate of origin for the selected agreement issued through MITI ePCO (Cost Analysis approved first), or an origin declaration by an approved or certified exporter where the agreement allows self-certification', 'Certificate of origin reference / exporter authorisation number'),
    sourceId: 'atiga-origin', relatedSourceIds: ['customs-roo'], effective: null, lastReviewed: L,
    notes: `Malaysia has ${AGREEMENTS.filter(a => a.status === 'in_force').length} agreements in force in this ruleset. Applications are made online through ePCO: the applicant confirms the HS code, checks the tariff schedule and obtains an approved Cost Analysis, then applies for the form of the chosen agreement. Where two agreements cover the destination, compare the tariff rate and the origin rule for each product.`,
    limitations: 'TradeGrid does not determine origin qualification, apply product-specific rules or compare tariff rates. The importing country\'s customs authority decides whether the claim is accepted.',
    evaluate: evaluatePreferentialOrigin
  },
  {
    id: 'MY-NON-PREFERENTIAL-ORIGIN', title: 'Non-preferential certificate of origin', jurisdiction: 'Malaysia', scope: 'Shipments where the buyer or destination asks for proof of origin without a tariff preference', category: 'origin',
    severity: 'medium', requiredInputs: ['shipment.originClaim'],
    evidence: permit('Non-preferential certificate of origin issued by a chamber of commerce or trade association appointed by MITI (by MITI itself for goods bound for the United States)', 'Certificate number', false),
    sourceId: 'non-preferential-co', effective: null, lastReviewed: L,
    notes: 'Chambers and associations appointed by MITI, for example the Federation of Malaysian Manufacturers, issue non-preferential certificates of origin on application, usually against the invoice, packing list and export declaration. According to press reports MITI has been the only issuer for goods bound for the United States since 6 May 2025.',
    limitations: 'Confirmed through secondary sources only. TradeGrid does not issue certificates of origin.',
    evaluate: evaluateNonPreferentialOrigin
  },

  // ================= finance and tax (continuing obligations) =================
  {
    id: 'MY-BNM-EXPORT-PROCEEDS', title: 'Export proceeds received in Malaysia within six months', jurisdiction: 'Malaysia', scope: 'All exports of goods by residents', category: 'fiscal',
    severity: 'info', requiredInputs: ['shipment.departureDate', 'shipment.paymentTerms'],
    evidence: advisory('Bank credit advice or statement showing the export proceeds received in Malaysia, matched to this invoice'),
    sourceId: 'bnm-fep', effective: '2025-10-01', lastReviewed: L,
    notes: 'Foreign Exchange Policy Notice 7 requires a resident exporter to receive the proceeds in Malaysia in full, in ringgit or foreign currency, by the contract date and no later than six months from the date of shipment. Up to 24 months is allowed only in the circumstances the Notice lists; an extension is requested on Form EX-EXT. There is no rule to convert the proceeds to ringgit.',
    limitations: 'Information only. TradeGrid does not track payments.',
    evaluate: shipment => {
      const departure = shipment.shipment?.departureDate
      const due = departure && !Number.isNaN(Date.parse(departure)) ? (() => { const d = new Date(`${departure}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 6); return d.toISOString().slice(0, 10) })() : null
      return APPLIES(`Export proceeds must be received in Malaysia in full within six months of shipment${due ? ` (by ${due} if the goods leave on the planned date)` : ''}.`, departure ? [] : ['shipment.departureDate'])
    }
  },
  {
    id: 'MY-LHDN-E-INVOICE', title: 'e-Invoice issued for the export sale', jurisdiction: 'Malaysia', scope: 'Exporters within the mandatory e-Invoice phases', category: 'fiscal',
    severity: 'info', requiredInputs: ['invoiceNumber'],
    evidence: advisory('MyInvois validation reference (unique identifier number) for the e-Invoice that matches this commercial invoice'),
    sourceId: 'lhdn-einvoice', effective: '2024-08-01', lastReviewed: L,
    notes: 'The commercial invoice produced here is a trade document. A business within a mandatory e-Invoice phase must also issue the invoice through MyInvois. All phases had started by 1 January 2026; businesses with annual turnover below RM3 million are exempt according to the Inland Revenue Board\'s published timeline. For a foreign buyer without a Malaysian tax number the general number EI00000000020 is used.',
    limitations: 'Information only. TradeGrid does not connect to MyInvois and does not know which phase the exporter falls in.',
    evaluate: () => APPLIES('An export sale is a transaction for which an e-Invoice must be issued once the exporter is within the mandatory phase.')
  },

  // ================= destination =================
  {
    id: 'DEST-IMPORT-REQUIREMENTS', title: 'Destination import requirements and importer handoff', jurisdiction: 'Destination country', scope: 'All destinations; coverage tier depends on the country', category: 'destination',
    severity: 'high', requiredInputs: ['shipment.destinationCountry', 'buyer.companyName'],
    evidence: handoff('Importer or broker confirmation of destination import permit and clearance arrangements (user-reported handoff record)', 'Import permit / declaration reference (if provided by the importer)'),
    // The cited source is Singapore Customs guidance, so it is shown only for shipments to Singapore.
    sourceId: 'sg-import-permit', sourceOnlyFor: ['Singapore'], effective: '2026-02-23', lastReviewed: L,
    notes: `Singapore was reviewed against Singapore Customs guidance. ${Object.keys(DESTINATION_COVERAGE).length - 1} other destinations carry importer-handoff profiles that say what the buyer will ask for.`,
    limitations: 'Only Singapore was reviewed against the destination\'s customs authority. Handoff profiles must be confirmed with the importer or a licensed broker. Any destination without a profile is unsupported and requires manual review.',
    evaluate: evaluateDestination
  },
  {
    id: 'DEST-EU-EUDR', title: 'EU Deforestation Regulation data for the EU operator', jurisdiction: 'European Union', scope: 'Palm oil, rubber, wood, cocoa, coffee, soya and cattle products entering the EU', category: 'destination',
    severity: 'critical', requiredInputs: ['shipment.destinationCountry', 'products[].hsCode'],
    evidence: handoff('Geolocation of every plot of production, evidence of no deforestation after 31 December 2020 and of legal production, handed to the EU operator; the operator\'s due diligence statement reference number', 'Due diligence statement reference number'),
    sourceId: 'eu-eudr', effective: '2026-12-30', lastReviewed: L,
    notes: 'The Regulation applies from 30 December 2026 to large and medium operators and from 30 June 2027 to other micro and small operators. Malaysia is classified as standard risk. The EU operator files the due diligence statement, but cannot do so without plot-level data from the supply chain.',
    limitations: 'HS headings follow Annex I of the Regulation at heading level and are indicative; some entries apply only to part of a heading. TradeGrid does not collect geolocation data or file statements.',
    evaluate: shipment => evaluateDestinationGoods(shipment, { countries: EU_MEMBERS, regionLabel: 'an EU member state', table: HS_INDICATORS.eudr, subject: 'a product covered by the EU Deforestation Regulation', applies: 'the goods are relevant products under the EU Deforestation Regulation, so the EU operator needs plot geolocation and deforestation-free and legality evidence before the goods can be placed on the EU market.' })
  },
  {
    id: 'DEST-EU-CBAM', title: 'EU CBAM embedded-emissions data for the declarant', jurisdiction: 'European Union', scope: 'Iron and steel, aluminium, cement, fertilisers, hydrogen and electricity entering the EU', category: 'destination',
    severity: 'high', requiredInputs: ['shipment.destinationCountry', 'products[].hsCode'],
    evidence: handoff('Embedded-emissions data for the installation that made the goods (registered in the CBAM Registry operator portal where used) shared with the EU importer\'s authorised CBAM declarant', 'CBAM installation or declarant reference'),
    sourceId: 'eu-cbam', effective: '2026-01-01', lastReviewed: L,
    notes: 'The definitive CBAM regime has applied since 1 January 2026. EU importers above the threshold must be authorised CBAM declarants and need verified emissions data from the producer; without it default values are used, which usually cost the buyer more.',
    limitations: 'HS headings follow Annex I of the Regulation at heading level and are indicative. TradeGrid does not calculate embedded emissions.',
    evaluate: shipment => evaluateDestinationGoods(shipment, { countries: EU_MEMBERS, regionLabel: 'an EU member state', table: HS_INDICATORS.cbam, subject: 'a CBAM good', applies: 'the goods are CBAM goods, so the EU importer\'s authorised declarant needs the embedded-emissions data of the producing installation.' })
  },
  {
    id: 'DEST-US-FDA-FOOD', title: 'US FDA food facility registration and Prior Notice', jurisdiction: 'United States', scope: 'Food for humans or animals entering the United States', category: 'destination',
    severity: 'critical', requiredInputs: ['shipment.destinationCountry', 'shipment.productCategory', 'products[].hsCode'],
    evidence: handoff('FDA food facility registration number for the manufacturer, given to the importer; Prior Notice confirmation number for the consignment', 'FDA registration / Prior Notice confirmation number'),
    sourceId: 'us-fda-food', effective: null, lastReviewed: L,
    notes: 'The facility that manufactures, processes, packs or holds the food must be registered with FDA and renew the registration every two years. Prior Notice must be filed before arrival (at least 8 hours before for sea, 4 for air and 2 for road). The US importer must also verify the foreign supplier and will ask for food-safety records.',
    limitations: 'TradeGrid does not file Prior Notice or check registration status.',
    evaluate: shipment => evaluateDestinationFood(shipment, { countries: ['United States'], regionLabel: 'the United States', applies: 'Food entering the United States must come from an FDA-registered facility and be covered by a Prior Notice filed before arrival.', ask: 'The shipment may contain food. Confirm whether any line is food for humans or animals; if so FDA registration and Prior Notice apply.' })
  },
  {
    id: 'DEST-CN-GACC-FOOD', title: 'GACC registration of the food manufacturer for China', jurisdiction: 'China', scope: 'Food entering China', category: 'destination',
    severity: 'critical', requiredInputs: ['shipment.destinationCountry', 'shipment.productCategory', 'products[].hsCode'],
    evidence: handoff('GACC overseas manufacturer registration number for the facility, valid for the product category and shown on the packaging', 'GACC registration number'),
    sourceId: 'cn-gacc', effective: '2026-06-01', lastReviewed: L,
    notes: 'Overseas manufacturers of food for China must be registered with the General Administration of Customs of China. Decree 280 replaced Decree 248 from 1 June 2026; existing registrations carry over. Some products move only under a bilateral protocol from approved facilities, for example fresh durian and edible bird\'s nest.',
    limitations: 'Confirmed through secondary sources; the GACC text was not read for this ruleset. TradeGrid does not check registration status.',
    evaluate: shipment => evaluateDestinationFood(shipment, { countries: ['China'], regionLabel: 'China', applies: 'Food entering China must come from a manufacturer registered with GACC for that product category.', ask: 'The shipment may contain food. Confirm whether any line is food; if so the manufacturer must be registered with GACC.' })
  }
]

export const ruleById = id => rules.find(rule => rule.id === id)
const sourcesFor = rule => [rule.sourceId, ...(rule.relatedSourceIds || [])].map(sourceById).filter(Boolean)

/** Rule metadata without the evaluator, with its sources resolved (used by the API and the register page). */
export const describeRule = ({ evaluate: _evaluate, ...rule }) => ({ ...rule, source: sourceById(rule.sourceId), sources: sourcesFor(rule) })

export const registerStats = () => ({
  rules: rules.length, sources: regulationSources.length, agencies: new Set(regulationSources.map(source => source.agency)).size,
  controls: CONTROLS.length, agreements: AGREEMENTS.filter(a => a.status === 'in_force').length, destinations: Object.keys(DESTINATION_COVERAGE).length
})

/**
 * Evaluate every rule against a shipment record. Pure function.
 * Returns { version, reviewed, evaluatedAt, coverage, information, summary, results:[{ruleId, title, severity, category, applicability, reason, missing, hints, evidence, source, sources}] }
 */
export function evaluateShipment(shipment, { now = new Date() } = {}) {
  const results = rules.map(rule => {
    let outcome
    try { outcome = rule.evaluate(shipment) } catch (error) { outcome = UNKNOWN(`Rule could not be evaluated: ${error.message}`) }
    // A source that was reviewed for one destination must not be presented as the legal basis for another.
    const cite = !rule.sourceOnlyFor || rule.sourceOnlyFor.includes(shipment.shipment?.destinationCountry)
    return {
      ruleId: rule.id, title: rule.title, severity: rule.severity, category: rule.category, jurisdiction: rule.jurisdiction, scope: rule.scope,
      applicability: outcome.applicability, reason: outcome.reason, missing: outcome.missing || [], hints: outcome.hints || [],
      requiredInputs: rule.requiredInputs, evidence: rule.evidence, notes: rule.notes, limitations: rule.limitations,
      source: cite ? sourceById(rule.sourceId) : null, sources: cite ? sourcesFor(rule) : [], effective: cite ? rule.effective : null, lastReviewed: rule.lastReviewed
    }
  })
  const destination = shipment.shipment?.destinationCountry
  const tier = DESTINATION_COVERAGE[destination]?.tier || (destination ? 'unsupported' : 'unknown')
  const info = completenessIssues(shipment)
  const gated = results.filter(r => r.evidence.kind !== 'advisory')
  return {
    version: RULESET_VERSION, reviewed: RULESET_REVIEWED, evaluatedAt: now.toISOString(),
    coverage: { destination: destination || null, tier, note: DESTINATION_COVERAGE[destination]?.note || (destination ? 'Unsupported destination: manual review required.' : 'Destination not yet selected.'), productCategory: shipment.shipment?.productCategory || null },
    information: { complete: info.length === 0, issues: info },
    summary: { rules: results.length, applies: gated.filter(r => r.applicability === 'applies').length, unknown: gated.filter(r => r.applicability === 'unknown').length, notApplicable: gated.filter(r => r.applicability === 'not_applicable').length, advisory: results.length - gated.length },
    results
  }
}

/**
 * Which regimes an HS code points to, without a shipment (used by the HS lookup tool).
 * Returns { valid, code, hits: [{ ruleId, strength, prefix, label }] }, strongest and most specific first.
 */
export function screenHsCode(hsCode, { destination = '' } = {}) {
  if (!hsCodeSyntaxOk(hsCode)) return { valid: false, code: normalizeHsCode(hsCode), hits: [] }
  const code = normalizeHsCode(hsCode)
  const hits = hsControlHints(code).map(hint => ({ ruleId: hint.ruleId, strength: hint.strength, prefix: hint.prefix, label: hint.label }))
  const flag = (table, ruleId, label) => { const hit = indicator(code, table); if (hit) hits.push({ ruleId, strength: hit.strength, prefix: hit.prefix, label }) }
  flag(HS_INDICATORS.plantOrAnimal, 'MY-MAQIS-PLANT-ANIMAL', 'Plant or animal quarantine')
  flag(HS_INDICATORS.exportDuty, 'MY-EXPORT-DUTY', 'Export duty')
  flag(HS_INDICATORS.strategic, 'MY-STA-STRATEGIC-ITEMS', 'Strategic items are often classified here')
  flag(HS_INDICATORS.dangerousGoods, 'MY-DANGEROUS-GOODS-TRANSPORT', 'Dangerous goods for transport')
  if (['28', '29', '38'].includes(code.slice(0, 2))) hits.push({ ruleId: 'MY-CHEMICALS-SCREENING', strength: 'strong', prefix: code.slice(0, 2), label: 'Chemical control lists' })
  if (EU_MEMBERS.includes(destination)) { flag(HS_INDICATORS.eudr, 'DEST-EU-EUDR', 'EU Deforestation Regulation'); flag(HS_INDICATORS.cbam, 'DEST-EU-CBAM', 'EU CBAM') }
  const food = indicator(code, HS_INDICATORS.food)
  if (food && destination === 'United States') hits.push({ ruleId: 'DEST-US-FDA-FOOD', strength: food.strength, prefix: food.prefix, label: 'Food entering the United States' })
  if (food && destination === 'China') hits.push({ ruleId: 'DEST-CN-GACC-FOOD', strength: food.strength, prefix: food.prefix, label: 'Food entering China' })
  hits.sort((a, b) => (a.strength === b.strength ? b.prefix.length - a.prefix.length : a.strength === 'strong' ? -1 : 1))
  return { valid: true, code, hits }
}

/** Human-readable diff between two evaluation snapshots (used when a shipment is re-assessed). */
export function explainEvaluationChanges(previous, next) {
  if (!previous) return []
  const changes = []
  if (previous.version !== next.version) changes.push({ type: 'ruleset', message: `Ruleset changed from ${previous.version} to ${next.version}.` })
  const before = new Map((previous.results || []).map(r => [r.ruleId, r]))
  for (const result of next.results) {
    const old = before.get(result.ruleId)
    if (!old) changes.push({ type: 'rule-added', ruleId: result.ruleId, message: `New rule ${result.ruleId} (${result.title}) is now evaluated: ${result.applicability}.` })
    else if (old.applicability !== result.applicability) changes.push({ type: 'applicability', ruleId: result.ruleId, message: `${result.title}: ${old.applicability} → ${result.applicability}.` })
    before.delete(result.ruleId)
  }
  for (const [ruleId, old] of before) changes.push({ type: 'rule-removed', ruleId, message: `Rule ${ruleId} (${old.title}) is no longer part of the ruleset.` })
  return changes
}
