-- توسيع حالات الزيارة: مجدولة / قيد التنفيذ / منجزة / مؤجلة / ملغاة
ALTER TABLE visits DROP CONSTRAINT IF EXISTS visits_status_check;
ALTER TABLE visits ADD CONSTRAINT visits_status_check
  CHECK (status IN ('pending','in_progress','completed','postponed','cancelled'));
