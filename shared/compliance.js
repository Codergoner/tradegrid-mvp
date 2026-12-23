// Compatibility layer for modules written against the prototype checklist API.
// New code should import from ./rules.js directly.
import { evaluateShipment, regulationSources as sources, RULESET_VERSION, RULESET_REVIEWED } from './rules.js'
import { legacyToShipment } from './legacy.js'

export const REGULATION_VERSION = RULESET_VERSION
export const LAST_VERIFIED = RULESET_REVIEWED
export const regulationSources = sources

const STATUS = { applies: 'Needs Info', not_applicable: 'Not Applicable', unknown: 'Review Required' }
const isLegacy = data => data?.products?.[0]?.cartonCount !== undefined || (data?.id !== undefined && data?.reference === undefined)

/** Builds a checklist-shaped view from the rules engine. Accepts legacy or current records. */
export function buildComplianceChecklist(data) {
  const record = isLegacy(data) ? legacyToShipment(data).shipment : data
  const evaluation = evaluateShipment(record)
  const items = evaluation.results.map(result => ({
    name: result.title, description: result.reason, status: STATUS[result.applicability], required: result.applicability !== 'not_applicable',
    sourceId: result.source?.id, detail: result.limitations, applicability: result.applicability, missing: result.missing
  }))
  const warnings = evaluation.results.filter(r => r.applicability === 'unknown').map(r => `${r.title}: ${r.reason}`)
  if (!evaluation.information.complete) warnings.unshift(`${evaluation.information.issues.length} required field(s) are still missing.`)
  return { items, warning: warnings.join(' '), warnings, regulationVersion: RULESET_VERSION, lastVerified: RULESET_REVIEWED, coverage: evaluation.coverage }
}
