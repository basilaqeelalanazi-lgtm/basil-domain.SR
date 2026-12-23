-- 020_warehouse.sql — وحدة المستودع (المواد والحركات الشهرية والربط بأوامر العمل) + دور رئيس المستودع

PRAGMA foreign_keys = OFF;

-- تحديث قيد الأدوار لإضافة دور رئيس المستودع (store_manager)
CREATE TABLE users_wh_new (
  id             INTEGER PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash  TEXT NOT NULL,
  name           TEXT NOT NULL,
  position       TEXT,
  role           TEXT NOT NULL CHECK (role IN ('admin','technician','staff','store_manager')),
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
  can_edit_wo    INTEGER NOT NULL DEFAULT 1,
  can_close_wo   INTEGER NOT NULL DEFAULT 1,
  can_deliver_wo INTEGER NOT NULL DEFAULT 1,
  show_dashboard INTEGER NOT NULL DEFAULT 0,
  show_contractors INTEGER NOT NULL DEFAULT 0,
  show_admin     INTEGER NOT NULL DEFAULT 0,
  is_owner       INTEGER NOT NULL DEFAULT 0,
  max_wo_attachments INTEGER NOT NULL DEFAULT 4,
  can_delete_wo_attachments INTEGER NOT NULL DEFAULT 1,
  hidden_sections TEXT,
  allowed_sections TEXT,
  can_create_users INTEGER NOT NULL DEFAULT 0,
  can_disable_users INTEGER NOT NULL DEFAULT 0
);

INSERT INTO users_wh_new (
  id, username, password_hash, name, position, role, active, allowed_sites, phone, email,
  must_change_password, created_at, updated_at, last_login_at, avatar_mime, avatar_data, avatar_updated_at,
  can_create_wo, can_edit_wo, can_close_wo, can_deliver_wo, show_dashboard, show_contractors, show_admin,
  is_owner, max_wo_attachments, can_delete_wo_attachments, hidden_sections, allowed_sections,
  can_create_users, can_disable_users
)
SELECT
  id, username, password_hash, name, position, role, active, allowed_sites, phone, email,
  must_change_password, created_at, updated_at, last_login_at, avatar_mime, avatar_data, avatar_updated_at,
  can_create_wo, can_edit_wo, can_close_wo, can_deliver_wo, show_dashboard, show_contractors, show_admin,
  is_owner, max_wo_attachments, can_delete_wo_attachments, hidden_sections, allowed_sections,
  can_create_users, can_disable_users
FROM users;

DROP TABLE users;
ALTER TABLE users_wh_new RENAME TO users;

CREATE INDEX idx_users_active ON users(active);
CREATE INDEX idx_users_role ON users(role);

PRAGMA foreign_keys = ON;

-- منح قسم المستودع تلقائياً للمديرين الحاليين
UPDATE users
SET allowed_sections = CASE
  WHEN allowed_sections IS NULL OR TRIM(allowed_sections) = '' THEN 'warehouse'
  ELSE allowed_sections || ',warehouse'
END
WHERE role = 'admin'
  AND (',' || REPLACE(COALESCE(allowed_sections, ''), ' ', '') || ',') NOT LIKE '%,warehouse,%';

-- جدول أصناف ومواد المستودع
CREATE TABLE IF NOT EXISTS warehouse_items (
  id           INTEGER PRIMARY KEY,
  sn           INTEGER,
  locator      TEXT,
  item_code    TEXT,
  description  TEXT NOT NULL,
  unit         TEXT NOT NULL DEFAULT 'PC',
  open_balance REAL NOT NULL DEFAULT 0,
  min_stock    REAL NOT NULL DEFAULT 0,
  on_hand      REAL NOT NULL DEFAULT 0,
  notes        TEXT,
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wh_items_code ON warehouse_items(item_code);
CREATE INDEX IF NOT EXISTS idx_wh_items_locator ON warehouse_items(locator);
CREATE INDEX IF NOT EXISTS idx_wh_items_active ON warehouse_items(active);
CREATE INDEX IF NOT EXISTS idx_wh_items_on_hand ON warehouse_items(on_hand);

-- جدول حركات المستودع (وارد / منصرف / مرتجع / تسوية جرد)
CREATE TABLE IF NOT EXISTS warehouse_transactions (
  id            INTEGER PRIMARY KEY,
  item_id       INTEGER NOT NULL REFERENCES warehouse_items(id) ON DELETE CASCADE,
  tx_type       TEXT NOT NULL CHECK (tx_type IN ('receipt','issue','return','adjustment')),
  qty           REAL NOT NULL,
  tx_date       TEXT NOT NULL,
  month_key     TEXT NOT NULL,
  work_order_id INTEGER REFERENCES work_orders(id) ON DELETE SET NULL,
  reference     TEXT,
  notes         TEXT,
  created_by    TEXT,
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wh_tx_item ON warehouse_transactions(item_id);
CREATE INDEX IF NOT EXISTS idx_wh_tx_month ON warehouse_transactions(month_key);
CREATE INDEX IF NOT EXISTS idx_wh_tx_date ON warehouse_transactions(tx_date);
CREATE INDEX IF NOT EXISTS idx_wh_tx_type ON warehouse_transactions(tx_type);
CREATE INDEX IF NOT EXISTS idx_wh_tx_wo ON warehouse_transactions(work_order_id);
