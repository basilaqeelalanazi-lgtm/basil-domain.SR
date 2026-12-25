-- 022_generated_reports.sql — سجل تقارير Word المُولّدة والمحفوظة في Google Drive

CREATE TABLE IF NOT EXISTS generated_reports (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  title          TEXT NOT NULL,
  year           INTEGER NOT NULL,
  month          TEXT NOT NULL,
  site_id        TEXT,
  site_name      TEXT,
  department     TEXT,
  day_start      INTEGER NOT NULL DEFAULT 1,
  day_end        INTEGER NOT NULL DEFAULT 31,
  orders_count   INTEGER NOT NULL DEFAULT 0,
  images_count   INTEGER NOT NULL DEFAULT 0,
  file_name      TEXT NOT NULL,
  file_size      INTEGER NOT NULL DEFAULT 0,
  drive_file_id  TEXT,
  drive_web_link TEXT,
  created_by     TEXT NOT NULL,
  created_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_gen_rep_year_month ON generated_reports(year DESC, month DESC, created_at DESC);
