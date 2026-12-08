-- 002_legacy_archive.sql — أرشيف خام لبيانات النظام القديم غير المدعومة في الوحدات الجديدة
CREATE TABLE IF NOT EXISTS legacy_archive (
  id          INTEGER PRIMARY KEY,
  source      TEXT NOT NULL,
  row_no      INTEGER NOT NULL,
  data        TEXT NOT NULL,
  imported_at INTEGER NOT NULL,
  UNIQUE (source, row_no)
);
CREATE INDEX IF NOT EXISTS idx_legacy_archive_source ON legacy_archive(source, row_no);
