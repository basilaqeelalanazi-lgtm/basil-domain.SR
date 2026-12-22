ALTER TABLE hr_master_versions ADD COLUMN storage_status TEXT NOT NULL DEFAULT 'not_stored';
ALTER TABLE hr_master_versions ADD COLUMN storage_file_id TEXT;
ALTER TABLE hr_master_versions ADD COLUMN storage_path TEXT;
ALTER TABLE hr_master_versions ADD COLUMN file_sha256 TEXT;
