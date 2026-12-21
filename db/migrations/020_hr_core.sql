PRAGMA foreign_keys = OFF;

CREATE TABLE users_hr020 (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  position TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin','technician','staff','hr_manager','hr_staff','hr_viewer')),
  active INTEGER NOT NULL DEFAULT 1,
  allowed_sites TEXT NOT NULL DEFAULT 'Eye,Dhahran',
  phone TEXT,
  email TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER,
  avatar_mime TEXT,
  avatar_data BLOB,
  avatar_updated_at INTEGER,
  can_create_wo INTEGER NOT NULL DEFAULT 1,
  can_close_wo INTEGER NOT NULL DEFAULT 1,
  show_dashboard INTEGER NOT NULL DEFAULT 0,
  show_contractors INTEGER NOT NULL DEFAULT 0,
  show_admin INTEGER NOT NULL DEFAULT 0,
  can_edit_wo INTEGER NOT NULL DEFAULT 1,
  can_deliver_wo INTEGER NOT NULL DEFAULT 1,
  is_owner INTEGER NOT NULL DEFAULT 0,
  hidden_sections TEXT NOT NULL DEFAULT '',
  max_wo_attachments INTEGER NOT NULL DEFAULT 4,
  can_delete_wo_attachments INTEGER NOT NULL DEFAULT 1,
  allowed_sections TEXT,
  can_create_users INTEGER NOT NULL DEFAULT 0,
  can_disable_users INTEGER NOT NULL DEFAULT 0
);

INSERT INTO users_hr020 (
  id, username, password_hash, name, position, role, active, allowed_sites, phone, email,
  must_change_password, created_at, updated_at, last_login_at, avatar_mime, avatar_data, avatar_updated_at,
  can_create_wo, can_close_wo, show_dashboard, show_contractors, show_admin,
  can_edit_wo, can_deliver_wo, is_owner, hidden_sections, max_wo_attachments,
  can_delete_wo_attachments, allowed_sections, can_create_users, can_disable_users
)
SELECT id, username, password_hash, name, position, role, active, allowed_sites, phone, email,
  must_change_password, created_at, updated_at, last_login_at, avatar_mime, avatar_data, avatar_updated_at,
  can_create_wo, can_close_wo, show_dashboard, show_contractors, show_admin,
  can_edit_wo, can_deliver_wo, is_owner, hidden_sections, max_wo_attachments,
  can_delete_wo_attachments, allowed_sections, can_create_users, can_disable_users
FROM users;

DROP TABLE users;
ALTER TABLE users_hr020 RENAME TO users;
CREATE INDEX idx_users_active ON users(active);
CREATE INDEX idx_users_role ON users(role);
PRAGMA foreign_keys = ON;

UPDATE users
SET allowed_sections = CASE
  WHEN COALESCE(allowed_sections, '') = '' THEN 'hr'
  WHEN ',' || allowed_sections || ',' NOT LIKE '%,hr,%' THEN allowed_sections || ',hr'
  ELSE allowed_sections
END
WHERE role = 'admin' OR is_owner = 1;

CREATE TABLE hr_projects (
  project_number TEXT PRIMARY KEY,
  project_name TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE user_hr_project_permissions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_number TEXT NOT NULL,
  can_view INTEGER NOT NULL DEFAULT 1,
  can_edit INTEGER NOT NULL DEFAULT 0,
  can_upload INTEGER NOT NULL DEFAULT 0,
  can_approve INTEGER NOT NULL DEFAULT 0,
  can_restore INTEGER NOT NULL DEFAULT 0,
  can_manage_settings INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, project_number)
);

CREATE TABLE user_hr_tabs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tab_key TEXT NOT NULL,
  PRIMARY KEY (user_id, tab_key)
);

CREATE TABLE hr_employees (
  id INTEGER PRIMARY KEY,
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
  source_version_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_hr_emp_project ON hr_employees(project_number);
CREATE INDEX idx_hr_emp_status ON hr_employees(employee_status);
CREATE INDEX idx_hr_emp_iqama ON hr_employees(iqama_expiry_date);
CREATE INDEX idx_hr_emp_passport ON hr_employees(passport_exp_date);

CREATE TABLE hr_master_versions (
  id INTEGER PRIMARY KEY,
  file_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','archived')),
  uploaded_by INTEGER,
  uploaded_name TEXT,
  approved_by INTEGER,
  approved_name TEXT,
  uploaded_at INTEGER NOT NULL,
  approved_at INTEGER,
  employee_count INTEGER NOT NULL DEFAULT 0,
  new_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  unchanged_count INTEGER NOT NULL DEFAULT 0,
  missing_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  invalid_count INTEGER NOT NULL DEFAULT 0,
  change_report TEXT,
  file_data TEXT,
  archived_at INTEGER
);

CREATE TABLE hr_master_rows (
  version_id INTEGER NOT NULL REFERENCES hr_master_versions(id) ON DELETE CASCADE,
  person_number TEXT NOT NULL,
  row_data TEXT NOT NULL,
  PRIMARY KEY (version_id, person_number)
);

CREATE TABLE hr_warnings (
  id INTEGER PRIMARY KEY,
  person_number TEXT NOT NULL,
  project_number TEXT,
  warning_type TEXT NOT NULL,
  reason TEXT NOT NULL,
  warning_date TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  oracle_status TEXT NOT NULL DEFAULT 'pending',
  oracle_confirmed_by TEXT,
  oracle_confirmed_at INTEGER,
  template_status TEXT NOT NULL DEFAULT 'draft',
  created_by INTEGER,
  created_name TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_hr_warnings_person ON hr_warnings(person_number);
CREATE INDEX idx_hr_warnings_project ON hr_warnings(project_number);

CREATE TABLE hr_leaves (
  id INTEGER PRIMARY KEY,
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
  oracle_confirmed_at INTEGER,
  template_status TEXT NOT NULL DEFAULT 'draft',
  created_by INTEGER,
  created_name TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_hr_leaves_person ON hr_leaves(person_number);
CREATE INDEX idx_hr_leaves_project ON hr_leaves(project_number);

CREATE TABLE hr_contract_records (
  id INTEGER PRIMARY KEY,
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
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_hr_contract_person ON hr_contract_records(person_number);
CREATE INDEX idx_hr_contract_end ON hr_contract_records(contract_end_date);

CREATE TABLE hr_oracle_transactions (
  id INTEGER PRIMARY KEY,
  person_number TEXT,
  project_number TEXT,
  transaction_type TEXT NOT NULL,
  reference_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed')),
  internal_approval_status TEXT NOT NULL DEFAULT 'draft',
  confirmed_by INTEGER,
  confirmed_name TEXT,
  confirmed_at INTEGER,
  details TEXT,
  created_by INTEGER,
  created_name TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_hr_oracle_project ON hr_oracle_transactions(project_number);
CREATE INDEX idx_hr_oracle_status ON hr_oracle_transactions(status);

CREATE TABLE hr_documents (
  id INTEGER PRIMARY KEY,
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
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_hr_documents_person ON hr_documents(person_number);
CREATE INDEX idx_hr_documents_project ON hr_documents(project_number);

CREATE TABLE hr_audit (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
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
CREATE INDEX idx_hr_audit_at ON hr_audit(at DESC);
CREATE INDEX idx_hr_audit_person ON hr_audit(person_number);
CREATE INDEX idx_hr_audit_project ON hr_audit(project_number);
