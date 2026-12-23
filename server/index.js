// Entry point: loads .env (if present), validates configuration, starts the HTTP server.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createApp } from './app.js'

loadDotEnv(path.join(process.cwd(), '.env'))

if (!process.env.TRADEGRID_LINK_SECRET) {
  if (process.env.NODE_ENV === 'production') { console.error('TRADEGRID_LINK_SECRET is required in production. See .env.example.'); process.exit(1) }
  process.env.TRADEGRID_LINK_SECRET = crypto.randomBytes(32).toString('hex')
  console.warn('TRADEGRID_LINK_SECRET not set: using a temporary secret. Download links will stop working after a restart. Set it in .env for anything beyond local development.')
}

const app = createApp()
const port = Number(process.env.PORT) || 3001
const host = process.env.HOST || '0.0.0.0'
const server = app.listen(port, host, () => console.log(`TradeGrid API listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port} (database: ${app.db.filePath}, storage: ${app.storage.dir})`))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(() => { app.close(); process.exit(0) }) })

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!match || line.trim().startsWith('#')) continue
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2')
    if (process.env[match[1]] === undefined) process.env[match[1]] = value
  }
}
