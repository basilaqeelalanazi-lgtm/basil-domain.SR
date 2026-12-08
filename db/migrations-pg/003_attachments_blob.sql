-- 003_attachments_blob.sql — تخزين المرفقات داخل قاعدة البيانات (يعمل على Render بلا قرص دائم)
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS data BYTEA;

-- ملفات Google Drive المتزامنة (مقاولو الباطن والزيارات)
CREATE TABLE IF NOT EXISTS drive_files (
  id            TEXT PRIMARY KEY,
  drive_parent  TEXT,
  folder_name   TEXT,
  name          TEXT NOT NULL,
  mime          TEXT,
  size          BIGINT,
  modified_at   BIGINT,
  web_link      TEXT,
  contractor_id INTEGER REFERENCES contractors(id) ON DELETE SET NULL,
  work_order_id INTEGER REFERENCES work_orders(id) ON DELETE SET NULL,
  synced_at     BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drive_contractor ON drive_files(contractor_id);
CREATE INDEX IF NOT EXISTS idx_drive_folder ON drive_files(folder_name);
