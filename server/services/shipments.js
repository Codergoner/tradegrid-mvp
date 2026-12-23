// Shipment domain service: persistence, revisions, material-change invalidation, evaluation and status transitions.
import { now, parseJson } from '../db/index.js'
import { HttpError, badRequest, conflict, newId, notFound, validationError, str } from '../http.js'
import { recordAudit } from '../audit.js'
import { normalizeShipmentInput, structuralIssues, completenessIssues, materialFingerprint, shipmentTotals } from '../../shared/shipment.js'
import { evaluateShipment, explainEvaluationChanges, rules, RULESET_VERSION, RULESET_REVIEWED, RULESET_NOTES } from '../../shared/rules.js'
import { SHIPMENT_STATUS_LABELS, EVIDENCE_STATUS_LABELS, REPORTED_STATES, COUNTRIES, TRANSPORT_MODES, SHIPMENT_STATUSES } from '../../shared/reference.js'

const PRODUCT_COLUMNS = ['name', 'description', 'sku', 'hs_code', 'country_of_origin', 'quantity', 'unit', 'unit_price', 'net_weight', 'gross_weight', 'package_count', 'package_type']
const PRODUCT_KEYS = ['name', 'description', 'sku', 'hsCode', 'countryOfOrigin', 'quantity', 'unit', 'unitPrice', 'netWeight', 'grossWeight', 'packageCount', 'packageType']

// ---------- ruleset registration ----------
export function ensureRulesetRegistered(db) {
  if (!db.get('SELECT version FROM ruleset_versions WHERE version = ?', RULESET_VERSION)) {
    db.run('INSERT INTO ruleset_versions (version, reviewed_on, notes, rules_json, first_seen_at) VALUES (?, ?, ?, ?, ?)', RULESET_VERSION, RULESET_REVIEWED, RULESET_NOTES, JSON.stringify(rules.map(({ evaluate, ...rule }) => rule)), now())
  }
}

// ---------- loading & presenting ----------
function loadRow(db, auth, id) {
  const row = db.get('SELECT * FROM shipments WHERE id = ? AND organization_id = ?', id, auth.organizationId)
  if (!row) throw notFound('Shipment not found.')
  return row
}
function loadProducts(db, shipmentId) {
  return db.all('SELECT * FROM shipment_products WHERE shipment_id = ? ORDER BY position', shipmentId).map(row => ({
    id: row.id, ...Object.fromEntries(PRODUCT_KEYS.map((key, i) => [key, row[PRODUCT_COLUMNS[i]]])), screening: parseJson(row.screening_json, {})
  }))
}
export function recordFromRow(db, row) {
  const data = parseJson(row.data_json, {})
  return { ...data, reference: row.reference, invoiceNumber: row.invoice_number, products: loadProducts(db, row.id) }
}
function latestEvaluation(db, shipmentId) {
  const row = db.get('SELECT * FROM requirement_evaluations WHERE shipment_id = ? ORDER BY evaluated_at DESC, rowid DESC LIMIT 1', shipmentId)
  return row ? { id: row.id, rulesetVersion: row.ruleset_version, materialRevision: row.material_revision, evaluatedAt: row.evaluated_at, evaluatedBy: row.evaluated_by, changes: parseJson(row.changes_json, []), snapshot: parseJson(row.snapshot_json, null) } : null
}
function userName(db, id) { return id ? db.get('SELECT id, name, email FROM users WHERE id = ?', id) || null : null }

export function presentEvidence(db, row, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const attachments = db.all('SELECT * FROM attachments WHERE evidence_id = ? AND deleted_at IS NULL ORDER BY uploaded_at', row.id).map(a => ({ id: a.id, name: a.original_name, contentType: a.content_type, size: a.size_bytes, sha256: a.sha256, uploadedAt: a.uploaded_at, uploadedBy: userName(db, a.uploaded_by) }))
  const expired = Boolean(row.expires_on && row.expires_on < today && !['not_applicable'].includes(row.status))
  const effectiveStatus = expired ? 'action_required' : row.status
  return {
    id: row.id, ruleId: row.rule_id, status: effectiveStatus, storedStatus: row.status, statusLabel: EVIDENCE_STATUS_LABELS[effectiveStatus], expired,
    reportedState: row.reported_state, referenceNumber: row.reference_number, issuedOn: row.issued_on, expiresOn: row.expires_on,
    submitterNote: row.submitter_note, submittedBy: userName(db, row.submitted_by), submittedAt: row.submitted_at,
    reviewedBy: userName(db, row.reviewed_by), reviewedAt: row.reviewed_at, reviewerComment: row.reviewer_comment, notApplicableReason: row.not_applicable_reason,
    materialRevision: row.material_revision, updatedAt: row.updated_at, attachments
  }
}

export function presentDocuments(db, row) {
  return db.all('SELECT id, type, version, state, source_revision, source_material_revision, ruleset_version, sha256, size_bytes, generated_by, generated_at FROM documents WHERE shipment_id = ? ORDER BY type, version DESC', row.id)
    .map(d => ({ id: d.id, type: d.type, version: d.version, state: d.state, sourceRevision: d.source_revision, sourceMaterialRevision: d.source_material_revision, rulesetVersion: d.ruleset_version, sha256: d.sha256, size: d.size_bytes, generatedBy: userName(db, d.generated_by), generatedAt: d.generated_at, superseded: d.source_material_revision < row.material_revision }))
}

export function presentShipment(db, row, { detail = true } = {}) {
  const record = recordFromRow(db, row)
  const totals = shipmentTotals(record)
  const info = completenessIssues(record)
  const base = {
    id: row.id, reference: row.reference, invoiceNumber: row.invoice_number, status: row.status, statusLabel: SHIPMENT_STATUS_LABELS[row.status],
    revision: row.revision, materialRevision: row.material_revision, createdAt: row.created_at, updatedAt: row.updated_at, archivedAt: row.archived_at,
    createdBy: userName(db, row.created_by), updatedBy: userName(db, row.updated_by),
    exporter: record.exporter, buyer: record.buyer, consignee: record.consignee, shipment: record.shipment, charges: record.charges, zeroValueReason: record.zeroValueReason, products: record.products,
    totals, information: { complete: info.length === 0, missingCount: info.length, issues: info }
  }
  if (!detail) return base
  const evaluation = latestEvaluation(db, row.id)
  const evidence = db.all('SELECT * FROM evidence_records WHERE shipment_id = ? ORDER BY rule_id', row.id).map(e => presentEvidence(db, e))
  const documents = presentDocuments(db, row)
  const decisions = db.all('SELECT * FROM review_decisions WHERE shipment_id = ? ORDER BY decided_at DESC, rowid DESC', row.id).map(d => ({ id: d.id, decision: d.decision, comment: d.comment, materialRevision: d.material_revision, rulesetVersion: d.ruleset_version, decidedBy: userName(db, d.decided_by), decidedAt: d.decided_at, supersededAt: d.superseded_at, supersededReason: d.superseded_reason }))
  // `evidenceSpec` is what the rule expects (label, reference label, expiry); `evidence` is the stored record for this shipment.
  // Advisory rules describe continuing obligations (for example record keeping) and never carry an evidence record.
  const requirements = (evaluation?.snapshot?.results || []).map(result => ({ ...result, evidenceSpec: result.evidence, advisory: isAdvisory(result), evidence: isAdvisory(result) ? null : evidence.find(e => e.ruleId === result.ruleId) || null }))
  return {
    ...base,
    evaluation: evaluation ? { id: evaluation.id, rulesetVersion: evaluation.rulesetVersion, rulesetCurrent: evaluation.rulesetVersion === RULESET_VERSION, materialRevision: evaluation.materialRevision, current: evaluation.materialRevision === row.material_revision && evaluation.rulesetVersion === RULESET_VERSION, evaluatedAt: evaluation.evaluatedAt, changes: evaluation.changes, coverage: evaluation.snapshot?.coverage } : null,
    requirements, documents, decisions,
    readiness: readiness(row, requirements, documents, info),
    currentRuleset: { version: RULESET_VERSION, reviewed: RULESET_REVIEWED }
  }
}

const isAdvisory = result => (result?.evidenceSpec || result?.evidence)?.kind === 'advisory' || result?.advisory === true

/** Separates the readiness concepts the brief asks for. Never says "cleared". */
export function readiness(row, allRequirements, documents, infoIssues) {
  const finalDoc = type => documents.find(d => d.type === type && d.state === 'final' && !d.superseded)
  // Advisory obligations are shown to the user but never gate submission or approval.
  const requirements = allRequirements.filter(r => !r.advisory)
  const applicable = requirements.filter(r => r.applicability !== 'not_applicable' || (r.evidence && r.evidence.status !== 'not_applicable'))
  const counts = {}
  for (const r of applicable) counts[r.evidence?.status || 'not_assessed'] = (counts[r.evidence?.status || 'not_assessed'] || 0) + 1
  const unresolvedUnknown = requirements.filter(r => r.applicability === 'unknown' && !['verified', 'not_applicable'].includes(r.evidence?.status)).length
  const blockingForSubmission = applicable.filter(r => ['not_assessed', 'information_missing', 'rejected'].includes(r.evidence?.status || 'not_assessed') || (r.applicability === 'applies' && r.evidence?.status === 'action_required'))
  const blockingForApproval = applicable.filter(r => !['verified', 'not_applicable'].includes(r.evidence?.status))
  return {
    information: { complete: infoIssues.length === 0, missing: infoIssues.length },
    internalDocuments: { invoiceFinal: Boolean(finalDoc('commercial-invoice')), packingListFinal: Boolean(finalDoc('packing-list')), complete: Boolean(finalDoc('commercial-invoice') && finalDoc('packing-list')) },
    requirements: { total: requirements.length, applicable: applicable.length, unresolvedUnknown, byStatus: counts, advisory: allRequirements.filter(r => r.advisory && r.applicability !== 'not_applicable').length },
    canSubmit: row.status !== 'archived' && ['draft', 'changes_requested'].includes(row.status) && infoIssues.length === 0 && blockingForSubmission.length === 0 && Boolean(finalDoc('commercial-invoice') && finalDoc('packing-list')),
    canApprove: row.status === 'ready_for_review' && infoIssues.length === 0 && blockingForApproval.length === 0 && unresolvedUnknown === 0 && Boolean(finalDoc('commercial-invoice') && finalDoc('packing-list')),
    blockingForSubmission: blockingForSubmission.map(r => ({ ruleId: r.ruleId, title: r.title, status: r.evidence?.status || 'not_assessed' })),
    blockingForApproval: blockingForApproval.map(r => ({ ruleId: r.ruleId, title: r.title, status: r.evidence?.status || 'not_assessed' })),
    label: row.status === 'approved' ? 'Document package approved (internal)' : row.status === 'ready_for_review' ? 'Ready for internal review' : infoIssues.length ? 'Information missing' : 'In preparation'
  }
}

// ---------- numbering ----------
function nextReference(db, organizationId, prefix) {
  const year = new Date().getUTCFullYear()
  const count = db.get('SELECT COUNT(*) AS n FROM shipments WHERE organization_id = ?', organizationId).n
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = `${prefix}-${year}-${String(count + 1 + attempt).padStart(4, '0')}`
    if (!db.get('SELECT id FROM shipments WHERE organization_id = ? AND reference = ?', organizationId, candidate)) return candidate
  }
  throw new HttpError(500, 'Could not allocate a shipment reference.')
}
function preferences(db, organizationId) {
  const row = db.get('SELECT preferences_json, exporter_json FROM company_profiles WHERE organization_id = ?', organizationId)
  return { preferences: parseJson(row?.preferences_json, {}), exporter: parseJson(row?.exporter_json, {}) }
}

// ---------- validation ----------
function validateForSave(input) {
  const record = normalizeShipmentInput(input)
  const issues = structuralIssues(record)
  if (issues.length) throw validationError(issues)
  return record
}
function writeProducts(db, shipmentId, products) {
  db.run('DELETE FROM shipment_products WHERE shipment_id = ?', shipmentId)
  products.forEach((product, position) => {
    db.run(`INSERT INTO shipment_products (id, shipment_id, position, ${PRODUCT_COLUMNS.join(', ')}, screening_json) VALUES (?, ?, ?, ${PRODUCT_COLUMNS.map(() => '?').join(', ')}, ?)`,
      newId('prd'), shipmentId, position, ...PRODUCT_KEYS.map(key => product[key] ?? ''), JSON.stringify(product.screening || {}))
  })
}
const dataJson = record => JSON.stringify({ exporter: record.exporter, buyer: record.buyer, consignee: record.consignee, shipment: record.shipment, charges: record.charges, zeroValueReason: record.zeroValueReason })

// ---------- evaluation & evidence sync ----------
/** Runs the rules engine and stores a snapshot when the material revision or ruleset changed (or when forced). */
export function evaluate(db, auth, shipmentId, { force = false } = {}) {
  ensureRulesetRegistered(db)
  const row = loadRow(db, auth, shipmentId)
  const record = recordFromRow(db, row)
  const previous = latestEvaluation(db, row.id)
  const result = evaluateShipment(record)
  const timestamp = now()
  const stale = !previous || previous.materialRevision !== row.material_revision || previous.rulesetVersion !== RULESET_VERSION
  let evaluationId = previous?.id || null
  if (stale || force) {
    const changes = explainEvaluationChanges(previous?.snapshot, result)
    evaluationId = newId('evl')
    db.run('INSERT INTO requirement_evaluations (id, shipment_id, organization_id, ruleset_version, material_revision, snapshot_json, changes_json, evaluated_by, evaluated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      evaluationId, row.id, auth.organizationId, RULESET_VERSION, row.material_revision, JSON.stringify(result), JSON.stringify(changes), auth.userId, timestamp)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.evaluated', resourceType: 'shipment', resourceId: row.id, metadata: { rulesetVersion: RULESET_VERSION, materialRevision: row.material_revision, changes: changes.map(c => c.message) } })
  }
  syncEvidence(db, row, result, timestamp)
  return { evaluationId, result }
}

function syncEvidence(db, row, result, timestamp) {
  const finalDocs = db.all('SELECT type, source_material_revision FROM documents WHERE shipment_id = ? AND state = ?', row.id, 'final')
  const internalDocsReady = ['commercial-invoice', 'packing-list'].every(type => finalDocs.some(d => d.type === type && d.source_material_revision === row.material_revision))
  for (const rule of result.results) {
    if (rule.evidence?.kind === 'advisory') continue
    let existing = db.get('SELECT * FROM evidence_records WHERE shipment_id = ? AND rule_id = ?', row.id, rule.ruleId)
    if (!existing) {
      db.run('INSERT INTO evidence_records (id, shipment_id, organization_id, rule_id, status, material_revision, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', newId('evd'), row.id, row.organization_id, rule.ruleId, 'not_assessed', row.material_revision, timestamp)
      existing = db.get('SELECT * FROM evidence_records WHERE shipment_id = ? AND rule_id = ?', row.id, rule.ruleId)
    }
    const userSubmitted = ['evidence_uploaded', 'pending_review', 'verified', 'rejected'].includes(existing.status)
    const reviewerNotApplicable = existing.status === 'not_applicable' && existing.reviewed_by
    let status = existing.status
    if (rule.ruleId === 'MY-COMMERCIAL-DOCUMENTS') {
      if (existing.status !== 'verified' || !internalDocsReady) status = internalDocsReady ? (existing.status === 'verified' ? 'verified' : 'pending_review') : 'action_required'
    } else if (rule.applicability === 'not_applicable') {
      if (!userSubmitted && !reviewerNotApplicable) status = 'not_applicable'
    } else if (!userSubmitted && !reviewerNotApplicable) {
      status = rule.missing.length ? 'information_missing' : 'action_required'
    } else if (existing.status === 'not_applicable' && !reviewerNotApplicable) {
      status = rule.missing.length ? 'information_missing' : 'action_required'
    }
    if (status !== existing.status) db.run('UPDATE evidence_records SET status = ?, not_applicable_reason = CASE WHEN ? = \'not_applicable\' AND reviewed_by IS NULL THEN ? ELSE not_applicable_reason END, updated_at = ? WHERE id = ?', status, status, rule.reason, timestamp, existing.id)
  }
}

/** Material changes: bump material revision, invalidate verifications and approvals, record why. */
function invalidateAfterMaterialChange(db, auth, row, timestamp, summary) {
  const nextMaterial = row.material_revision + 1
  const note = `Invalidated by material change (revision ${nextMaterial}): ${summary}`
  for (const evidence of db.all('SELECT * FROM evidence_records WHERE shipment_id = ?', row.id)) {
    if (evidence.reviewed_by || ['verified', 'rejected'].includes(evidence.status)) {
      const nextStatus = ['evidence_uploaded', 'pending_review', 'verified', 'rejected'].includes(evidence.status) ? 'pending_review' : 'action_required'
      db.run('UPDATE evidence_records SET status = ?, reviewed_by = NULL, reviewed_at = NULL, reviewer_comment = ?, not_applicable_reason = \'\', material_revision = ?, updated_at = ? WHERE id = ?', nextStatus, note, nextMaterial, timestamp, evidence.id)
    }
  }
  db.run('UPDATE review_decisions SET superseded_at = ?, superseded_reason = ? WHERE shipment_id = ? AND decision IN (\'approved\', \'submitted\') AND superseded_at IS NULL', timestamp, note, row.id)
  const nextStatus = ['approved', 'ready_for_review'].includes(row.status) ? 'draft' : row.status
  recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.material_change', resourceType: 'shipment', resourceId: row.id, metadata: { fromMaterialRevision: row.material_revision, toMaterialRevision: nextMaterial, previousStatus: row.status, newStatus: nextStatus, summary } })
  return { nextMaterial, nextStatus }
}

function describeChange(before, after) {
  const changed = []
  for (const key of ['exporter', 'buyer', 'consignee']) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changed.push(key)
  if (JSON.stringify(before.products) !== JSON.stringify(after.products)) changed.push('products')
  if (JSON.stringify(before.charges) !== JSON.stringify(after.charges) || before.zeroValueReason !== after.zeroValueReason) changed.push('charges')
  const routeKeys = Object.keys(after.shipment || {}).filter(k => !['notes', 'paymentTerms'].includes(k) && JSON.stringify(before.shipment?.[k]) !== JSON.stringify(after.shipment?.[k]))
  if (routeKeys.length) changed.push(`shipment (${routeKeys.join(', ')})`)
  return changed.join(', ') || 'details'
}

// ---------- commands ----------
export function createShipment(db, auth, input) {
  const record = validateForSave(input)
  return db.tx(() => {
    const { preferences: prefs } = preferences(db, auth.organizationId)
    const timestamp = now()
    const id = newId('shp')
    const reference = record.reference || nextReference(db, auth.organizationId, prefs.referencePrefix || 'TG')
    if (db.get('SELECT id FROM shipments WHERE organization_id = ? AND reference = ?', auth.organizationId, reference)) throw conflict(`Shipment reference ${reference} already exists.`)
    const invoiceNumber = record.invoiceNumber || reference.replace(/^[^-]+/, prefs.invoicePrefix || 'INV')
    db.run('INSERT INTO shipments (id, organization_id, reference, invoice_number, status, destination_country, mode, departure_date, arrival_date, revision, material_revision, material_fingerprint, data_json, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)',
      id, auth.organizationId, reference, invoiceNumber, 'draft', record.shipment.destinationCountry, record.shipment.mode, record.shipment.departureDate || null, record.shipment.arrivalDate || null, materialFingerprint(record), dataJson(record), auth.userId, auth.userId, timestamp, timestamp)
    writeProducts(db, id, record.products)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.created', resourceType: 'shipment', resourceId: id, metadata: { reference, destination: record.shipment.destinationCountry, products: record.products.length } })
    evaluate(db, auth, id)
    return presentShipment(db, loadRow(db, auth, id))
  })
}

export function updateShipment(db, auth, id, input, { expectedRevision } = {}) {
  const record = validateForSave(input)
  return db.tx(() => {
    const row = loadRow(db, auth, id)
    if (row.status === 'archived') throw conflict('Archived shipments are read-only. Restore the shipment first.')
    if (expectedRevision === undefined || expectedRevision === null) throw badRequest('Include the revision you are editing so concurrent changes are detected.')
    if (Number(expectedRevision) !== row.revision) throw conflict(`This shipment was changed by ${userName(db, row.updated_by)?.name || 'someone else'} at ${row.updated_at}. Reload to see revision ${row.revision} before saving again.`, { currentRevision: row.revision, current: presentShipment(db, row, { detail: false }) })
    const before = recordFromRow(db, row)
    const timestamp = now()
    const reference = record.reference || row.reference
    if (reference !== row.reference && db.get('SELECT id FROM shipments WHERE organization_id = ? AND reference = ? AND id <> ?', auth.organizationId, reference, row.id)) throw conflict(`Shipment reference ${reference} already exists.`)
    const invoiceNumber = record.invoiceNumber || row.invoice_number
    const fingerprint = materialFingerprint(record)
    let materialRevision = row.material_revision, status = row.status, summary = null
    if (fingerprint !== row.material_fingerprint) {
      summary = describeChange(before, record)
      const result = invalidateAfterMaterialChange(db, auth, row, timestamp, summary)
      materialRevision = result.nextMaterial; status = result.nextStatus
    }
    db.run('UPDATE shipments SET reference = ?, invoice_number = ?, status = ?, destination_country = ?, mode = ?, departure_date = ?, arrival_date = ?, revision = revision + 1, material_revision = ?, material_fingerprint = ?, data_json = ?, updated_by = ?, updated_at = ? WHERE id = ?',
      reference, invoiceNumber, status, record.shipment.destinationCountry, record.shipment.mode, record.shipment.departureDate || null, record.shipment.arrivalDate || null, materialRevision, fingerprint, dataJson(record), auth.userId, timestamp, row.id)
    writeProducts(db, row.id, record.products)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.updated', resourceType: 'shipment', resourceId: row.id, metadata: { revision: row.revision + 1, materialChange: Boolean(summary), summary } })
    evaluate(db, auth, row.id)
    return presentShipment(db, loadRow(db, auth, row.id))
  })
}

export function duplicateShipment(db, auth, id) {
  return db.tx(() => {
    const row = loadRow(db, auth, id)
    const record = recordFromRow(db, row)
    // New identifiers; no evidence, documents, decisions or approvals are copied.
    const copy = { ...record, reference: '', invoiceNumber: '', products: record.products.map(({ id: _id, ...product }) => ({ ...product, screening: { ...product.screening, hsConfirmed: false } })) }
    const created = createShipment(db, auth, copy)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.duplicated', resourceType: 'shipment', resourceId: created.id, metadata: { sourceShipmentId: row.id, sourceReference: row.reference } })
    return created
  })
}

export function archiveShipment(db, auth, id, { restore = false } = {}) {
  return db.tx(() => {
    const row = loadRow(db, auth, id)
    const timestamp = now()
    if (restore) {
      if (row.status !== 'archived') throw conflict('This shipment is not archived.')
      db.run('UPDATE shipments SET status = \'draft\', archived_at = NULL, revision = revision + 1, updated_by = ?, updated_at = ? WHERE id = ?', auth.userId, timestamp, row.id)
      recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.restored', resourceType: 'shipment', resourceId: row.id })
    } else {
      if (row.status === 'archived') throw conflict('This shipment is already archived.')
      db.run('UPDATE shipments SET status = \'archived\', archived_at = ?, revision = revision + 1, updated_by = ?, updated_at = ? WHERE id = ?', timestamp, auth.userId, timestamp, row.id)
      recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.archived', resourceType: 'shipment', resourceId: row.id, metadata: { previousStatus: row.status } })
    }
    return presentShipment(db, loadRow(db, auth, row.id))
  })
}

export function submitForReview(db, auth, id, { comment = '' } = {}) {
  return db.tx(() => {
    evaluate(db, auth, id)
    const row = loadRow(db, auth, id)
    const view = presentShipment(db, row)
    if (!['draft', 'changes_requested'].includes(row.status)) throw conflict(`A shipment in status "${SHIPMENT_STATUS_LABELS[row.status]}" cannot be submitted.`)
    if (!view.readiness.canSubmit) throw new HttpError(422, 'The shipment is not ready for internal review yet.', { readiness: view.readiness })
    const timestamp = now()
    db.run('UPDATE shipments SET status = \'ready_for_review\', revision = revision + 1, updated_by = ?, updated_at = ? WHERE id = ?', auth.userId, timestamp, row.id)
    db.run('INSERT INTO review_decisions (id, organization_id, shipment_id, decision, comment, material_revision, ruleset_version, evaluation_id, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', newId('dec'), auth.organizationId, row.id, 'submitted', str(comment, { max: 2000 }), row.material_revision, view.evaluation?.rulesetVersion || null, view.evaluation?.id || null, auth.userId, timestamp)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.submitted_for_review', resourceType: 'shipment', resourceId: row.id, metadata: { materialRevision: row.material_revision } })
    return presentShipment(db, loadRow(db, auth, row.id))
  })
}

export function withdrawFromReview(db, auth, id) {
  return db.tx(() => {
    const row = loadRow(db, auth, id)
    if (row.status !== 'ready_for_review') throw conflict('Only shipments awaiting review can be withdrawn.')
    const timestamp = now()
    db.run('UPDATE shipments SET status = \'draft\', revision = revision + 1, updated_by = ?, updated_at = ? WHERE id = ?', auth.userId, timestamp, row.id)
    db.run('INSERT INTO review_decisions (id, organization_id, shipment_id, decision, comment, material_revision, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', newId('dec'), auth.organizationId, row.id, 'withdrawn', '', row.material_revision, auth.userId, timestamp)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.withdrawn', resourceType: 'shipment', resourceId: row.id })
    return presentShipment(db, loadRow(db, auth, row.id))
  })
}

export function recordDecision(db, auth, id, { decision, comment = '' }) {
  if (!['approved', 'changes_requested'].includes(decision)) throw badRequest('Decision must be "approved" or "changes_requested".')
  const cleanComment = str(comment, { max: 2000 })
  if (decision === 'changes_requested' && !cleanComment) throw badRequest('Explain what needs to change.')
  return db.tx(() => {
    evaluate(db, auth, id)
    const row = loadRow(db, auth, id)
    const view = presentShipment(db, row)
    if (row.status !== 'ready_for_review') throw conflict('Only shipments awaiting review can receive a decision.')
    if (decision === 'approved') {
      if (!view.readiness.canApprove) throw new HttpError(422, 'Approval blocked: every applicable requirement must be verified or marked not applicable by a reviewer, unknown requirements must be resolved, and both documents must be finalised at the current revision.', { readiness: view.readiness })
      if (!view.evaluation?.current) throw new HttpError(422, 'The requirement evaluation is out of date. Re-run the evaluation before approving.')
    }
    const timestamp = now()
    const nextStatus = decision === 'approved' ? 'approved' : 'changes_requested'
    db.run('UPDATE shipments SET status = ?, revision = revision + 1, updated_by = ?, updated_at = ? WHERE id = ?', nextStatus, auth.userId, timestamp, row.id)
    db.run('INSERT INTO review_decisions (id, organization_id, shipment_id, decision, comment, material_revision, ruleset_version, evaluation_id, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', newId('dec'), auth.organizationId, row.id, decision, cleanComment, row.material_revision, view.evaluation?.rulesetVersion || null, view.evaluation?.id || null, auth.userId, timestamp)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: `review.${decision}`, resourceType: 'shipment', resourceId: row.id, metadata: { materialRevision: row.material_revision, rulesetVersion: view.evaluation?.rulesetVersion, comment: cleanComment } })
    return presentShipment(db, loadRow(db, auth, row.id))
  })
}

// ---------- evidence ----------
function loadEvidence(db, auth, shipmentId, ruleId) {
  const row = loadRow(db, auth, shipmentId)
  if (row.status === 'archived') throw conflict('Archived shipments are read-only.')
  const evidence = db.get('SELECT * FROM evidence_records WHERE shipment_id = ? AND rule_id = ?', row.id, ruleId)
  if (!evidence) throw notFound('Requirement not found for this shipment.')
  return { row, evidence }
}

export function submitEvidence(db, auth, shipmentId, ruleId, input) {
  const reportedState = input.reportedState ?? 'not_started'
  if (!REPORTED_STATES.includes(reportedState)) throw badRequest('Choose a valid reported state.')
  const referenceNumber = str(input.referenceNumber, { max: 200, label: 'Reference number' })
  const note = str(input.note, { max: 2000, label: 'Note' })
  const issuedOn = input.issuedOn ? str(input.issuedOn, { max: 10 }) : null
  const expiresOn = input.expiresOn ? str(input.expiresOn, { max: 10 }) : null
  for (const [label, value] of [['Issued date', issuedOn], ['Expiry date', expiresOn]]) if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)))) throw badRequest(`${label} must be a valid date (YYYY-MM-DD).`)
  if (issuedOn && expiresOn && expiresOn < issuedOn) throw badRequest('Expiry date cannot be before the issued date.')
  return db.tx(() => {
    const { row, evidence } = loadEvidence(db, auth, shipmentId, ruleId)
    if (ruleId === 'MY-COMMERCIAL-DOCUMENTS') throw conflict('This requirement is derived from the finalised documents and cannot be edited by hand.')
    if (evidence.status === 'verified') throw conflict('This requirement is already verified. Ask a reviewer to reopen it before changing the evidence.')
    const timestamp = now()
    db.run('UPDATE evidence_records SET status = \'pending_review\', reported_state = ?, reference_number = ?, issued_on = ?, expires_on = ?, submitter_note = ?, submitted_by = ?, submitted_at = ?, reviewed_by = NULL, reviewed_at = NULL, reviewer_comment = \'\', not_applicable_reason = \'\', material_revision = ?, updated_at = ? WHERE id = ?',
      reportedState, referenceNumber, issuedOn, expiresOn, note, auth.userId, timestamp, row.material_revision, timestamp, evidence.id)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'evidence.submitted', resourceType: 'evidence', resourceId: evidence.id, metadata: { shipmentId: row.id, ruleId, reportedState, referenceNumber, expiresOn } })
    return presentEvidence(db, db.get('SELECT * FROM evidence_records WHERE id = ?', evidence.id))
  })
}

export function reviewEvidence(db, auth, shipmentId, ruleId, { action, comment = '', reason = '' }) {
  const cleanComment = str(comment, { max: 2000, label: 'Comment' })
  const cleanReason = str(reason, { max: 2000, label: 'Reason' })
  return db.tx(() => {
    const { row, evidence } = loadEvidence(db, auth, shipmentId, ruleId)
    const timestamp = now()
    let status
    if (action === 'verify') {
      if (!['evidence_uploaded', 'pending_review', 'rejected'].includes(evidence.status)) throw conflict(`Only submitted evidence can be verified (current status: ${EVIDENCE_STATUS_LABELS[evidence.status]}).`)
      if (evidence.expires_on && evidence.expires_on < timestamp.slice(0, 10)) throw conflict('This supporting record has expired and cannot be verified.')
      status = 'verified'
    } else if (action === 'reject') {
      if (!cleanComment) throw badRequest('Explain why the evidence is rejected.')
      status = 'rejected'
    } else if (action === 'not_applicable') {
      if (!cleanReason) throw badRequest('Give the reason this requirement does not apply.')
      status = 'not_applicable'
    } else if (action === 'reopen') {
      status = evidence.submitted_at ? 'pending_review' : 'action_required'
    } else throw badRequest('Action must be verify, reject, not_applicable or reopen.')
    db.run('UPDATE evidence_records SET status = ?, reviewed_by = ?, reviewed_at = ?, reviewer_comment = ?, not_applicable_reason = ?, material_revision = ?, updated_at = ? WHERE id = ?',
      status, action === 'reopen' ? null : auth.userId, action === 'reopen' ? null : timestamp, cleanComment, action === 'not_applicable' ? cleanReason : '', row.material_revision, timestamp, evidence.id)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: `evidence.${action}`, resourceType: 'evidence', resourceId: evidence.id, metadata: { shipmentId: row.id, ruleId, comment: cleanComment, reason: cleanReason } })
    return presentEvidence(db, db.get('SELECT * FROM evidence_records WHERE id = ?', evidence.id))
  })
}

export function addAttachment(db, auth, storage, shipmentId, ruleId, bytes, { originalName, declaredType }) {
  return db.tx(() => {
    const { row, evidence } = loadEvidence(db, auth, shipmentId, ruleId)
    if (evidence.status === 'verified') throw conflict('This requirement is already verified. Ask a reviewer to reopen it before adding files.')
    const count = db.get('SELECT COUNT(*) AS n FROM attachments WHERE evidence_id = ? AND deleted_at IS NULL', evidence.id).n
    if (count >= 10) throw conflict('At most 10 attachments per requirement.')
    const saved = storage.saveUpload(bytes, { organizationId: auth.organizationId, originalName, declaredType })
    const id = newId('att')
    const timestamp = now()
    db.run('INSERT INTO attachments (id, organization_id, shipment_id, evidence_id, original_name, content_type, size_bytes, sha256, storage_key, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, auth.organizationId, row.id, evidence.id, saved.originalName, saved.contentType, saved.size, saved.sha256, saved.storageKey, auth.userId, timestamp)
    if (['not_assessed', 'information_missing', 'action_required', 'rejected', 'not_applicable'].includes(evidence.status)) db.run('UPDATE evidence_records SET status = \'evidence_uploaded\', submitted_by = COALESCE(submitted_by, ?), submitted_at = COALESCE(submitted_at, ?), material_revision = ?, updated_at = ? WHERE id = ?', auth.userId, timestamp, row.material_revision, timestamp, evidence.id)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'evidence.attachment_added', resourceType: 'evidence', resourceId: evidence.id, metadata: { shipmentId: row.id, ruleId, attachmentId: id, name: saved.originalName, sha256: saved.sha256, size: saved.size } })
    return presentEvidence(db, db.get('SELECT * FROM evidence_records WHERE id = ?', evidence.id))
  })
}

export function removeAttachment(db, auth, storage, attachmentId) {
  return db.tx(() => {
    const attachment = db.get('SELECT * FROM attachments WHERE id = ? AND organization_id = ? AND deleted_at IS NULL', attachmentId, auth.organizationId)
    if (!attachment) throw notFound('Attachment not found.')
    const evidence = db.get('SELECT * FROM evidence_records WHERE id = ?', attachment.evidence_id)
    if (evidence.status === 'verified') throw conflict('Attachments on verified evidence cannot be removed.')
    db.run('UPDATE attachments SET deleted_at = ? WHERE id = ?', now(), attachment.id)
    storage.remove(attachment.storage_key)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'evidence.attachment_removed', resourceType: 'evidence', resourceId: evidence.id, metadata: { attachmentId: attachment.id, name: attachment.original_name } })
  })
}

// ---------- queries ----------
export function listShipments(db, auth, query, { page, pageSize, offset }) {
  const where = ['organization_id = ?'], params = [auth.organizationId]
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 200) : ''
  if (q) { where.push('(reference LIKE ? OR invoice_number LIKE ? OR data_json LIKE ?)'); const like = `%${q.replace(/[%_]/g, ch => `\\${ch}`)}%`; params.push(like, like, like) }
  if (query.status) { if (!SHIPMENT_STATUSES.includes(query.status)) throw badRequest('Unknown status filter.'); where.push('status = ?'); params.push(query.status) }
  else if (query.archived !== '1' && query.archived !== 'true') where.push("status <> 'archived'")
  if (query.destination) { if (!COUNTRIES.includes(query.destination)) throw badRequest('Unknown destination filter.'); where.push('destination_country = ?'); params.push(query.destination) }
  if (query.mode) { if (!TRANSPORT_MODES.includes(query.mode)) throw badRequest('Unknown transport mode filter.'); where.push('mode = ?'); params.push(query.mode) }
  for (const [key, op] of [['from', '>='], ['to', '<=']]) if (query[key]) { if (!/^\d{4}-\d{2}-\d{2}$/.test(query[key])) throw badRequest(`Invalid ${key} date.`); where.push(`departure_date ${op} ?`); params.push(query[key]) }
  const clause = where.join(' AND ').replace(/LIKE \?/g, "LIKE ? ESCAPE '\\'")
  const total = db.get(`SELECT COUNT(*) AS n FROM shipments WHERE ${clause}`, ...params).n
  const rows = db.all(`SELECT * FROM shipments WHERE ${clause} ORDER BY updated_at DESC LIMIT ? OFFSET ?`, ...params, pageSize, offset)
  return { items: rows.map(row => presentShipment(db, row, { detail: false })), page, pageSize, total }
}

export function getShipment(db, auth, id) { return presentShipment(db, loadRow(db, auth, id)) }

export function dashboard(db, auth) {
  const org = auth.organizationId
  const active = db.all("SELECT * FROM shipments WHERE organization_id = ? AND status <> 'archived'", org)
  const views = active.map(row => presentShipment(db, row, { detail: false }))
  const today = new Date().toISOString().slice(0, 10)
  const horizon = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  const outstanding = db.all(`SELECT e.rule_id, e.status, e.expires_on, s.id AS shipment_id, s.reference FROM evidence_records e JOIN shipments s ON s.id = e.shipment_id WHERE s.organization_id = ? AND s.status IN ('draft','changes_requested') AND e.status IN ('information_missing','action_required','rejected') ORDER BY s.updated_at DESC LIMIT 25`, org)
  const expiring = db.all(`SELECT e.rule_id, e.expires_on, s.id AS shipment_id, s.reference FROM evidence_records e JOIN shipments s ON s.id = e.shipment_id WHERE s.organization_id = ? AND s.status <> 'archived' AND e.expires_on IS NOT NULL AND e.expires_on <= ? ORDER BY e.expires_on LIMIT 25`, org, horizon)
  return {
    metrics: {
      total: db.get('SELECT COUNT(*) AS n FROM shipments WHERE organization_id = ?', org).n,
      active: active.length,
      draft: views.filter(v => v.status === 'draft').length,
      missingInformation: views.filter(v => !v.information.complete).length,
      awaitingReview: views.filter(v => v.status === 'ready_for_review').length,
      changesRequested: views.filter(v => v.status === 'changes_requested').length,
      approved: views.filter(v => v.status === 'approved').length,
      archived: db.get("SELECT COUNT(*) AS n FROM shipments WHERE organization_id = ? AND status = 'archived'", org).n
    },
    upcomingDepartures: views.filter(v => v.shipment.departureDate && v.shipment.departureDate >= today && v.shipment.departureDate <= horizon).sort((a, b) => a.shipment.departureDate.localeCompare(b.shipment.departureDate)).slice(0, 10),
    outstanding: outstanding.map(o => ({ shipmentId: o.shipment_id, reference: o.reference, ruleId: o.rule_id, title: rules.find(r => r.id === o.rule_id)?.title || o.rule_id, status: o.status, statusLabel: EVIDENCE_STATUS_LABELS[o.status] })),
    expiring: expiring.map(o => ({ shipmentId: o.shipment_id, reference: o.reference, ruleId: o.rule_id, title: rules.find(r => r.id === o.rule_id)?.title || o.rule_id, expiresOn: o.expires_on, expired: o.expires_on < today })),
    recent: views.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6)
  }
}
