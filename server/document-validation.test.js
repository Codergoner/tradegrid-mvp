import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyDocument, validateDocumentPacket } from '../shared/document-validation.js'

const shipment = {
  shipment: { destinationCountry: 'Singapore', mode: 'Land', preferentialTariff: true, productCategory: 'General', strategicGoods: 'No' },
  products: [{ description: 'Instant white coffee in retail sachets', hsCode: '2101.12', netWeight: 10, grossWeight: 12 }],
}

test('classifies common export document names', () => {
  assert.equal(classifyDocument('Commercial Invoice.pdf'), 'invoice')
  assert.equal(classifyDocument('Packing_List.pdf'), 'packing-list')
  assert.equal(classifyDocument('Form D - Origin.pdf'), 'origin')
  assert.equal(classifyDocument('Customs K2 Declaration.pdf'), 'permit')
})

test('reports metadata checks without claiming the underlying documents are verified', () => {
  const report = validateDocumentPacket({ ...shipment, shipment: { ...shipment.shipment, destinationCountry: 'Thailand', preferentialTariff: false } }, [
    { name: 'Commercial Invoice.pdf' }, { name: 'Packing List.pdf' }, { name: 'K2 Export Permit.pdf' },
  ])
  assert.equal(report.status, 'No metadata blockers')
  assert.equal(report.critical.length, 0)
  assert.equal(report.warnings.length, 0)
})

test('checks invalid later product lines as well as the first',()=>{
  const report=validateDocumentPacket({...shipment,products:[...shipment.products,{description:'goods',hsCode:'',netWeight:3,grossWeight:2}]},[{name:'invoice.pdf'},{name:'packing-list.pdf'}])
  assert.ok(report.critical.some(message=>message.includes('Product 2: HS code')))
  assert.ok(report.critical.some(message=>message.includes('Product 2: packing weights')))
})

test('flags missing invoice, packing list and HS code as critical', () => {
  const report = validateDocumentPacket({ ...shipment, products: [{ ...shipment.products[0], hsCode: '' }] }, [])
  assert.ok(report.critical.length >= 3)
  assert.equal(report.status, 'Needs review')
})
