-- ترجمة تلقائية لحقل القسم للعرض الإنجليزي.
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS department_en TEXT;
