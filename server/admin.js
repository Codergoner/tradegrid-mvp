// Operator command line, for the person who runs the server. It works on the database directly, so it
// needs no login; whoever can run it already has the data.
//
//   npm run admin -- accounts                       list organisations, members and roles
//   npm run admin -- reset-password --email a@b.c   one-hour token for the reset page (locked-out administrator)
//   npm run admin -- backup --out /backups          database snapshot and file copy, safe while the app runs
//   npm run admin -- purge                          delete expired sessions, reset tokens and rate-limit rows
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDatabase } from './db/index.js'
import { backup, purgeExpired, issueOperatorReset, listAccounts } from './maintenance.js'

const USAGE = `Usage: node server/admin.js <command>
  accounts                        list organisations, members and roles
  reset-password --email <email>  issue a one-hour password-reset token
  backup [--out <folder>]         write a backup (default ./backups)
  purge                           delete expired sessions, reset tokens and rate-limit rows`

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!match || line.trim().startsWith('#')) continue
    if (process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2')
  }
}
const option = (argv, name) => { const index = argv.indexOf(`--${name}`); return index >= 0 ? argv[index + 1] : undefined }

export function runAdmin(argv, { db, storageDir, log = console.log } = {}) {
  const [command] = argv
  if (command === 'accounts') {
    const rows = listAccounts(db)
    if (!rows.length) log('No accounts yet. Open the app and register the first administrator.')
    for (const row of rows) log(`${row.organization}\t${row.email}\t${row.role}\t${row.member_active && row.user_active ? 'active' : 'inactive'}\t${row.name}`)
    return rows
  }
  if (command === 'reset-password') {
    const email = option(argv, 'email')
    if (!email) throw new Error('reset-password needs --email <address>.')
    const result = issueOperatorReset(db, email)
    log(`Reset token for ${result.email} (valid until ${result.expiresAt}, single use):\n\n  ${result.token}\n\nGive it to the account holder. They open the app, choose "Have a reset token?" on the sign-in page and set a new password.`)
    return result
  }
  if (command === 'backup') {
    const result = backup(db, storageDir, option(argv, 'out') || path.join(process.cwd(), 'backups'))
    log(`Backup written to ${result.dir}\n  database ${result.databaseBytes} bytes, ${result.storageFiles} stored files, ${result.organisations} organisations, ${result.users} users, ${result.shipments} shipments.\nKeep it encrypted and off this machine; it contains company and shipment data.`)
    return result
  }
  if (command === 'purge') {
    const result = purgeExpired(db)
    log(`Removed ${result.sessions} sessions, ${result.passwordResets} reset tokens, ${result.rateLimits} rate-limit rows, ${result.idempotencyKeys} idempotency keys.`)
    return result
  }
  throw new Error(USAGE)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadDotEnv(path.join(process.cwd(), '.env'))
  const argv = process.argv.slice(2)
  if (!argv.length || argv[0] === 'help' || argv[0] === '--help') { console.log(USAGE); process.exit(0) }
  let db
  try {
    db = openDatabase()
    runAdmin(argv, { db, storageDir: process.env.TRADEGRID_STORAGE_DIR || path.join(process.cwd(), 'data', 'storage') })
  } catch (error) { console.error(error.message); process.exitCode = 1 } finally { db?.close() }
}
