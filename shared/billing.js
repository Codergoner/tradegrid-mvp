const planDefinitions = [
  { id: 'starter', name: 'Starter', description: 'A plan for individual export teams.' },
  { id: 'professional', name: 'Professional', description: 'A plan for growing export operations.' },
]

export function safeStripeUrl(value, kind = 'payment') {
  try {
    const url = new URL(value)
    const validHost = kind === 'portal' ? 'billing.stripe.com' : 'buy.stripe.com'
    if (url.protocol !== 'https:' || url.hostname !== validHost || url.username || url.password || url.port || url.hash) return null
    if (kind === 'portal' ? !/^\/p\/login\/(test_)?[a-zA-Z0-9]+$/.test(url.pathname) : !/^\/(test_)?[a-zA-Z0-9]+$/.test(url.pathname)) return null
    return url.href
  } catch { return null }
}

export function billingConfig(env = {}) {
  const mode = env.TRADEGRID_BILLING_MODE === 'live' ? 'live' : 'test'
  const plans = planDefinitions.map(plan => {
    const prefix = `STRIPE_${plan.id.toUpperCase()}`
    const candidate = safeStripeUrl(env[`${prefix}_PAYMENT_LINK`])
    const testLink = candidate ? new URL(candidate).pathname.startsWith('/test_') : false
    const url = candidate && (mode === 'test' ? testLink : !testLink) ? candidate : null
    return { ...plan, priceLabel: env[`${prefix}_PRICE_LABEL`] || 'Price shown at checkout', url, available: Boolean(url) }
  })
  const candidatePortal = safeStripeUrl(env.STRIPE_CUSTOMER_PORTAL_LINK, 'portal')
  const portal = candidatePortal && new URL(candidatePortal).pathname.includes('/test_') === (mode === 'test') ? candidatePortal : null
  return { mode, connected: plans.some(p=>p.available), plans, portal, subscriptionStatus: 'Not verified in this prototype' }
}
