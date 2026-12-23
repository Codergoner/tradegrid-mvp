import { useEffect, useState } from 'react'
import { CreditCard, ExternalLink, LockKeyhole, RefreshCw, CheckCircle2 } from 'lucide-react'

export default function Billing({ go }) {
  const [config, setConfig] = useState(null), [error,setError] = useState(''), [loading,setLoading] = useState(true)
  const load = async () => {
    setLoading(true); setError('')
    try { const response = await fetch('/api/billing/config', { cache:'no-store' }); if (!response.ok) throw new Error('Billing information could not be loaded. Please retry.'); setConfig(await response.json()) }
    catch (e) { setError(e.message) } finally { setLoading(false) }
  }
  useEffect(()=>{ load() },[])
  return <section className="trade-extension billing-page">
    <div className="extension-head"><div><span>PAYMENTS</span><h1>Plans & billing</h1><p>Pay for TradeGrid through secure hosted checkout.</p></div><CreditCard size={32}/></div>
    {loading ? <div className="extension-panel" role="status">Loading payment options…</div> : error ? <div className="extension-panel" role="alert"><p>{error}</p><button className="btn ghost" onClick={load}><RefreshCw size={16}/> Retry</button></div> : <>
      <div className={`extension-notice ${config.connected?'info':''}`}><LockKeyhole size={22}/><div><b>{config.connected ? (config.mode==='test'?'Test checkout · no real charges':'Hosted payment checkout') : 'Payments are not connected yet'}</b><p>{config.connected ? 'Review the amount, currency, billing interval and terms on Stripe before confirming a payment.' : 'You can use the prototype for free. Paid checkout becomes available when TradeGrid’s payment account and plan prices are configured.'}</p></div></div>
      <div className="billing-plans"><article className="extension-panel plan-card"><span className="plan-tag">AVAILABLE NOW</span><h2>Prototype</h2><div className="plan-price">Free</div><p>Explore the current TradeGrid tools.</p><ul><li><CheckCircle2 size={16}/> Shipment workspace</li><li><CheckCircle2 size={16}/> Document checks</li><li><CheckCircle2 size={16}/> Customs preparation packs</li></ul><button className="btn soft" onClick={()=>go('customs')}>Prepare customs forms</button></article>
      {config.plans.map(plan=><article className="extension-panel plan-card" key={plan.id}><span className="plan-tag">{plan.available ? config.mode.toUpperCase()+' CHECKOUT' : 'NOT YET AVAILABLE'}</span><h2>{plan.name}</h2><div className="plan-price">{plan.available?plan.priceLabel:'Pricing pending'}</div><p>{plan.description}</p><p className="muted">Final plan inclusions and billing terms appear on the hosted checkout page when available.</p>{plan.available?<a className="btn primary" href={plan.url} target="_blank" rel="noopener noreferrer">{config.mode==='test'?'Open test checkout':'Continue to Stripe'}<ExternalLink size={16}/></a>:<button className="btn ghost" disabled>Checkout unavailable</button>}</article>)}</div>
      <div className="extension-panel billing-management"><div><h2>Receipts & payment details</h2><p>Existing customers can access receipts and manage subscriptions through Stripe’s email sign-in.</p></div>{config.portal?<a className="btn ghost" href={config.portal} target="_blank" rel="noopener noreferrer">Manage billing <ExternalLink size={16}/></a>:<span className="neutral-tag">Billing portal not connected</span>}</div>
      <p className="extension-footnote">TradeGrid does not collect card numbers. This prototype does not verify subscriptions or automatically unlock paid access. Payment receipts and confirmation are provided by Stripe. These payments are for TradeGrid plans, not shipment invoices, customs duties or government certification fees.</p>
    </>}
  </section>
}
