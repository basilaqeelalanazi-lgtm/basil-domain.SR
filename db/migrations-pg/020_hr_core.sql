ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin','technician','staff','hr_manager','hr_staff','hr_viewer'));

UPDATE users
SET allowed_sections = CASE
  WHEN COALESCE(allowed_sections, '') = '' THEN 'hr'
  WHEN (',' || allowed_sections || ',') NOT LIKE '%,hr,%' THEN allowed_sections || ',hr'
  ELSE allowed_sections
END
WHERE role = 'admin' OR is_owner = 1;

CREATE TABLE IF NOT EXISTS hr_projects (
  project_number TEXT PRIMARY KEY,
  project_name TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_hr_project_permissions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_number TEXT NOT NULL,
  can_view INTEGER NOT NULL DEFAULT 1,
  can_edit INTEGER NOT NULL DEFAULT 0,
  can_upload INTEGER NOT NULL DEFAULT 0,
  can_approve INTEGER NOT NULL DEFAULT 0,
  can_restore INTEGER NOT NULL DEFAULT 0,
  can_manage_settings INTEGER NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, project_number)
);

CREATE TABLE IF NOT EXISTS user_hr_tabs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tab_key TEXT NOT NULL,
  PRIMARY KEY (user_id, tab_key)
);

CREATE TABLE IF NOT EXISTS hr_employees (
  id BIGSERIAL PRIMARY KEY,
  person_number TEXT NOT NULL UNIQUE,
  employee_name TEXT,
  position_name TEXT,
  job_title TEXT,
  invoice_job TEXT,
  employee_status TEXT,
  remarks TEXT,
  sponsor TEXT,
  sponsor_number TEXT,
  business_unit_name TEXT,
  department_name TEXT,
  manager_name TEXT,
  manager_number TEXT,
  project_name TEXT,
  project_number TEXT,
  address_line_1 TEXT,
  date_of_birth TEXT,
  age TEXT,
  hire_date TEXT,
  termination_date TEXT,
  last_vacation TEXT,
  nationality TEXT,
  iqama_number TEXT,
  iqama_expiry_date TEXT,
  visa_occupation TEXT,
  iqama_occupation TEXT,
  arabic_name TEXT,
  border_number TEXT,
  gosi_number TEXT,
  passport_number TEXT,
  passport_exp_date TEXT,
  gender TEXT,
  contract_type TEXT,
  contract_status TEXT,
  contract_duration TEXT,
  duration_unit TEXT,
  manager_status TEXT,
  old_number TEXT,
  phone_number TEXT,
  email_address TEXT,
  contract_start_date TEXT,
  contract_end_date TEXT,
  missing_review INTEGER NOT NULL DEFAULT 0,
  source_version_id BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hr_emp_project ON hr_employees(project_number);
CREATE INDEX IF NOT EXISTS idx_hr_emp_status ON hr_employees(employee_status);
CREATE INDEX IF NOT EXISTS idx_hr_emp_iqama ON hr_employees(iqama_expiry_date);
CREATE INDEX IF NOT EXISTS idx_hr_emp_passport ON hr_employees(passport_exp_date);

CREATE TABLE IF NOT EXISTS hr_master_versions (
  id BIGSERIAL PRIMARY KEY,
  file_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  uploaded_by INTEGER,
  uploaded_name TEXT,
  approved_by INTEGER,
  approved_name TEXT,
  uploaded_at BIGINT NOT NULL,
  approved_at BIGINT,
  employee_count INTEGER NOT NULL DEFAULT 0,
  new_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  unchanged_count INTEGER NOT NULL DEFAULT 0,
  missing_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  invalid_count INTEGER NOT NULL DEFAULT 0,
  change_report TEXT,
  file_data TEXT,
  archived_at BIGINT
);

CREATE TABLE IF NOT EXISTS hr_master_rows (
  version_id BIGINT NOT NULL REFERENCES hr_master_versions(id) ON DELETE CASCADE,
  person_number TEXT NOT NULL,
  row_data TEXT NOT NULL,
  PRIMARY KEY (version_id, person_number)
);

CREATE TABLE IF NOT EXISTS hr_warnings (
  id BIGSERIAL PRIMARY KEY,
  person_number TEXT NOT NULL,
  project_number TEXT,
  warning_type TEXT NOT NULL,
  reason TEXT NOT NULL,
  warning_date TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  oracle_status TEXT NOT NULL DEFAULT 'pending',
  oracle_confirmed_by TEXT,
  oracle_confirmed_at BIGINT,
  template_status TEXT NOT NULL DEFAULT 'draft',
  created_by INTEGER,
  created_name TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS hr_leaves (
  id BIGSERIAL PRIMARY KEY,
  person_number TEXT NOT NULL,
  project_number TEXT,
  leave_type TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  duration_days INTEGER NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  oracle_status TEXT NOT NULL DEFAULT 'pending',
  oracle_confirmed_by TEXT,
  oracle_confirmed_by_name TEXT,
  oracle_confirmed_at BIGINT,
  template_status TEXT NOT NULL DEFAULT 'draft',
  created_by INTEGER,
  created_name TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS hr_contract_records (
  id BIGSERIAL PRIMARY KEY,
  person_number TEXT NOT NULL,
  project_number TEXT,
  contract_start_date TEXT,
  contract_end_date TEXT,
  contract_type TEXT,
  contract_status TEXT,
  contract_duration TEXT,
  duration_unit TEXT,
  notes TEXT,
  updated_by INTEGER,
  updated_name TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS hr_oracle_transactions (
  id BIGSERIAL PRIMARY KEY,
  person_number TEXT,
  project_number TEXT,
  transaction_type TEXT NOT NULL,
  reference_id BIGINT,
  status TEXT NOT NULL DEFAULT 'pending',
  internal_approval_status TEXT NOT NULL DEFAULT 'draft',
  confirmed_by INTEGER,
  confirmed_name TEXT,
  confirmed_at BIGINT,
  details TEXT,
  created_by INTEGER,
  created_name TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS hr_documents (
  id BIGSERIAL PRIMARY KEY,
  person_number TEXT,
  project_number TEXT,
  document_type TEXT NOT NULL,
  title TEXT NOT NULL,
  original_name TEXT,
  stored_name TEXT,
  mime TEXT,
  size INTEGER,
  archived INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_name TEXT,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS hr_audit (
  id BIGSERIAL PRIMARY KEY,
  at BIGINT NOT NULL,
  username TEXT,
  name TEXT,
  user_id INTEGER,
  action TEXT NOT NULL,
  section TEXT NOT NULL,
  project_number TEXT,
  person_number TEXT,
  entity_type TEXT,
  entity_id TEXT,
  old_value TEXT,
  new_value TEXT,
  status TEXT NOT NULL DEFAULT 'success',
  ip TEXT
);
