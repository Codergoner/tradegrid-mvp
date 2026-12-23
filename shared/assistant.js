// Documentation assistant: static, reviewed guidance plus deterministic explanations derived from the rules engine.
// No AI provider is wired in. Everything returned here is labelled as static guidance with its source review date.
import { rules, regulationSources, RULESET_VERSION, RULESET_REVIEWED } from './rules.js'
import { EVIDENCE_STATUS_LABELS, INCOTERMS } from './reference.js'

export const ASSISTANT_PROVIDER = { id: 'static', label: 'Static guidance library (no AI provider configured)', live: false }

export const fieldGuide = {
  'exporter.registrationNumber': 'The SSM business registration number of the exporting company. It appears on the K2 declaration and commercial documents.',
  'shipment.incoterm': 'The ICC Incoterms® 2020 rule agreed with the buyer. FAS, FOB, CFR and CIF are only for sea or inland-waterway transport; use FCA, CPT, CIP, DAP, DPU, DDP or EXW for air, land and courier.',
  'shipment.namedPlace': 'The place that completes the trade term, for example "FOB Port Klang" or "DAP 71 Ubi Road 1, Singapore".',
  'shipment.departurePoint': 'The Malaysian port, airport or land border post where the goods leave the country. Needed for the export declaration.',
  'shipment.preferentialTariff': 'Set when the buyer will claim a reduced tariff under a trade agreement. It adds the preferential origin requirement; it does not confirm eligibility.',
  'shipment.originClaim': 'Choose the trade agreement the buyer will claim under, a non-preferential certificate of origin if the buyer only needs proof of where the goods were made, or none. Only agreements that cover the destination are offered.',
  'shipment.exportProcedure': 'How the goods leave Malaysia: a standard export, from a free zone, from a licensed manufacturing warehouse, a re-export of imported goods, or transhipment. It decides which customs form the checklist asks for.',
  'shipment.screening.dangerousGoods': 'Whether any item is classified as dangerous goods for transport (it has a UN number). Lithium batteries, aerosols, paints, perfumes and many chemicals are. The carrier needs a dangerous goods declaration.',
  'shipment.screening.woodPackaging': 'Whether any pallet, crate, box or dunnage is made of solid wood. Most countries require it to be treated and stamped under ISPM 15. Plywood and other processed wood are exempt.',
  'shipment.screening.halalClaim': 'Whether the goods, their labels or the documents describe them as halal. In Malaysia a halal description needs certification from JAKIM, a state religious authority or a recognised foreign body.',
  'shipment.screening.healthCertificateRequested': 'Whether the buyer or the destination country asks for a health certificate or certificate of free sale for food. The Ministry of Health issues these on application.',
  'products[].screening.controls': 'Licensing regimes that attach to this kind of goods. TradeGrid suggests them from the HS code: a specific heading (for example 1511, palm oil) makes the rule apply; a broader one asks you to confirm. Your answer is a self-declaration and is recorded with the shipment.',
  'shipment.screening.strategicGoods': 'Whether any item (or its technology) may be on the Strategic Trade (Strategic Items) List 2025 or is going to a controlled end-user. Classification follows the item description, not the HS code.',
  'shipment.screening.restrictedGoodsChecked': 'Whether someone has checked every line against the Customs (Prohibition of Exports) Order schedules. Record who checked and when under the requirement.',
  'shipment.screening.plantOrAnimalMaterial': 'Whether any line contains plants, plant products, animals, animal products, fish or regulated agricultural material that MAQIS may control.',
  'products[].hsCode': 'Harmonized System code, 6 to 10 digits. TradeGrid only checks the format. The classification itself must be confirmed with Customs or a licensed agent.',
  'products[].netWeight': 'Total net weight of this product line (all units together), not the weight of a single unit.',
  'products[].grossWeight': 'Total gross weight of this product line including packaging. It cannot be less than the net weight.',
  'products[].packageCount': 'Number of packages used by this line. If two lines share a package, count it on one line only so totals are not doubled.',
  'zeroValueReason': 'Goods with a zero unit price need an explicit reason (sample, warranty replacement, return, free of charge) so the invoice is not misleading.',
  'evidence.reportedState': 'What you know about the external step (filed, issued, accepted). It is recorded as your report; a reviewer in your organisation verifies it. TradeGrid never confirms it with the authority.'
}

export const workflowGuide = [
  { topic: 'Workflow', text: 'Create shipment → enter products → evaluate requirements → prepare documents → record supporting evidence → submit for internal review → reviewer verifies evidence and approves the document package → download the package.' },
  { topic: 'Readiness states', text: 'Information complete (all required fields filled) is different from internal documents finalised, which is different from user-reported filings, which is different from reviewer-verified evidence. None of them is customs clearance.' },
  { topic: 'Material changes', text: 'Changing parties, goods, charges or routing creates a new material revision: verified evidence returns to pending review, approvals are superseded and finalised documents are marked as superseded until regenerated.' },
  { topic: 'Unknown requirements', text: 'When the engine cannot determine applicability it reports "unknown". Fill in the screening answers or ask a reviewer to mark the requirement not applicable with a written reason. Unknown never counts as a pass.' }
]

export const suggestedQuestions = {
  forwarder: ['Which transport document will you issue and when will the reference be available?', 'Will you lodge the K2 declaration as our agent, and what do you need from us?', 'Are there packaging, labelling or pallet requirements for this destination?'],
  customs: ['Is this HS classification correct for the goods as described?', 'Do any of these lines appear in the current Prohibition of Exports Order schedules?', 'Which supporting documents must accompany the K2 declaration for this shipment?'],
  miti: ['Is any item or technology on the Strategic Items List 2025, and which permit type applies?', 'Which Cost Analysis and documents are required for the e-Form D application in ePCO?'],
  maqis: ['Does this product and destination require an export permit, phytosanitary or health certificate?', 'Is exporter registration with MAQIS required for these goods?'],
  importer: ['Who will apply for the import permit or declaration in your country, and what do you need from us?', 'Are there labelling, registration or licensing requirements for these goods on your side?']
}

const sourceLine = source => (source ? `${source.agency}: ${source.title} (${source.url}; reviewed ${source.reviewed}).` : '')

/** Explains why each requirement has its current applicability and what to do next. Pure function over a presented shipment. */
export function explainShipment(view) {
  const requirements = (view?.requirements || []).map(r => {
    const rule = rules.find(x => x.id === r.ruleId)
    const status = r.evidence?.status || 'not_assessed'
    const nextStep = r.applicability === 'not_applicable' ? 'No action needed unless the reviewer disagrees with the engine\'s reason.'
      : r.missing?.length ? `Fill in: ${r.missing.join(', ')}. The engine cannot assess this requirement until those inputs exist.`
        : r.applicability === 'unknown' ? 'Answer the screening questions or ask a reviewer to decide and record the reason.'
          : status === 'verified' ? 'Verified by a reviewer in your organisation at the current revision.'
            : ['evidence_uploaded', 'pending_review'].includes(status) ? 'Waiting for a reviewer to verify the evidence.'
              : status === 'rejected' ? `Rejected: ${r.evidence?.reviewerComment || 'see reviewer comment'}. Correct and resubmit.`
                : `Record the evidence: ${rule?.evidence?.label || 'supporting record'}.`
    return { ruleId: r.ruleId, title: r.title, applicability: r.applicability, why: r.reason, evidenceStatus: status, evidenceStatusLabel: EVIDENCE_STATUS_LABELS[status], nextStep, limitation: rule?.limitations, citation: sourceLine(r.source), sourceReviewed: r.source?.reviewed || null }
  })
  const outstanding = requirements.filter(r => !['verified', 'not_applicable'].includes(r.evidenceStatus) && r.applicability !== 'not_applicable')
  const missingInfo = view?.information?.issues || []
  return {
    provider: ASSISTANT_PROVIDER, rulesetVersion: view?.evaluation?.rulesetVersion || RULESET_VERSION, rulesetReviewed: RULESET_REVIEWED,
    summary: missingInfo.length ? `${missingInfo.length} required field(s) are missing and ${outstanding.length} requirement(s) still need evidence or review.` : outstanding.length ? `All required information is entered. ${outstanding.length} requirement(s) still need evidence or review.` : 'All requirements are verified or not applicable at the current revision.',
    outstanding, missingInformation: missingInfo.slice(0, 20), requirements,
    disclaimer: 'Deterministic explanation generated from the stored shipment and ruleset. It is not legal advice and does not replace confirmation by the responsible authority or a licensed agent.'
  }
}

export function answerTopic(topic) {
  const incoterm = INCOTERMS[topic]
  if (incoterm) return { topic, text: `${topic} (${incoterm.label}) is an ICC Incoterms® 2020 rule for ${incoterm.modes.length === 1 ? 'sea and inland-waterway transport only' : 'any mode of transport'}. Confirm the named place and the division of costs and risk with your buyer.`, citation: sourceLine(regulationSources.find(s => s.id === 'icc-incoterms')) }
  if (fieldGuide[topic]) return { topic, text: fieldGuide[topic], citation: '' }
  const rule = rules.find(r => r.id === topic)
  if (rule) return { topic, text: `${rule.title}. ${rule.notes} Limitation: ${rule.limitations}`, citation: sourceLine(regulationSources.find(s => s.id === rule.sourceId)) }
  return null
}

export const staticLibrary = () => ({ provider: ASSISTANT_PROVIDER, rulesetVersion: RULESET_VERSION, rulesetReviewed: RULESET_REVIEWED, fieldGuide, workflowGuide, suggestedQuestions, sources: regulationSources })
