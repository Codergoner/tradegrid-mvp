// Database access. Uses Node's built-in SQLite (node:sqlite) so a pilot needs no native build step.
// The schema lives in ./migrations/*.sql and is applied in order, once, inside a transaction.
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations')

export function openDatabase(filePath = process.env.TRADEGRID_DB_PATH || path.join(process.cwd(), 'data', 'tradegrid.sqlite')) {
  if (filePath !== ':memory:') fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const db = new DatabaseSync(filePath)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  const applied = migrate(db)
  return wrap(db, filePath, applied)
}

export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
  const done = new Set(db.prepare('SELECT name FROM schema_migrations').all().map(row => row.name))
  const files = fs.readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort()
  const applied = []
  for (const name of files) {
    if (done.has(name)) continue
    const sql = fs.readFileSync(path.join(migrationsDir, name), 'utf8')
    db.exec('BEGIN')
    try {
      db.exec(sql)
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString())
      db.exec('COMMIT')
      applied.push(name)
    } catch (error) {
      db.exec('ROLLBACK')
      throw new Error(`Migration ${name} failed: ${error.message}`)
    }
  }
  return applied
}

function wrap(db, filePath, applied) {
  const cache = new Map()
  const prepare = sql => { let stmt = cache.get(sql); if (!stmt) { stmt = db.prepare(sql); cache.set(sql, stmt) } return stmt }
  let depth = 0
  const api = {
    raw: db, filePath, appliedMigrations: applied,
    run: (sql, ...params) => prepare(sql).run(...params),
    get: (sql, ...params) => prepare(sql).get(...params),
    all: (sql, ...params) => prepare(sql).all(...params),
    exec: sql => db.exec(sql),
    /** Runs fn inside a transaction (BEGIN IMMEDIATE). Nested calls join the outer transaction. */
    tx(fn) {
      if (depth > 0) { depth++; try { return fn(api) } finally { depth-- } }
      db.exec('BEGIN IMMEDIATE'); depth = 1
      try { const result = fn(api); db.exec('COMMIT'); return result } catch (error) { try { db.exec('ROLLBACK') } catch { /* already rolled back */ } throw error } finally { depth = 0 }
    },
    close: () => { cache.clear(); db.close() }
  }
  return api
}

export const now = () => new Date().toISOString()
export const parseJson = (text, fallback = null) => { try { return text === null || text === undefined ? fallback : JSON.parse(text) } catch { return fallback } }
