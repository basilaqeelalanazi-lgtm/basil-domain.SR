-- توسيع حالات الزيارة: مجدولة / قيد التنفيذ / منجزة / مؤجلة / ملغاة
-- SQLite: إعادة بناء الجدول لأن CHECK لا يمكن تعديله بـ ALTER.
CREATE TABLE visits_new (
  id              INTEGER PRIMARY KEY,
  contractor_id   INTEGER NOT NULL REFERENCES contractors(id) ON DELETE RESTRICT,
  work_order_id   INTEGER REFERENCES work_orders(id) ON DELETE SET NULL,
  contract_id     INTEGER,
  site_id         TEXT REFERENCES sites(id),
  site_ids        TEXT,
  visit_date      TEXT NOT NULL,
  visit_time      TEXT,
  representatives TEXT,
  location        TEXT,
  work_done       TEXT,
  notes           TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed','postponed','cancelled')),
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  created_by      TEXT,
  updated_by      TEXT
);

INSERT INTO visits_new (id, contractor_id, work_order_id, contract_id, site_id, site_ids, visit_date, visit_time,
  representatives, location, work_done, notes, status, created_at, updated_at, created_by, updated_by)
SELECT id, contractor_id, work_order_id, contract_id, site_id, site_ids, visit_date, visit_time,
  representatives, location, work_done, notes, status, created_at, updated_at, created_by, updated_by
FROM visits;

DROP TABLE visits;
ALTER TABLE visits_new RENAME TO visits;

CREATE INDEX idx_visits_wo ON visits(work_order_id);
CREATE INDEX idx_visits_contractor ON visits(contractor_id, visit_date DESC);
CREATE INDEX idx_visits_date ON visits(visit_date DESC);
CREATE INDEX idx_visits_status ON visits(status, visit_date DESC);
CREATE INDEX idx_visits_site ON visits(site_id, visit_date DESC);
CREATE INDEX idx_visits_contract ON visits(contract_id);
