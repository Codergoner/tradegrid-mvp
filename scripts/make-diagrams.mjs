// Draws the two methodology diagrams for the report as SVG, with the counts read from the code so they cannot drift:
//   docs/evidence/figures/fig-3-1-architecture.svg     system architecture
//   docs/evidence/figures/fig-3-2-review-workflow.svg  how a shipment is evaluated, evidenced and reviewed
// Usage: node scripts/make-diagrams.mjs   (then "npm run figures" to make PNG copies for Word)
import fs from 'node:fs'
import { rules, regulationSources, RULESET_VERSION } from '../shared/rules.js'
import { AGREEMENTS } from '../shared/fta.js'
import { CONTROLS } from '../shared/controls.js'
import { DESTINATION_COVERAGE, ROLE_LABELS } from '../shared/reference.js'

const root = new URL('..', import.meta.url)
const read = file => fs.readFileSync(new URL(file, root), 'utf8')
const routes = (read('server/app.js').match(/\bapi\.(get|post|put|patch|delete)\(/g) || []).length
const migrations = fs.readdirSync(new URL('server/db/migrations/', root)).map(file => read(`server/db/migrations/${file}`)).join('\n')
const tables = new Set((migrations.match(/CREATE TABLE (?!IF NOT EXISTS)[a-z_]+/g) || []).map(text => text.split(' ').pop())).size
const pkg = JSON.parse(read('package.json'))
const major = name => (pkg.dependencies?.[name] || pkg.devDependencies?.[name] || '').replace(/[^\d.]/g, '').split('.')[0]

const INK = '#191919', INK2 = '#555555', LINE = '#8a8a8a', FILL = '#ffffff', BAND = '#f3f6fa', BAND2 = '#eef4ee', BAND3 = '#f7f3ea', ACCENT = '#0e3d7e'
const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function canvas(width, height, title) {
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Arial, Helvetica, sans-serif" role="img" aria-label="${esc(title)}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`]
  const text = (x, y, value, { size = 13, fill = INK, anchor = 'middle', bold = false } = {}) => parts.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}"${bold ? ' font-weight="bold"' : ''}>${esc(value)}</text>`)
  // Arrowheads are drawn as triangles rather than SVG markers, which some converters ignore.
  const head = (x, y, fromX, fromY) => { const a = Math.atan2(y - fromY, x - fromX), s = 9, w = 0.42; parts.push(`<path d="M${x},${y} L${(x - s * Math.cos(a - w)).toFixed(1)},${(y - s * Math.sin(a - w)).toFixed(1)} L${(x - s * Math.cos(a + w)).toFixed(1)},${(y - s * Math.sin(a + w)).toFixed(1)} z" fill="#555555"/>`) }
  return {
    parts, text,
    band(x, y, w, h, label, fill = BAND) { parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="#c9d1da"/>`); text(x + 14, y + 22, label, { size: 13, anchor: 'start', bold: true, fill: ACCENT }) },
    // A box with a bold first line and smaller lines under it, vertically centred.
    box(x, y, w, h, lines, { dashed = false, fill = FILL } = {}) {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${fill}" stroke="${LINE}"${dashed ? ' stroke-dasharray="5 4"' : ''}/>`)
      const heights = lines.map((_, i) => (i === 0 ? 15 : 14)), total = heights.reduce((a, b) => a + b, 0)
      let cursor = y + (h - total) / 2 + 12
      lines.forEach((line, i) => { text(x + w / 2, cursor, line, { size: i === 0 ? 12.5 : 11, bold: i === 0, fill: i === 0 ? INK : INK2 }); cursor += heights[i + 1] || 0 })
    },
    arrow(x1, y1, x2, y2, { both = false, dashed = false } = {}) { parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#555555" stroke-width="1.4"${dashed ? ' stroke-dasharray="5 4"' : ''}/>`); head(x2, y2, x1, y1); if (both) head(x1, y1, x2, y2) },
    // points: [[x, y], ...]; the arrowhead goes on the last point.
    path(points, { dashed = false } = {}) { parts.push(`<path d="M${points.map(p => p.join(',')).join(' L')}" fill="none" stroke="#555555" stroke-width="1.4"${dashed ? ' stroke-dasharray="5 4"' : ''}/>`); const n = points.length; head(...points[n - 1], ...points[n - 2]) },
    done() { return [...parts, '</svg>'].join('\n') + '\n' }
  }
}
// Evenly spaced boxes in a row.
const row = (c, x, y, w, h, items, gap = 12, options) => { const bw = (w - gap * (items.length - 1)) / items.length; items.forEach((lines, i) => c.box(x + i * (bw + gap), y, bw, h, lines, options)); return bw }

export function architecture() {
  const W = 1100, H = 760, c = canvas(W, H, 'TradeGrid system architecture')
  const X = 30, BW = 800
  // Users
  c.text(X, 24, 'Users in one exporter organisation, each with a role', { anchor: 'start', size: 12, fill: INK2 })
  row(c, X, 34, BW, 34, Object.values(ROLE_LABELS).map(label => [label]), 12, { fill: '#fafafa' })
  c.arrow(X + BW / 2, 68, X + BW / 2, 92)
  // Browser
  c.band(X, 94, BW, 124, `Browser: single-page application (React ${major('react')}, built with Vite ${major('vite')})`)
  row(c, X + 14, 126, BW - 28, 78, [['Shipment form', 'parties, route,', 'product lines,', 'screening answers'], ['Requirements', 'checklist with reason,', 'source and evidence', 'for each rule'], ['Documents', 'invoice, packing list,', 'summary: preview', 'and PDF'], ['Review', 'submit, verify,', 'approve or request', 'changes'], ['Regulations', 'legal register,', 'HS code lookup,', 'customs worksheet'], ['Team and settings', 'invites, roles,', 'company profile,', 'data export']])
  c.arrow(X + BW / 2, 218, X + BW / 2, 262, { both: true })
  c.text(X + BW / 2 + 12, 244, 'HTTPS, JSON. Session cookie and anti-forgery header on every change.', { anchor: 'start', size: 11.5, fill: INK2 })
  // Server
  c.band(X, 264, BW, 232, `Server: Node.js ${String(pkg.engines?.node || '').replace('>=', '')}+ with Express ${major('express')} (${routes} API routes)`)
  row(c, X + 14, 296, BW - 28, 44, [['Security headers', 'and rate limits'], ['Sessions', 'and password hashing'], ['Role permissions', 'per organisation'], ['Input validation', 'and idempotency'], ['Audit log', 'of every change']], 10, { fill: '#fafafa' })
  c.text(X + 14, 358, 'Each request passes through the checks above, then reaches a service:', { anchor: 'start', size: 11.5, fill: INK2 })
  row(c, X + 14, 368, BW - 28, 112, [['Shipment service', 'saves the record,', 'runs the rules engine,', 'stores each evaluation,', 'works out readiness,', 'runs the review workflow'], ['Evidence service', 'records a reference,', 'date and file for each', 'requirement; reviewer', 'verifies or rejects;', 'checks file type and size'], ['Document service', 'builds the invoice,', 'packing list and summary', 'from the stored record;', 'renders PDF (pdfkit);', 'stores a checksum'], ['Operator commands', 'accounts, password', 'reset, backup with', 'checksums, clean-up of', 'expired sessions', '(command line)']])
  // Shared modules: used by both tiers
  const SX = X + BW + 24, SW = W - SX - 30
  c.band(SX, 94, SW, 402, 'Shared modules', BAND2)
  ;['Plain JavaScript, no network or', 'database access. The browser uses', 'them for validation and lookup;', 'the server for evaluation.'].forEach((line, i) => c.text(SX + 14, 134 + i * 14, line, { anchor: 'start', size: 11, fill: INK2 }))
  const shared = [['Shipment model', 'validation, decimal-safe totals'], [`Rules engine: ${rules.length} rules`, `ruleset ${RULESET_VERSION}`], [`Legal register: ${regulationSources.length} sources`, 'act or order, agency, review date'], ['Prohibition of Exports Order', 'schedule entries, by HS code'], [`${CONTROLS.length} goods controls`, 'HS indicators and exporter answers'], [`${AGREEMENTS.filter(a => a.status === 'in_force').length} trade agreements`, 'members and proof of origin'], [`${Object.keys(DESTINATION_COVERAGE).length} destination profiles`, 'importer handoff notes']]
  shared.forEach((lines, i) => c.box(SX + 14, 186 + i * 43, SW - 28, 38, lines))
  c.arrow(SX, 156, X + BW, 156); c.arrow(SX, 380, X + BW, 380)
  // Storage
  c.arrow(X + BW / 2, 496, X + BW / 2, 528, { both: true })
  c.band(X, 530, BW, 104, 'Storage on the server\'s own disk', BAND3)
  row(c, X + 14, 562, BW - 28, 58, [[`SQLite database (${tables} tables)`, 'organisations, users, sessions, shipments, product lines,', 'evaluations, evidence, documents, review decisions, audit events'], ['File store', 'uploaded evidence files and generated PDFs,', 'each stored under a random key with a SHA-256 checksum']])
  // Outside
  c.box(X, 654, BW, 76, ['Outside TradeGrid: not connected', 'Customs declaration system, permit-issuing agencies, carriers, the importer. The exporter or its agent deals with them', 'and records the outcome in TradeGrid as user-reported evidence. TradeGrid never submits, files or verifies anything there.'], { dashed: true })
  c.box(SX, 530, SW, 200, ['Deployment', 'One Node.js process serves', 'the built browser files and', 'the API. No external service', 'is required. Runs on a server,', 'in a container, or on a', 'platform host with a', 'persistent disk.'], { fill: '#fafafa' })
  return c.done()
}

export function workflow() {
  const W = 1100, H = 660, c = canvas(W, H, 'How a shipment is evaluated, evidenced and reviewed')
  const bw = 190, bh = 92, y1 = 60, gapX = 22, x = i => 30 + i * (bw + gapX)
  c.text(30, 30, 'Export operations', { anchor: 'start', bold: true, fill: ACCENT })
  c.box(x(0), y1, bw, bh, ['1. Record the shipment', 'parties, route, product', 'lines with HS codes,', 'screening answers'])
  c.box(x(1), y1, bw, bh, ['2. Rules engine runs', `all ${rules.length} rules, on the`, 'server, every time the', 'record materially changes'], { fill: BAND2 })
  c.box(x(2), y1, bw, bh, ['3. Outcome for each rule', 'applies, unknown or', 'not applicable, with the', 'reason and legal source'], { fill: BAND2 })
  c.box(x(3), y1, bw, bh, ['4. Evaluation stored', 'with the ruleset version', 'and the record revision', 'it was made from'], { fill: BAND2 })
  c.box(x(4), y1, bw, bh, ['5. Record evidence', 'for each requirement:', 'permit or filing reference,', 'dates, uploaded file'])
  for (let i = 0; i < 4; i++) c.arrow(x(i) + bw, y1 + bh / 2, x(i + 1), y1 + bh / 2)
  // Unknown branch
  c.box(x(2), y1 + bh + 34, bw, 62, ['Unknown is never a pass', 'the missing answer is named', 'and must be resolved'], { dashed: true })
  c.arrow(x(2) + bw / 2, y1 + bh, x(2) + bw / 2, y1 + bh + 34)
  c.path([[x(2), y1 + bh + 65], [x(0) + bw / 2 + 30, y1 + bh + 65], [x(0) + bw / 2 + 30, y1 + bh]], { dashed: true })
  c.text(x(1) + bw / 2 - 20, y1 + bh + 58, 'answer the question, save again', { size: 11, fill: INK2 })
  // Documents
  const y2 = 300
  c.box(x(4), y2 - 60, bw, 84, ['6. Finalise documents', 'commercial invoice and', 'packing list, generated', 'from the stored record'])
  c.arrow(x(4) + bw / 2, y1 + bh, x(4) + bw / 2, y2 - 60)
  // Gate 1
  const y3 = 372
  c.text(x(2), y3 - 10, 'Gate before review', { anchor: 'start', bold: true, fill: ACCENT })
  c.box(x(2), y3, bw * 3 + gapX * 2, 74, ['7. Ready to submit only when all of these hold', 'information complete  |  invoice and packing list final at the current revision  |', 'every applicable requirement has evidence recorded and none is rejected or missing information'], { fill: BAND3 })
  c.arrow(x(4) + bw / 2, y2 + 24, x(4) + bw / 2, y3)
  // Reviewer
  const y4 = 500
  c.text(x(1), y4 - 12, 'Reviewer / manager', { anchor: 'start', bold: true, fill: ACCENT })
  c.box(x(3), y4, bw, bh, ['8. Check each requirement', 'verify, reject with a', 'comment, or mark not', 'applicable with a reason'])
  c.box(x(2), y4, bw, bh, ['9. Approval allowed only if', 'every applicable requirement', 'is verified and no unknown', 'outcome is left unresolved'], { fill: BAND3 })
  c.box(x(1), y4, bw, bh, ['10. Decision', '"Document package approved"', '(an internal status), or', 'changes requested'])
  c.arrow(x(3) + bw / 2, y3 + 74, x(3) + bw / 2, y4)
  c.arrow(x(3), y4 + bh / 2, x(2) + bw, y4 + bh / 2); c.arrow(x(2), y4 + bh / 2, x(1) + bw, y4 + bh / 2)
  c.box(x(0), y4, bw, bh, ['Changes requested', 'returns to export', 'operations with the', "reviewer's comment"], { dashed: true })
  c.arrow(x(1), y4 + bh / 2, x(0) + bw, y4 + bh / 2, { dashed: true })
  c.path([[x(0) + 40, y4], [x(0) + 40, y1 + bh]], { dashed: true })
  // Material change
  c.box(x(0) + 70, y2 - 36, bw + 150, 78, ['A material change at any time', 'to parties, route, product lines or charges raises the revision,', 'withdraws earlier verifications and any approval, returns the', 'shipment to draft, and triggers step 2 again.'], { dashed: true, fill: '#fafafa' })
  c.text(30, H - 34, 'Every step is written to the audit log with the user, time and shipment. Advisory rules are shown but do not block submission or approval.', { anchor: 'start', size: 11.5, fill: INK2 })
  c.text(30, H - 16, 'Approval is an internal record that the document package was checked. It is not customs clearance and TradeGrid never shows it as such.', { anchor: 'start', size: 11.5, fill: INK2 })
  return c.done()
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = new URL('docs/evidence/figures/', root)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(new URL('fig-3-1-architecture.svg', dir), architecture())
  fs.writeFileSync(new URL('fig-3-2-review-workflow.svg', dir), workflow())
  console.log(`Wrote fig-3-1-architecture.svg and fig-3-2-review-workflow.svg (${rules.length} rules, ${regulationSources.length} sources, ${routes} routes, ${tables} tables)`)
}
