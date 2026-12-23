# Operations: configuration, deployment, backup and migration

## Configuration

Copy `.env.example` to `.env` (the server loads it at startup; variables already set in the environment win).

| Variable | Required | Purpose |
|---|---|---|
| `TRADEGRID_LINK_SECRET` | Recommended | HMAC secret for short-lived (five-minute) download links. If it is not set, the server creates one on first start and keeps it in `.link-secret` beside the database, so it lasts as long as the data does. |
| `TRADEGRID_DB_PATH` | No (default `./data/tradegrid.sqlite`) | SQLite database file. WAL mode; `-wal`/`-shm` side files appear next to it. |
| `TRADEGRID_STORAGE_DIR` | No (default `./data/storage`) | Private storage for attachments and generated PDFs. Must not be served by a web server. |
| `PORT`, `HOST` | No | Listen address (default `3001`, `0.0.0.0`). |
| `NODE_ENV=production` | Recommended | Marks session cookies `Secure` (HTTPS only) and sends `Strict-Transport-Security`. |
| `TRADEGRID_EPHEMERAL` | No | `1` shows users a warning that the server erases its data on restart; `0` hides it. Detected automatically on Render when `TRADEGRID_DB_PATH` is not set. |
| `TRADEGRID_SECURE_COOKIES=1` | When behind TLS | Forces `Secure` cookies without `NODE_ENV=production`. |
| `TRADEGRID_TRUST_PROXY=1` | When behind a reverse proxy | Trust `X-Forwarded-For` so rate limiting sees client IPs. |
| `TRADEGRID_ALLOWED_ORIGINS` | No | Extra origins permitted for state-changing requests (normally same-origin only). |
| `TRADEGRID_REGISTRATION` | No (default `open`) | `open`: anyone who can reach the server can create an organisation (a shared service). `invite`: the first organisation can be created, after that new accounts need an invite code (one company's own server). |
| `TRADEGRID_OPERATOR_NAME`, `TRADEGRID_SUPPORT_EMAIL` | Recommended | Shown on the sign-in page and in the sidebar so users know who runs the server and where to ask for help. |
| `STRIPE_*`, `TRADEGRID_BILLING_MODE` | No | Public Stripe payment links for the Plans page (no secret keys). The Plans page is hidden from the menu until a link is configured. |

Secrets are read only on the server. The frontend bundle contains no secrets; confirm with `grep -r TRADEGRID_LINK_SECRET dist/` after a build (expect no matches).

## Deployment (single node)

1. Install Node.js 22.13+ and clone the repository on the server.
2. `npm ci --omit=dev` is **not** sufficient because the build needs Vite: run `npm ci && npm run build` on the server or in CI, then deploy `dist/`, `server/`, `shared/`, `assets/`, `package.json` and production `node_modules`.
3. Create `.env` with `NODE_ENV=production`, a strong `TRADEGRID_LINK_SECRET`, `TRADEGRID_DB_PATH` and `TRADEGRID_STORAGE_DIR` on a persistent, backed-up volume (outside the web root, mode 700).
4. Run `npm start` under a process supervisor (systemd, pm2). Example systemd unit:
   ```ini
   [Service]
   WorkingDirectory=/srv/tradegrid
   EnvironmentFile=/srv/tradegrid/.env
   ExecStart=/usr/bin/node server/index.js
   Restart=always
   User=tradegrid
   ```
5. Put a TLS-terminating reverse proxy (nginx, Caddy) in front; set `TRADEGRID_TRUST_PROXY=1` and `TRADEGRID_SECURE_COOKIES=1`. Pass the `Host` header through unchanged (CSRF origin checks compare against it).
6. First run: open the app and register the first administrator (this creates the organisation), complete **Company settings**, then invite colleagues from **Team & access**. `npm run seed` is for demonstrations only: it creates accounts with a published password and refuses to run when `NODE_ENV=production`.
7. Health check: `GET /api/health`.

### Deployment with Docker

`Dockerfile` and `docker-compose.yml` build one container that serves the API and the web app and keeps its data in the `tradegrid-data` volume (`/data`).

```bash
cp .env.example .env        # set TRADEGRID_LINK_SECRET; set TRADEGRID_REGISTRATION=invite for a single company
docker compose up -d --build
docker compose exec tradegrid node server/admin.js accounts
```

The container listens on `127.0.0.1:3001` and marks cookies `Secure`, so it must sit behind an HTTPS reverse proxy before anyone can sign in from another machine. A minimal Caddy site block is `tradegrid.example.com { reverse_proxy 127.0.0.1:3001 }`. These files were written for this release and have not been built on a Docker host yet: build once and sign in before giving the address to users.

### Deployment on Render

A Render web service connected to the GitHub repository deploys on every push to `main`. Settings: build command `npm install && npm run build`, start command `npm start` (or `node server/index.js`). Nothing else is needed for the service to start: Render supplies `PORT` and `NODE_ENV=production`, the Node version comes from `.node-version`, and the link secret is created on first start.

**Data does not survive on a service without a disk.** Render erases local files on every deploy and restart, and a free service also restarts after 15 minutes without traffic. TradeGrid keeps its database and files on local disk, so on such a service every account, shipment and document disappears each time. The app detects this, logs a warning and shows users a "Demonstration server" notice. For real use, move the service to a paid instance, attach a persistent disk (for example mounted at `/var/data`), and set `TRADEGRID_DB_PATH=/var/data/tradegrid.sqlite` and `TRADEGRID_STORAGE_DIR=/var/data/storage`; the notice then goes away. Also set `TRADEGRID_REGISTRATION`, `TRADEGRID_OPERATOR_NAME`, `TRADEGRID_SUPPORT_EMAIL` and `TRADEGRID_TRUST_PROXY=1` in the service's Environment page.

## Operator commands

Run on the server, in the project folder (inside Docker: `docker compose exec tradegrid node server/admin.js …`). They work on the database directly and need no login.

| Command | Purpose |
|---|---|
| `npm run admin -- accounts` | List every organisation, member, role and whether the account is active. |
| `npm run admin -- reset-password --email person@company.com` | Print a one-hour, single-use reset token for someone who is locked out, including an organisation's only administrator. They enter it under **Have a reset token?** on the sign-in page. The token is recorded in the audit log as issued by the operator; its value is not. |
| `npm run backup -- --out /backups` | Write a consistent database snapshot, a copy of the storage folder and a manifest into a new timestamped folder, while the app keeps running. |
| `npm run admin -- purge` | Delete expired sessions, reset tokens, rate-limit rows and idempotency keys older than 30 days. The server also does this at start and every six hours; the audit log is never purged. |

Scaling note: SQLite with WAL handles a pilot (tens of concurrent users, single process). Run exactly one API process per database file. For multi-process or multi-node deployments move to PostgreSQL (below).

## Backups

Everything durable lives in two places: the SQLite database and the storage directory. Back them up together. The simplest way is `npm run backup -- --out /backups` from a daily cron job, which does both and writes a manifest; the commands below do the same by hand.

```bash
# Consistent database snapshot while the app runs (requires the sqlite3 CLI) …
sqlite3 /srv/tradegrid/data/tradegrid.sqlite ".backup '/backups/tradegrid-$(date +%F).sqlite'"
# … or with Node only:
node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync(process.argv[1]).exec(\"VACUUM INTO '\"+process.argv[2]+\"'\")" /srv/tradegrid/data/tradegrid.sqlite /backups/tradegrid-$(date +%F).sqlite
# Files
tar czf /backups/tradegrid-storage-$(date +%F).tgz -C /srv/tradegrid/data storage
```

Keep backups encrypted and off-host; they contain company and shipment data. Test a restore at least once before the pilot starts.

### Restore

1. Stop the API process.
2. Replace `tradegrid.sqlite` (delete stale `-wal`/`-shm` files) and the `storage` directory with the backup copies.
3. Start the API. Migrations are idempotent; the server reports any newly applied migration.
4. Check `GET /api/health`, sign in, open a shipment and download a document to verify file storage.

Document rows record the SHA-256 of each PDF; a mismatch between a restored file and its row indicates an inconsistent backup pair.

## Schema migrations

Migrations are plain SQL files in `server/db/migrations/`, applied in filename order inside a transaction and recorded in `schema_migrations`. To change the schema, add `002_description.sql`; never edit an applied migration. The server applies pending migrations at startup, so take a backup before deploying a version that adds one.

## Migrating prototype data

The prototype stored shipments in `server/data/shipments.json` or in `tradegrid-workspace-v1` browser backups. Import them into an organisation:

```bash
npm run import:legacy -- --file server/data/shipments.json --user ops@example.com
```

Mapping: legacy `id` → `reference`, `cartonCount` → `packageCount`, prototype screening dropdowns (`Filed / accepted`, `Issued`, `Obtained`…) → **user-reported** evidence states that a reviewer must verify; nothing is imported as verified. Imported shipments start as drafts with a fresh evaluation against the current ruleset. Duplicate references are skipped and reported.

## PostgreSQL path

The schema (`001_initial.sql`) uses portable types (TEXT/INTEGER) and standard constraints. Moving to PostgreSQL means:

1. Replace `server/db/index.js` with a driver-backed implementation exposing the same `run/get/all/tx` API (synchronous calls become `await`; the services use no SQLite-specific SQL except `INSERT … ON CONFLICT`, `COALESCE`, `AUTOINCREMENT` → `GENERATED ALWAYS AS IDENTITY`, and the two audit triggers → a trigger function raising an exception).
2. Convert migrations accordingly and copy data table by table (every table has text primary keys, so ids are stable).
3. Move `TRADEGRID_STORAGE_DIR` to object storage (S3-compatible) behind the same `storage.js` interface; signed links already exist.

This is a defined path, not an implemented one; see the completion report.

## Operational checklist before a pilot

- [ ] `NODE_ENV=production` and the data directory on persistent storage: the sign-in page must **not** show the "Demonstration server" notice
- [ ] TLS in front, `Secure` cookies confirmed in the browser
- [ ] Backup job scheduled and restore rehearsed
- [ ] First administrator registered and Company settings completed; seed accounts **not** present (`npm run admin -- accounts` lists no `@example.com` address)
- [ ] `TRADEGRID_REGISTRATION` chosen deliberately: `invite` unless this server is meant to take sign-ups from the public
- [ ] `TRADEGRID_OPERATOR_NAME` and `TRADEGRID_SUPPORT_EMAIL` set, and someone reads that mailbox
- [ ] Users told who holds their data, where it is stored and how to get a copy (Company settings → Download organisation data)
- [ ] `npm test` passes on the deployed Node version
- [ ] Regulatory sources page reviewed by a responsible person; ruleset review date acceptable for the pilot
