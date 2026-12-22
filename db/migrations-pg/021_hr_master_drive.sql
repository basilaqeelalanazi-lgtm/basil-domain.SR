ALTER TABLE hr_master_versions ADD COLUMN IF NOT EXISTS storage_status TEXT NOT NULL DEFAULT 'not_stored';
ALTER TABLE hr_master_versions ADD COLUMN IF NOT EXISTS storage_file_id TEXT;
ALTER TABLE hr_master_versions ADD COLUMN IF NOT EXISTS storage_path TEXT;
ALTER TABLE hr_master_versions ADD COLUMN IF NOT EXISTS file_sha256 TEXT;
