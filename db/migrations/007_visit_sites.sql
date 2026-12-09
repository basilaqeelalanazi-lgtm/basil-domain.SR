-- 007_visit_sites.sql — زيارة واحدة قد تشمل أكثر من موقع (العيون والظهران)
ALTER TABLE visits ADD COLUMN site_ids TEXT;
UPDATE visits SET site_ids = ',' || site_id || ',' WHERE site_id IS NOT NULL;
