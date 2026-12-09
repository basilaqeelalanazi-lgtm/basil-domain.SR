-- زيارة واحدة قد تشمل أكثر من موقع (العيون والظهران)
ALTER TABLE visits ADD COLUMN IF NOT EXISTS site_ids TEXT;
UPDATE visits SET site_ids = ',' || site_id || ',' WHERE site_id IS NOT NULL AND site_ids IS NULL;
