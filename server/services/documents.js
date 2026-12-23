// Document versions: generation, draft/final states, private storage and package download.
import { now, parseJson } from '../db/index.js'
import { HttpError, badRequest, conflict, newId, notFound } from '../http.js'
import { recordAudit } from '../audit.js'
import { generateDocument, documentFilename, DocumentError } from '../pdf.js'
import { createZip } from '../zip.js'
import { recordFromRow, presentShipment, evaluate } from './shipments.js'
import { completenessIssues } from '../../shared/shipment.js'
import { DOCUMENT_TYPES, DOCUMENT_TYPE_LABELS } from '../../shared/reference.js'
import { RULESET_VERSION } from '../../shared/rules.js'

function loadRow(db, auth, id) {
  const row = db.get('SELECT * FROM shipments WHERE id = ? AND organization_id = ?', id, auth.organizationId)
  if (!row) throw notFound('Shipment not found.')
  return row
}
function orgMeta(db, organizationId) {
  const org = db.get('SELECT name FROM organizations WHERE id = ?', organizationId)
  const profile = db.get('SELECT preferences_json FROM company_profiles WHERE organization_id = ?', organizationId)
  return { organizationName: org?.name, preferences: parseJson(profile?.preferences_json, {}) }
}

/** Data the client uses to render an on-screen preview identical in content to the PDF. */
export function renderData(db, auth, shipmentId) {
  const row = loadRow(db, auth, shipmentId)
  const view = presentShipment(db, row)
  return { shipment: view, ...orgMeta(db, auth.organizationId), rulesetVersion: view.evaluation?.rulesetVersion || RULESET_VERSION }
}

export async function generate(db, auth, storage, fontBytes, shipmentId, { type, finalize = false }) {
  if (!DOCUMENT_TYPES.includes(type)) throw badRequest(`Document type must be one of ${DOCUMENT_TYPES.join(', ')}.`)
  const row = loadRow(db, auth, shipmentId)
  if (row.status === 'archived') throw conflict('Archived shipments are read-only.')
  if (finalize) {
    const missing = completenessIssues(recordFromRow(db, row))
    if (missing.length) throw new HttpError(422, 'Documents cannot be finalised while required information is missing.', { fields: missing.map(i => ({ path: i.path, message: i.label, kind: 'completeness' })) })
    evaluate(db, auth, row.id)
  }
  const view = presentShipment(db, row)
  const meta = { ...orgMeta(db, auth.organizationId), state: finalize ? 'final' : 'draft', generatedAt: now(), sourceRevision: row.revision, materialRevision: row.material_revision, rulesetVersion: view.evaluation?.rulesetVersion || RULESET_VERSION, requirements: view.requirements, readiness: view.readiness, generatedBy: auth.name }
  const version = (db.get('SELECT COALESCE(MAX(version), 0) AS v FROM documents WHERE shipment_id = ? AND type = ?', row.id, type).v || 0) + 1
  meta.version = version
  const record = recordFromRow(db, row)
  let bytes
  try { bytes = await generateDocument(record, type, fontBytes, meta) } catch (error) {
    if (error instanceof DocumentError) throw new HttpError(422, error.message, { fields: error.fields.map(path => ({ path, message: error.message, kind: 'completeness' })) })
    throw error
  }
  return db.tx(() => {
    const fresh = loadRow(db, auth, row.id)
    if (fresh.revision !== row.revision) throw conflict('The shipment changed while the document was being generated. Reload and try again.')
    const saved = storage.savePdf(Buffer.from(bytes), { organizationId: auth.organizationId })
    const id = newId('doc')
    db.run('INSERT INTO documents (id, organization_id, shipment_id, type, version, state, source_revision, source_material_revision, ruleset_version, sha256, size_bytes, storage_key, render_json, generated_by, generated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, auth.organizationId, row.id, type, version, meta.state, row.revision, row.material_revision, meta.rulesetVersion, saved.sha256, saved.size, saved.storageKey, JSON.stringify({ generatedAt: meta.generatedAt, filename: documentFilename({ reference: row.reference }, type, meta) }), auth.userId, meta.generatedAt)
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: finalize ? 'document.finalized' : 'document.generated', resourceType: 'document', resourceId: id, metadata: { shipmentId: row.id, type, version, sourceRevision: row.revision, materialRevision: row.material_revision, sha256: saved.sha256 } })
    if (finalize) evaluate(db, auth, row.id, { force: false }) // refresh the derived internal-documents requirement
    return { id, type, label: DOCUMENT_TYPE_LABELS[type], version, state: meta.state, sourceRevision: row.revision, sourceMaterialRevision: row.material_revision, generatedAt: meta.generatedAt, sha256: saved.sha256, size: saved.size }
  })
}

export function loadDocument(db, auth, documentId) {
  const doc = db.get('SELECT d.*, s.reference, s.material_revision AS current_material_revision FROM documents d JOIN shipments s ON s.id = d.shipment_id WHERE d.id = ? AND d.organization_id = ?', documentId, auth.organizationId)
  if (!doc) throw notFound('Document not found.')
  return doc
}

export function readDocument(db, auth, storage, documentId) {
  const doc = loadDocument(db, auth, documentId)
  if (!storage.exists(doc.storage_key)) throw new HttpError(503, 'The stored document file is unavailable. Regenerate the document.')
  const bytes = storage.read(doc.storage_key)
  recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'document.downloaded', resourceType: 'document', resourceId: doc.id, metadata: { shipmentId: doc.shipment_id, type: doc.type, version: doc.version } })
  return { bytes, filename: documentFilename({ reference: doc.reference }, doc.type, { version: doc.version, state: doc.state }), superseded: doc.source_material_revision < doc.current_material_revision }
}

/** ZIP of the latest finalised version of each document type at the current material revision, plus a manifest. */
export function buildPackage(db, auth, storage, shipmentId) {
  const row = loadRow(db, auth, shipmentId)
  const docs = db.all('SELECT * FROM documents WHERE shipment_id = ? AND state = \'final\' AND source_material_revision = ? ORDER BY type, version DESC', row.id, row.material_revision)
  const latest = new Map()
  for (const doc of docs) if (!latest.has(doc.type)) latest.set(doc.type, doc)
  if (!latest.has('commercial-invoice') || !latest.has('packing-list')) throw new HttpError(422, 'Finalise the commercial invoice and the packing list at the current revision before downloading a package.')
  const view = presentShipment(db, row)
  const entries = []
  for (const doc of latest.values()) {
    if (!storage.exists(doc.storage_key)) throw new HttpError(503, `Stored file for ${doc.type} v${doc.version} is unavailable. Regenerate it.`)
    entries.push({ name: documentFilename({ reference: row.reference }, doc.type, { version: doc.version, state: 'final' }), bytes: storage.read(doc.storage_key), date: new Date(doc.generated_at) })
  }
  const manifest = {
    generatedAt: now(), shipment: { id: row.id, reference: row.reference, invoiceNumber: row.invoice_number, status: row.status, statusLabel: view.statusLabel, revision: row.revision, materialRevision: row.material_revision },
    rulesetVersion: view.evaluation?.rulesetVersion || null, readiness: view.readiness.label,
    documents: [...latest.values()].map(doc => ({ type: doc.type, version: doc.version, state: doc.state, sha256: doc.sha256, generatedAt: doc.generated_at, sourceRevision: doc.source_revision })),
    requirements: view.requirements.map(r => ({ ruleId: r.ruleId, title: r.title, applicability: r.applicability, evidenceStatus: r.evidence?.status || 'not_assessed', reference: r.evidence?.referenceNumber || '', expiresOn: r.evidence?.expiresOn || null })),
    notice: 'Internal document package prepared with TradeGrid. Not a customs declaration, permit, certificate or evidence of clearance.'
  }
  entries.push({ name: 'manifest.json', bytes: Buffer.from(JSON.stringify(manifest, null, 2)) })
  recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'document.package_downloaded', resourceType: 'shipment', resourceId: row.id, metadata: { documents: manifest.documents.map(d => `${d.type} v${d.version}`) } })
  return { bytes: createZip(entries), filename: `TradeGrid-${row.reference.replace(/[^a-zA-Z0-9_-]/g, '-')}-package.zip` }
}
