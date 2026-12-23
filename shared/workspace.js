// Legacy helpers retained for the read-only sample API (server/api.js) and the customs worksheet.
// They now run on the current model. Nothing here persists data.
import { normalizeShipmentInput, structuralIssues, completenessIssues } from './shipment.js'
import { legacyToShipment, legacyRecords } from './legacy.js'
import { evaluateShipment } from './rules.js'

const isLegacy = data => data?.products?.[0]?.cartonCount !== undefined || (data?.id !== undefined && data?.reference === undefined)

/** Validates and canonicalises a record (legacy or current shape). Throws on structural problems. */
export function normalizeShipment(data) {
  const record = isLegacy(data) ? legacyToShipment(data).shipment : normalizeShipmentInput(data)
  const issues = structuralIssues(record)
  if (issues.length) throw Object.assign(new Error(issues[0].label), { fields: issues.map(i => i.path) })
  const complete = completenessIssues(record).length === 0
  const evaluation = evaluateShipment(record)
  return { ...record, id: record.reference, status: complete ? 'Needs review' : 'Needs info', readiness: { information: complete ? 'complete' : 'incomplete', unknownRules: evaluation.results.filter(r => r.applicability === 'unknown').length }, createdAt: data?.createdAt }
}

export function importWorkspace(value) {
  const records = legacyRecords(value)
  if (records.length > 100) throw new Error('Choose a backup with at most 100 shipments.')
  const ids = new Set()
  return records.map(data => {
    const record = normalizeShipment(data)
    if (!record.id || ids.has(record.id)) throw new Error('Every shipment needs a unique ID.')
    ids.add(record.id)
    return record
  })
}
