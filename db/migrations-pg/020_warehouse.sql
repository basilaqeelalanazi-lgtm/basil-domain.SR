-- 020_warehouse.sql — وحدة المستودع (المواد والحركات الشهرية والربط بأوامر العمل) + دور رئيس المستودع

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin','technician','staff','store_manager'));

UPDATE users
SET allowed_sections = CASE
  WHEN allowed_sections IS NULL OR TRIM(allowed_sections) = '' THEN 'warehouse'
  ELSE allowed_sections || ',warehouse'
END
WHERE role = 'admin'
  AND (',' || REPLACE(COALESCE(allowed_sections, ''), ' ', '') || ',') NOT LIKE '%,warehouse,%';

CREATE TABLE IF NOT EXISTS warehouse_items (
  id           BIGSERIAL PRIMARY KEY,
  sn           INTEGER,
  locator      TEXT,
  item_code    TEXT,
  description  TEXT NOT NULL,
  unit         TEXT NOT NULL DEFAULT 'PC',
  open_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
  min_stock    DOUBLE PRECISION NOT NULL DEFAULT 0,
  on_hand      DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes        TEXT,
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   BIGINT NOT NULL,
  updated_at   BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wh_items_code ON warehouse_items(item_code);
CREATE INDEX IF NOT EXISTS idx_wh_items_locator ON warehouse_items(locator);
CREATE INDEX IF NOT EXISTS idx_wh_items_active ON warehouse_items(active);
CREATE INDEX IF NOT EXISTS idx_wh_items_on_hand ON warehouse_items(on_hand);

CREATE TABLE IF NOT EXISTS warehouse_transactions (
  id            BIGSERIAL PRIMARY KEY,
  item_id       BIGINT NOT NULL REFERENCES warehouse_items(id) ON DELETE CASCADE,
  tx_type       TEXT NOT NULL CHECK (tx_type IN ('receipt','issue','return','adjustment')),
  qty           DOUBLE PRECISION NOT NULL,
  tx_date       TEXT NOT NULL,
  month_key     TEXT NOT NULL,
  work_order_id BIGINT REFERENCES work_orders(id) ON DELETE SET NULL,
  reference     TEXT,
  notes         TEXT,
  created_by    TEXT,
  created_at    BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wh_tx_item ON warehouse_transactions(item_id);
CREATE INDEX IF NOT EXISTS idx_wh_tx_month ON warehouse_transactions(month_key);
CREATE INDEX IF NOT EXISTS idx_wh_tx_date ON warehouse_transactions(tx_date);
CREATE INDEX IF NOT EXISTS idx_wh_tx_type ON warehouse_transactions(tx_type);
CREATE INDEX IF NOT EXISTS idx_wh_tx_wo ON warehouse_transactions(work_order_id);
