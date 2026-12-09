-- ترجمة تلقائية لحقلي الموقع/التحويلة والمكتب/الوحدة للعرض الإنجليزي.
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS location_en TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS office_en TEXT;
