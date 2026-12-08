-- 001_init.sql — المخطط الأساسي لنظام إدارة الصيانة
-- جميع الأوقات (created_at ...) تُخزَّن كأرقام Unix milliseconds.
-- التواريخ اليومية (visit_date / start_date ...) تُخزَّن كنص YYYY-MM-DD.

CREATE TABLE sites (
  id      TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL
);

CREATE TABLE users (
  id             INTEGER PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash  TEXT NOT NULL,
  name           TEXT NOT NULL,
  position       TEXT,
  role           TEXT NOT NULL CHECK (role IN ('admin','editor','eye_follow_up','dhahran_follow_up','viewer')),
  active         INTEGER NOT NULL DEFAULT 1,
  allowed_sites  TEXT NOT NULL DEFAULT 'Eye,Dhahran',
  phone          TEXT,
  email          TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  last_login_at  INTEGER
);
CREATE INDEX idx_users_active ON users(active);
CREATE INDEX idx_users_role ON users(role);

CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,          -- sha256(raw token)
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  ip           TEXT,
  user_agent   TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE contractors (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  company    TEXT,
  phone      TEXT,
  email      TEXT,
  specialty  TEXT,
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','archived')),
  address    TEXT,
  tax_number TEXT,
  notes      TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  created_by TEXT,
  updated_by TEXT
);
CREATE INDEX idx_contractors_status ON contractors(status, name);
CREATE INDEX idx_contractors_name ON contractors(name COLLATE NOCASE);

CREATE TABLE contracts (
  id            INTEGER PRIMARY KEY,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE RESTRICT,
  number        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  title         TEXT NOT NULL,
  start_date    TEXT,
  end_date      TEXT,
  value         REAL,
  scope         TEXT,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','archived')),
  notes         TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  created_by    TEXT,
  updated_by    TEXT
);
CREATE INDEX idx_contracts_contractor ON contracts(contractor_id);
CREATE INDEX idx_contracts_end ON contracts(end_date);
CREATE INDEX idx_contracts_status ON contracts(status);

CREATE TABLE work_orders (
  id             INTEGER PRIMARY KEY,
  wo_number      TEXT NOT NULL,
  site_id        TEXT NOT NULL REFERENCES sites(id),
  department     TEXT,
  location       TEXT,
  office         TEXT,
  description    TEXT,
  description_en TEXT,
  status         TEXT NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open','in_progress','waiting_parts','waiting_contractor','closed')),
  priority       TEXT NOT NULL DEFAULT 'normal'
                 CHECK (priority IN ('low','normal','high','urgent')),
  contractor_id  INTEGER REFERENCES contractors(id) ON DELETE SET NULL,
  contract_id    INTEGER REFERENCES contracts(id) ON DELETE SET NULL,
  legacy_status  TEXT,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  due_date       TEXT,
  delivered_at   INTEGER,
  delivered_to   TEXT,
  delivered_by   TEXT,
  closed_at      INTEGER,
  archived       INTEGER NOT NULL DEFAULT 0,
  created_by     TEXT,
  updated_by     TEXT,
  UNIQUE (wo_number, site_id)
);
CREATE INDEX idx_wo_status_date ON work_orders(status, archived, created_at DESC);
CREATE INDEX idx_wo_site_status ON work_orders(site_id, status, archived);
CREATE INDEX idx_wo_open_date ON work_orders(created_at DESC) WHERE archived = 0 AND status <> 'closed';
CREATE INDEX idx_wo_contractor ON work_orders(contractor_id);
CREATE INDEX idx_wo_contract ON work_orders(contract_id);
CREATE INDEX idx_wo_created ON work_orders(created_at DESC);
CREATE INDEX idx_wo_due ON work_orders(due_date) WHERE archived = 0 AND status <> 'closed';
CREATE INDEX idx_wo_number ON work_orders(wo_number);

CREATE TABLE visits (
  id              INTEGER PRIMARY KEY,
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
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  created_by      TEXT,
  updated_by      TEXT
);
CREATE INDEX idx_visits_wo ON visits(work_order_id);
CREATE INDEX idx_visits_contractor ON visits(contractor_id, visit_date DESC);
CREATE INDEX idx_visits_date ON visits(visit_date DESC);
CREATE INDEX idx_visits_status ON visits(status, visit_date DESC);
CREATE INDEX idx_visits_site ON visits(site_id, visit_date DESC);

CREATE TABLE notes (
  id            INTEGER PRIMARY KEY,
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  text          TEXT NOT NULL,
  username      TEXT,
  name          TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX idx_notes_wo ON notes(work_order_id, created_at DESC);

CREATE TABLE wo_history (
  id            INTEGER PRIMARY KEY,
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  action        TEXT NOT NULL,
  details       TEXT,
  changes       TEXT,
  username      TEXT,
  name          TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX idx_woh_wo ON wo_history(work_order_id, created_at DESC);

CREATE TABLE attachments (
  id            INTEGER PRIMARY KEY,
  entity_type   TEXT NOT NULL CHECK (entity_type IN ('work_order','visit','contract','contractor')),
  entity_id     INTEGER NOT NULL,
  original_name TEXT NOT NULL,
  stored_name   TEXT NOT NULL UNIQUE,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  uploaded_by   TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX idx_att_entity ON attachments(entity_type, entity_id, created_at DESC);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  at          INTEGER NOT NULL,
  username    TEXT,
  name        TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  details     TEXT,
  ip          TEXT
);
CREATE INDEX idx_audit_at ON audit_log(at DESC);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- بحث نصي سريع (عربي) على أوامر العمل
CREATE VIRTUAL TABLE work_orders_fts USING fts5(
  wo_number, description, description_en, location, office, department,
  content='work_orders', content_rowid='id',
  tokenize="unicode61 remove_diacritics 2"
);

CREATE TRIGGER trg_wo_ai AFTER INSERT ON work_orders BEGIN
  INSERT INTO work_orders_fts(rowid, wo_number, description, description_en, location, office, department)
  VALUES (new.id, new.wo_number, new.description, new.description_en, new.location, new.office, new.department);
END;

CREATE TRIGGER trg_wo_ad AFTER DELETE ON work_orders BEGIN
  INSERT INTO work_orders_fts(work_orders_fts, rowid, wo_number, description, description_en, location, office, department)
  VALUES ('delete', old.id, old.wo_number, old.description, old.description_en, old.location, old.office, old.department);
END;

CREATE TRIGGER trg_wo_au AFTER UPDATE ON work_orders BEGIN
  INSERT INTO work_orders_fts(work_orders_fts, rowid, wo_number, description, description_en, location, office, department)
  VALUES ('delete', old.id, old.wo_number, old.description, old.description_en, old.location, old.office, old.department);
  INSERT INTO work_orders_fts(rowid, wo_number, description, description_en, location, office, department)
  VALUES (new.id, new.wo_number, new.description, new.description_en, new.location, new.office, new.department);
END;
