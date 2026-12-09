-- زيارات دورية متكررة (كل شهر / شهرين / 3 أشهر …)
CREATE TABLE IF NOT EXISTS visit_plans (
  id              SERIAL PRIMARY KEY,
  contractor_id   INTEGER NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  interval_months INTEGER NOT NULL CHECK (interval_months BETWEEN 1 AND 24),
  start_date      TEXT NOT NULL,
  visit_time      TEXT,
  title           TEXT,
  notes           TEXT,
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      BIGINT NOT NULL,
  updated_at      BIGINT NOT NULL,
  created_by      TEXT,
  updated_by      TEXT
);
CREATE INDEX IF NOT EXISTS idx_visit_plans_contractor ON visit_plans(contractor_id);
CREATE INDEX IF NOT EXISTS idx_visit_plans_active ON visit_plans(active);
