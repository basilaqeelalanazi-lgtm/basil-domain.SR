-- تعديل موعد زيارة واحدة دون تغيير الجدولة الدورية كاملة
CREATE TABLE IF NOT EXISTS visit_plan_overrides (
  id          SERIAL PRIMARY KEY,
  plan_id     INTEGER NOT NULL REFERENCES visit_plans(id) ON DELETE CASCADE,
  due_date    TEXT NOT NULL,
  visit_date  TEXT NOT NULL,
  visit_time  TEXT,
  note        TEXT,
  created_at  BIGINT NOT NULL,
  updated_at  BIGINT NOT NULL,
  created_by  TEXT,
  updated_by  TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vpo_plan_due ON visit_plan_overrides(plan_id, due_date);
