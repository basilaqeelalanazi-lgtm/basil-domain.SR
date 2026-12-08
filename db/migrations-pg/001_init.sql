-- 001_init.sql — مخطط قاعدة Supabase/PostgreSQL
-- الأوقات (created_at ...) تُخزَّن كأرقام Unix milliseconds في BIGINT.
-- التواريخ اليومية (visit_date / start_date ...) تُخزَّن كنص YYYY-MM-DD.
-- ملاحظة: لا يوجد FTS5 هنا؛ البحث يستخدم ILIKE على 30 ألف سجل.

CREATE TABLE IF NOT EXISTS sites (
  id      TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id             SERIAL PRIMARY KEY,
  username       TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  name           TEXT NOT NULL,
  position       TEXT,
  role           TEXT NOT NULL CHECK (role IN ('admin','editor','eye_follow_up','dhahran_follow_up','viewer')),
  active         INTEGER NOT NULL DEFAULT 1,
  allowed_sites  TEXT NOT NULL DEFAULT 'Eye,Dhahran',
  phone          TEXT,
  email          TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at     BIGINT NOT NULL,
  updated_at     BIGINT NOT NULL,
  last_login_at  BIGINT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_users_active ON users(active);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   BIGINT NOT NULL,
  expires_at   BIGINT NOT NULL,
  last_seen_at BIGINT NOT NULL,
  ip           TEXT,
  user_agent   TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS contractors (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  company    TEXT,
  phone      TEXT,
  email      TEXT,
  specialty  TEXT,
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','archived')),
  address    TEXT,
  tax_number TEXT,
  notes      TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  created_by TEXT,
  updated_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_contractors_status ON contractors(status, name);
CREATE INDEX IF NOT EXISTS idx_contractors_name ON contractors(LOWER(name));

CREATE TABLE IF NOT EXISTS contracts (
  id            SERIAL PRIMARY KEY,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE RESTRICT,
  number        TEXT NOT NULL,
  title         TEXT NOT NULL,
  start_date    TEXT,
  end_date      TEXT,
  value         DOUBLE PRECISION,
  scope         TEXT,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','archived')),
  notes         TEXT,
  created_at    BIGINT NOT NULL,
  updated_at    BIGINT NOT NULL,
  created_by    TEXT,
  updated_by    TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contracts_number_lower ON contracts (LOWER(number));
CREATE INDEX IF NOT EXISTS idx_contracts_contractor ON contracts(contractor_id);
CREATE INDEX IF NOT EXISTS idx_contracts_end ON contracts(end_date);
CREATE INDEX IF NOT EXISTS idx_contracts_status ON contracts(status);

CREATE TABLE IF NOT EXISTS work_orders (
  id             SERIAL PRIMARY KEY,
  wo_number      TEXT NOT NULL,
  site_id        TEXT NOT NULL REFERENCES sites(id),
  department     TEXT,
  location       TEXT,
  office         TEXT,
  description    TEXT,
  description_en TEXT,
  status         TEXT NOT NULL DEFAULT 'in_progress'
                 CHECK (status IN ('in_progress','waiting_parts','waiting_contractor','closed')),
  priority       TEXT NOT NULL DEFAULT 'normal'
                 CHECK (priority IN ('low','normal','high','urgent')),
  contractor_id  INTEGER REFERENCES contractors(id) ON DELETE SET NULL,
  contract_id    INTEGER REFERENCES contracts(id) ON DELETE SET NULL,
  legacy_status  TEXT,
  created_at     BIGINT NOT NULL,
  updated_at     BIGINT NOT NULL,
  due_date       TEXT,
  delivered_at   BIGINT,
  delivered_to   TEXT,
  delivered_by   TEXT,
  closed_at      BIGINT,
  archived       INTEGER NOT NULL DEFAULT 0,
  created_by     TEXT,
  updated_by     TEXT,
  UNIQUE (wo_number, site_id)
);
CREATE INDEX IF NOT EXISTS idx_wo_status_date ON work_orders(status, archived, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wo_site_status ON work_orders(site_id, status, archived);
CREATE INDEX IF NOT EXISTS idx_wo_open_date ON work_orders(created_at DESC) WHERE archived = 0 AND status <> 'closed';
CREATE INDEX IF NOT EXISTS idx_wo_contractor ON work_orders(contractor_id);
CREATE INDEX IF NOT EXISTS idx_wo_contract ON work_orders(contract_id);
CREATE INDEX IF NOT EXISTS idx_wo_created ON work_orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wo_due ON work_orders(due_date) WHERE archived = 0 AND status <> 'closed';
CREATE INDEX IF NOT EXISTS idx_wo_number ON work_orders(wo_number);

CREATE TABLE IF NOT EXISTS visits (
  id              SERIAL PRIMARY KEY,
  contractor_id   INTEGER NOT NULL REFERENCES contractors(id) ON DELETE RESTRICT,
  work_order_id   INTEGER REFERENCES work_orders(id) ON DELETE SET NULL,
  site_id         TEXT REFERENCES sites(id),
  visit_date      TEXT NOT NULL,
  visit_time      TEXT,
  representatives TEXT,
  location        TEXT,
  work_done       TEXT,
  notes           TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled')),
  created_at      BIGINT NOT NULL,
  updated_at      BIGINT NOT NULL,
  created_by      TEXT,
  updated_by      TEXT
);
CREATE INDEX IF NOT EXISTS idx_visits_wo ON visits(work_order_id);
CREATE INDEX IF NOT EXISTS idx_visits_contractor ON visits(contractor_id, visit_date DESC);
CREATE INDEX IF NOT EXISTS idx_visits_date ON visits(visit_date DESC);
CREATE INDEX IF NOT EXISTS idx_visits_status ON visits(status, visit_date DESC);
CREATE INDEX IF NOT EXISTS idx_visits_site ON visits(site_id, visit_date DESC);

CREATE TABLE IF NOT EXISTS notes (
  id            SERIAL PRIMARY KEY,
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  text          TEXT NOT NULL,
  username      TEXT,
  name          TEXT,
  created_at    BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_wo ON notes(work_order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS wo_history (
  id            SERIAL PRIMARY KEY,
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  action        TEXT NOT NULL,
  details       TEXT,
  changes       TEXT,
  username      TEXT,
  name          TEXT,
  created_at    BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_woh_wo ON wo_history(work_order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS attachments (
  id            SERIAL PRIMARY KEY,
  entity_type   TEXT NOT NULL CHECK (entity_type IN ('work_order','visit','contract','contractor')),
  entity_id     INTEGER NOT NULL,
  original_name TEXT NOT NULL,
  stored_name   TEXT NOT NULL UNIQUE,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  uploaded_by   TEXT,
  created_at    BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_att_entity ON attachments(entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_log (
  id          SERIAL PRIMARY KEY,
  at          BIGINT NOT NULL,
  username    TEXT,
  name        TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  details     TEXT,
  ip          TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
