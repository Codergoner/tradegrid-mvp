// Migration path for prototype data (server/data/shipments.json or a tradegrid-workspace-v1 backup) into an organisation.
// Usage: node server/import-legacy.js --file server/data/shipments.json --user admin@example.com
// Imported shipments start as drafts; legacy "filed/issued" dropdowns become user-reported evidence that a reviewer must verify.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { openDatabase } from './db/index.js'
import { legacyRecords, legacyToShipment } from '../shared/legacy.js'
import * as shipments from './services/shipments.js'
import { recordAudit } from './audit.js'

export function importLegacy(db, auth, value, { log = () => {} } = {}) {
  const records = legacyRecords(value)
  const results = []
  for (const old of records) {
    const { shipment, reportedEvidence } = legacyToShipment(old)
    const existing = db.get('SELECT id FROM shipments WHERE organization_id = ? AND reference = ?', auth.organizationId, shipment.reference)
    if (existing) { log(`Skipping ${shipment.reference}: a shipment with this reference already exists.`); results.push({ reference: shipment.reference, skipped: true }); continue }
    const created = shipments.createShipment(db, auth, shipment)
    for (const [ruleId, hint] of Object.entries(reportedEvidence)) {
      if (!created.requirements.some(r => r.ruleId === ruleId)) continue
      try { shipments.submitEvidence(db, auth, created.id, ruleId, { reportedState: hint.reportedState, referenceNumber: '', note: hint.note }) } catch (error) { log(`  ${ruleId}: ${error.message}`) }
    }
    recordAudit(db, { organizationId: auth.organizationId, actorUserId: auth.userId, action: 'shipment.imported_from_prototype', resourceType: 'shipment', resourceId: created.id, metadata: { legacyId: old.id, legacyCreatedAt: old.createdAt || null } })
    log(`Imported ${old.id} as ${created.reference} (${Object.keys(reportedEvidence).length} user-reported evidence hints)`)
    results.push({ reference: created.reference, id: created.id, skipped: false })
  }
  return results
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const args = Object.fromEntries(process.argv.slice(2).map((arg, i, all) => (arg.startsWith('--') ? [arg.slice(2), all[i + 1]] : null)).filter(Boolean))
  if (!args.file || !args.user) { console.error('Usage: node server/import-legacy.js --file <shipments.json> --user <email of an operations or admin user>'); process.exit(1) }
  process.env.TRADEGRID_LINK_SECRET ||= crypto.randomBytes(32).toString('hex')
  const db = openDatabase()
  const user = db.get('SELECT u.id, u.email, u.name, m.role, m.organization_id, o.name AS organization_name FROM users u JOIN memberships m ON m.user_id = u.id JOIN organizations o ON o.id = m.organization_id WHERE u.email = ? AND m.active = 1', String(args.user).toLowerCase())
  if (!user) { console.error('User not found or not an active member of an organisation.'); process.exit(1) }
  if (!['admin', 'operations'].includes(user.role)) { console.error('The importing user must have the admin or operations role.'); process.exit(1) }
  const auth = { userId: user.id, email: user.email, name: user.name, role: user.role, organizationId: user.organization_id, organizationName: user.organization_name }
  const value = JSON.parse(fs.readFileSync(args.file, 'utf8'))
  const results = importLegacy(db, auth, value, { log: console.log })
  console.log(`Done: ${results.filter(r => !r.skipped).length} imported, ${results.filter(r => r.skipped).length} skipped.`)
  db.close()
}
