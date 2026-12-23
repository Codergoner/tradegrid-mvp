// Legacy stateless API handler kept so the old hosted-worker build (server/sites-worker.js, worker/) still compiles.
// The multi-user application lives in server/app.js (Express + SQLite). This handler only exposes read-only reference
// endpoints and refuses everything else, so an old deployment can never pretend to store shipments.
import { regulationSources, REGULATION_VERSION, LAST_VERIFIED } from '../shared/compliance.js'
import { billingConfig } from '../shared/billing.js'

const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': 'application/json; charset=utf-8' }
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers })

export async function handleApi(request, { env = {} } = {}) {
  const path = new URL(request.url).pathname
  if (path === '/api/health' && request.method === 'GET') return json({ ok: true, storage: 'none', mode: 'legacy-static-worker', note: 'Run the Express server (npm start) for the full application.' })
  if (path === '/api/regulations' && request.method === 'GET') return json({ version: REGULATION_VERSION, lastVerified: LAST_VERIFIED, sources: regulationSources })
  if (path === '/api/billing/config' && request.method === 'GET') return json(billingConfig(env))
  return json({ error: 'This endpoint is only available from the TradeGrid application server (server/index.js), which provides authenticated, organisation-scoped storage.' }, 410)
}
