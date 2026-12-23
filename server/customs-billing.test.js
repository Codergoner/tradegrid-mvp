import test from 'node:test'
import assert from 'node:assert/strict'
import { countryProfiles, profileFor, newCustomsDraft, validateCustomsDraft, customsTotals, customsPackHtml } from '../shared/customs.js'
import { billingConfig, safeStripeUrl } from '../shared/billing.js'

function completeDraft() {
  const d=newCustomsDraft()
  Object.assign(d,{reference:'TEST-1',invoiceNumber:'INV-1',invoiceDate:'2026-09-29'})
  Object.assign(d.exporter,{companyName:'Test exporter',registrationNumber:'DEMO-1',address:'Example address',email:'test@example.com'})
  Object.assign(d.buyer,{companyName:'Test buyer',address:'Example consignee address'})
  Object.assign(d.shipment,{departureDate:'2026-10-10'})
  Object.assign(d.customs,{importerId:'DEMO-2',agentName:'Test agent',loadingPort:'Port Klang',dischargePort:'Singapore',restrictionReviewed:true,permitReview:'Confirmed not required'})
  d.products=[{name:'Test item',description:'Illustrative test item',hsCode:'123456',hsConfirmed:true,countryOfOrigin:'Malaysia',quantity:2,unit:'pieces',unitPrice:10,netWeight:2,grossWeight:3,cartonCount:1}]
  return d
}
test('all supported destinations produce preparation packs with the correct filing route',()=>{
  for(const [country,profile] of Object.entries(countryProfiles)) {
    const d=completeDraft();d.shipment.destinationCountry=country
    assert.deepEqual(validateCustomsDraft(d),[])
    const html=customsPackHtml(d)
    assert.ok(html.includes(profile.filing));assert.ok(html.includes('NOT AN OFFICIAL DECLARATION OR CERTIFICATE'))
    assert.ok(html.includes('Not submitted'))
  }
})
test('multiple product totals and invalid weights are handled',()=>{
  const d=completeDraft();d.products.push({...d.products[0],quantity:3,unitPrice:8,netWeight:4,grossWeight:5,cartonCount:2})
  assert.deepEqual(customsTotals(d),{value:44,net:6,gross:8,packages:3})
  d.products[1].grossWeight=1
  assert.ok(validateCustomsDraft(d).some(x=>x.label.includes('gross weight must')))
})
test('preferential origin does not become complete without reviewed evidence',()=>{
  const d=completeDraft();d.shipment.preferentialTariff=true
  const issues=validateCustomsDraft(d)
  assert.ok(issues.some(x=>x.label.includes('origin eligibility')))
  assert.ok(issues.some(x=>x.label.includes('Cost Analysis')))
})
test('external status needs references and is never treated as verified',()=>{
  const d=completeDraft();d.external.status='Approval reported externally'
  assert.ok(validateCustomsDraft(d).some(x=>x.label.includes('declaration reference')))
  assert.ok(customsPackHtml(d).includes('user entered, not verified'))
})
test('generated files escape untrusted form text',()=>{
  const d=completeDraft();d.exporter.companyName='<script>alert(1)</script>';d.customs.notes='<img src=x onerror=alert(1)>'
  const html=customsPackHtml(d)
  assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;script&gt;'))
})
test('blank or invalid product details remain incomplete',()=>{
  assert.ok(validateCustomsDraft(newCustomsDraft()).length>10)
  const d=completeDraft();d.products[0].hsCode='invalid';d.products[0].unitPrice='Infinity';d.products[0].cartonCount=1.5
  assert.ok(validateCustomsDraft(d).length>=3)
})
test('payment URLs reject non-Stripe hosts and unsafe schemes',()=>{
  for(const value of ['http://buy.stripe.com/test_123','https://buy.stripe.com.evil.com/test_123','https://evil.com/','javascript:alert(1)','https://user:pass@buy.stripe.com/test_123','https://buy.stripe.com:444/test_123','https://buy.stripe.com/']) assert.equal(safeStripeUrl(value),null)
  assert.equal(safeStripeUrl('https://buy.stripe.com/test_abc123'),'https://buy.stripe.com/test_abc123')
})
test('missing payment settings fail closed and test mode rejects live links',()=>{
  assert.equal(billingConfig().connected,false)
  assert.equal(billingConfig({STRIPE_STARTER_PAYMENT_LINK:'https://buy.stripe.com/abc123'}).connected,false)
  const config=billingConfig({STRIPE_STARTER_PAYMENT_LINK:'https://buy.stripe.com/test_abc123',STRIPE_STARTER_PRICE_LABEL:'MYR 50 / month'})
  assert.equal(config.connected,true);assert.equal(config.plans[0].priceLabel,'MYR 50 / month')
  assert.equal(config.subscriptionStatus,'Not verified in this prototype')
})
test('live mode requires an explicit setting and matching Stripe portal',()=>{
  const config=billingConfig({TRADEGRID_BILLING_MODE:'live',STRIPE_PROFESSIONAL_PAYMENT_LINK:'https://buy.stripe.com/abc123',STRIPE_CUSTOMER_PORTAL_LINK:'https://billing.stripe.com/p/login/test_abc123'})
  assert.equal(config.plans[1].available,true);assert.equal(config.portal,null)
})

test('the worksheet opens for a destination without a reviewed profile instead of failing', () => {
  // Every field the worksheet screen reads from a profile must exist for any country, including none at all.
  const fields = Object.keys(countryProfiles.Singapore)
  for (const country of ['Bangladesh', 'Netherlands', 'United States', 'Atlantis', '', undefined]) {
    const profile = profileFor(country)
    assert.equal(profile.generic, true)
    for (const field of fields) assert.equal(typeof profile[field], 'string', `${field} for ${country}`)
    assert.equal(profile.url + profile.portal + profile.checkUrl, '', 'no links are invented for an unreviewed destination')
  }
  assert.equal(profileFor('Thailand'), countryProfiles.Thailand)
  const draft = newCustomsDraft({ id: 'TG-2026-0005', shipment: { destinationCountry: 'Bangladesh', originCountry: 'Malaysia' }, products: [{ name: 'Batik cotton fabric' }] })
  assert.equal(draft.shipment.destinationCountry, 'Bangladesh')
  assert.ok(validateCustomsDraft(draft).some(issue => issue.label === 'Supported destination country'), 'the worksheet still says the destination is not one it covers')
  assert.match(customsPackHtml(draft), /TG-2026-0005/)
})
