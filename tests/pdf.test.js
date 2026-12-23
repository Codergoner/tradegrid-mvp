import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { generateDocument, documentFilename, DocumentError } from '../server/pdf.js'
import { createZip, crc32 } from '../server/zip.js'
import { completeShipment, fontBytes } from './helpers.js'

const pages = bytes => Number(Buffer.from(bytes).toString('latin1').match(/\/Type \/Pages\s+\/Count (\d+)/)?.[1] || 0)
const extract = bytes => spawnSync(process.env.PDFTOTEXT || 'pdftotext', ['-layout', '-', '-'], { input: Buffer.from(bytes), encoding: 'utf8' })
const meta = { state: 'draft', version: 1, generatedAt: '2026-10-27T10:00:00.000Z', sourceRevision: 3, materialRevision: 2, rulesetVersion: 'MY-EXPORT-2026.10.1', organizationName: 'Test Org (fictional)' }

test('generates every document type as a real PDF with page numbers', async () => {
  for (const type of ['commercial-invoice', 'packing-list', 'shipment-summary', 'export-pack']) {
    const bytes = await generateDocument(completeShipment(), type, fontBytes, { ...meta, requirements: [{ title: 'Rule', applicability: 'applies', reason: 'because', evidence: { status: 'verified', referenceNumber: 'R1' } }] })
    assert.equal(Buffer.from(bytes.subarray(0, 5)).toString(), '%PDF-')
    assert.ok(bytes.length > 5000)
    assert.ok(pages(bytes) >= (type === 'export-pack' ? 2 : 1))
  }
  assert.equal(documentFilename({ reference: '../../unsafe\r\nname' }, 'commercial-invoice', { version: 2, state: 'final' }), 'TradeGrid-------unsafe--name-commercial-invoice-v2-FINAL.pdf')
})

test('final documents refuse incomplete information; drafts allow it', async () => {
  const s = completeShipment(); s.buyer.email = ''
  await assert.rejects(generateDocument(s, 'commercial-invoice', fontBytes, { ...meta, state: 'final' }), error => error instanceof DocumentError && error.fields.includes('buyer.email'))
  const bytes = await generateDocument(s, 'commercial-invoice', fontBytes, meta)
  assert.ok(bytes.length > 5000)
})

test('structurally invalid lines are rejected for any state', async () => {
  const s = completeShipment(); s.products[1].quantity = 'Infinity'
  await assert.rejects(generateDocument(s, 'packing-list', fontBytes, meta), error => error.fields.includes('products[1].quantity'))
  await assert.rejects(generateDocument(completeShipment(), 'certificate', fontBytes, meta), /Choose commercial-invoice/)
})

test('Vietnamese text renders; characters outside the font are rejected with a clear message', async () => {
  const s = completeShipment(); s.buyer.companyName = 'Công ty Cà phê Việt Nam (fictional)'
  assert.ok((await generateDocument(s, 'commercial-invoice', fontBytes, meta)).length > 5000)
  s.buyer.companyName = '公司'
  await assert.rejects(generateDocument(s, 'commercial-invoice', fontBytes, meta), /does not support character U\+/)
})

test('fifty long lines paginate and the totals and charges appear in the text', async () => {
  const s = completeShipment()
  s.products = Array.from({ length: 50 }, (_, i) => ({ ...s.products[0], name: `Product ${i + 1} ${'long name '.repeat(12)}`, description: 'Detailed product description with specifications. '.repeat(15) }))
  s.charges = [{ description: 'Inland freight', amount: '120.00' }, { description: 'Early payment discount', amount: '-20.00' }]
  const bytes = await generateDocument(s, 'export-pack', fontBytes, { ...meta, state: 'final' })
  assert.ok(pages(bytes) >= 8, `expected many pages, got ${pages(bytes)}`)
  const text = extract(bytes)
  if (text.status === 0) {
    assert.match(text.stdout, /Product 50/)
    assert.match(text.stdout, /INVOICE TOTAL/)
    assert.match(text.stdout, /USD 62,600\.00/) // 50 × 100 × 12.50 = 62,500 + 120 − 20
    assert.match(text.stdout, /FINAL/)
    assert.match(text.stdout, /Page 1 of/)
  }
})

test('zip writer produces a valid archive with correct CRCs', () => {
  const zip = createZip([{ name: 'a.txt', bytes: Buffer.from('hello') }, { name: 'dir/b.json', bytes: Buffer.from('{}') }])
  assert.equal(zip.readUInt32LE(0), 0x04034b50)
  assert.equal(crc32(Buffer.from('hello')), 0x3610a686)
  assert.equal(zip.readUInt16LE(zip.length - 22 + 10), 2)
  assert.ok(zip.includes(Buffer.from('dir/b.json')))
})
