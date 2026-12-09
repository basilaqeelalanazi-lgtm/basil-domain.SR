-- إضافة دور «مشاهد أوامر العمل» (wo_viewer) إلى أدوار المستخدمين.
PRAGMA foreign_keys = OFF;

CREATE TABLE users_new (
  id             INTEGER PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash  TEXT NOT NULL,
  name           TEXT NOT NULL,
  position       TEXT,
  role           TEXT NOT NULL CHECK (role IN ('admin','editor','eye_follow_up','dhahran_follow_up','viewer','wo_viewer')),
  active         INTEGER NOT NULL DEFAULT 1,
  allowed_sites  TEXT NOT NULL DEFAULT 'Eye,Dhahran',
  phone          TEXT,
  email          TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  last_login_at  INTEGER
);

INSERT INTO users_new (id, username, password_hash, name, position, role, active, allowed_sites, phone, email,
  must_change_password, created_at, updated_at, last_login_at)
SELECT id, username, password_hash, name, position, role, active, allowed_sites, phone, email,
  must_change_password, created_at, updated_at, last_login_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

CREATE INDEX idx_users_active ON users(active);
CREATE INDEX idx_users_role ON users(role);

PRAGMA foreign_keys = ON;
