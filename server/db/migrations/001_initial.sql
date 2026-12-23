-- TradeGrid schema v1. Written in portable SQL (SQLite dialect; see docs/OPERATIONS.md for the PostgreSQL mapping).
-- Money and quantities are stored as decimal TEXT and computed with scaled integers; never as floating point.

CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE memberships (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('admin','operations','reviewer','readonly')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, user_id)
);

CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operations','reviewer','readonly')),
  code_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  accepted_by TEXT REFERENCES users(id)
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  issued_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE company_profiles (
  organization_id TEXT PRIMARY KEY REFERENCES organizations(id),
  exporter_json TEXT NOT NULL,
  preferences_json TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE TABLE shipments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  reference TEXT NOT NULL,
  invoice_number TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('draft','ready_for_review','changes_requested','approved','archived')),
  destination_country TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT '',
  departure_date TEXT,
  arrival_date TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  material_revision INTEGER NOT NULL DEFAULT 1,
  material_fingerprint TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  updated_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT,
  UNIQUE (organization_id, reference)
);
CREATE INDEX shipments_org_status ON shipments(organization_id, status);
CREATE INDEX shipments_org_departure ON shipments(organization_id, departure_date);

CREATE TABLE shipment_products (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL DEFAULT '',
  hs_code TEXT NOT NULL DEFAULT '',
  country_of_origin TEXT NOT NULL DEFAULT '',
  quantity TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  unit_price TEXT NOT NULL DEFAULT '',
  net_weight TEXT NOT NULL DEFAULT '',
  gross_weight TEXT NOT NULL DEFAULT '',
  package_count TEXT NOT NULL DEFAULT '',
  package_type TEXT NOT NULL DEFAULT '',
  screening_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE (shipment_id, position)
);

CREATE TABLE ruleset_versions (
  version TEXT PRIMARY KEY,
  reviewed_on TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  rules_json TEXT NOT NULL,
  first_seen_at TEXT NOT NULL
);

CREATE TABLE requirement_evaluations (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  ruleset_version TEXT NOT NULL REFERENCES ruleset_versions(version),
  material_revision INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  changes_json TEXT NOT NULL DEFAULT '[]',
  evaluated_by TEXT REFERENCES users(id),
  evaluated_at TEXT NOT NULL
);
CREATE INDEX evaluations_shipment ON requirement_evaluations(shipment_id, evaluated_at);

CREATE TABLE evidence_records (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  rule_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('not_assessed','information_missing','action_required','evidence_uploaded','pending_review','verified','rejected','not_applicable')),
  reported_state TEXT NOT NULL DEFAULT 'not_started',
  reference_number TEXT NOT NULL DEFAULT '',
  issued_on TEXT,
  expires_on TEXT,
  submitter_note TEXT NOT NULL DEFAULT '',
  submitted_by TEXT REFERENCES users(id),
  submitted_at TEXT,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  reviewer_comment TEXT NOT NULL DEFAULT '',
  not_applicable_reason TEXT NOT NULL DEFAULT '',
  material_revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (shipment_id, rule_id)
);

CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL REFERENCES evidence_records(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  uploaded_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('commercial-invoice','packing-list','shipment-summary')),
  version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('draft','final')),
  source_revision INTEGER NOT NULL,
  source_material_revision INTEGER NOT NULL,
  ruleset_version TEXT,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  render_json TEXT NOT NULL,
  generated_by TEXT NOT NULL REFERENCES users(id),
  generated_at TEXT NOT NULL,
  UNIQUE (shipment_id, type, version)
);

CREATE TABLE review_decisions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('submitted','approved','changes_requested','withdrawn','superseded')),
  comment TEXT NOT NULL DEFAULT '',
  material_revision INTEGER NOT NULL,
  ruleset_version TEXT,
  evaluation_id TEXT REFERENCES requirement_evaluations(id),
  decided_by TEXT NOT NULL REFERENCES users(id),
  decided_at TEXT NOT NULL,
  superseded_at TEXT,
  superseded_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX decisions_shipment ON review_decisions(shipment_id, decided_at);

CREATE TABLE audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  organization_id TEXT REFERENCES organizations(id),
  actor_user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX audit_org_time ON audit_events(organization_id, created_at);
CREATE INDEX audit_resource ON audit_events(resource_type, resource_id);
-- Append-only at the database level: updates and deletes are refused by triggers.
-- This is not tamper-proof against someone with write access to the database file.
CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END;
CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END;

CREATE TABLE idempotency_keys (
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, key)
);

CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start TEXT NOT NULL
);
