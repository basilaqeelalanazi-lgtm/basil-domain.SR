-- تعديل موعد زيارة واحدة دون تغيير الجدولة الدورية كاملة
CREATE TABLE visit_plan_overrides (
  id          INTEGER PRIMARY KEY,
  plan_id     INTEGER NOT NULL REFERENCES visit_plans(id) ON DELETE CASCADE,
  due_date    TEXT NOT NULL,
  visit_date  TEXT NOT NULL,
  visit_time  TEXT,
  note        TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  created_by  TEXT,
  updated_by  TEXT
);
CREATE UNIQUE INDEX idx_vpo_plan_due ON visit_plan_overrides(plan_id, due_date);
