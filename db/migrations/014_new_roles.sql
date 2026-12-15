-- الأدوار الجديدة: مدير النظام (admin)، فني (technician)، موظف (staff)
-- مع صلاحيات وإظهار أقسام قابلة للتحكم لكل موظف.
PRAGMA foreign_keys = OFF;

CREATE TABLE users_new (
  id             INTEGER PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash  TEXT NOT NULL,
  name           TEXT NOT NULL,
  position       TEXT,
  role           TEXT NOT NULL CHECK (role IN ('admin','technician','staff')),
  active         INTEGER NOT NULL DEFAULT 1,
  allowed_sites  TEXT NOT NULL DEFAULT 'Eye,Dhahran',
  phone          TEXT,
  email          TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  last_login_at  INTEGER,
  avatar_mime    TEXT,
  avatar_data    BLOB,
  avatar_updated_at INTEGER,
  can_create_wo  INTEGER NOT NULL DEFAULT 1,
  can_close_wo   INTEGER NOT NULL DEFAULT 1,
  show_dashboard INTEGER NOT NULL DEFAULT 0,
  show_contractors INTEGER NOT NULL DEFAULT 0,
  show_admin     INTEGER NOT NULL DEFAULT 0
);

INSERT INTO users_new (id, username, password_hash, name, position, role, active, allowed_sites, phone, email,
  must_change_password, created_at, updated_at, last_login_at, avatar_mime, avatar_data, avatar_updated_at,
  can_create_wo, can_close_wo, show_dashboard, show_contractors, show_admin)
SELECT id, username, password_hash, name, position,
  CASE WHEN role = 'admin' THEN 'admin'
       WHEN role IN ('viewer','wo_viewer') THEN 'technician'
       ELSE 'staff' END,
  active, allowed_sites, phone, email,
  must_change_password, created_at, updated_at, last_login_at, avatar_mime, avatar_data, avatar_updated_at,
  CASE WHEN role = 'admin' THEN 1 WHEN role IN ('viewer','wo_viewer') THEN 0 ELSE 1 END,
  CASE WHEN role = 'admin' THEN 1 WHEN role IN ('viewer','wo_viewer') THEN 0 ELSE 1 END,
  CASE WHEN role = 'admin' THEN 1 WHEN role IN ('viewer','wo_viewer') THEN 0 ELSE 1 END,
  CASE WHEN role = 'admin' THEN 1 WHEN role IN ('viewer','wo_viewer') THEN 0 ELSE 1 END,
  CASE WHEN role = 'admin' THEN 1 WHEN role IN ('viewer','wo_viewer') THEN 0 ELSE 1 END
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

CREATE INDEX idx_users_active ON users(active);
CREATE INDEX idx_users_role ON users(role);

PRAGMA foreign_keys = ON;
