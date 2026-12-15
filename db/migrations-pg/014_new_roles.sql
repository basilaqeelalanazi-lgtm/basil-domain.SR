-- الأدوار الجديدة: مدير النظام (admin)، فني (technician)، موظف (staff)
-- مع صلاحيات وإظهار أقسام قابلة للتحكم لكل موظف.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;

UPDATE users SET role = CASE
  WHEN role = 'admin' THEN 'admin'
  WHEN role IN ('viewer','wo_viewer') THEN 'technician'
  ELSE 'staff'
END;

ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin','technician','staff'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS can_create_wo INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS can_close_wo INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS show_dashboard INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS show_contractors INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS show_admin INTEGER NOT NULL DEFAULT 0;

UPDATE users SET
  can_create_wo = CASE WHEN role = 'admin' THEN 1 WHEN role = 'technician' THEN 0 ELSE 1 END,
  can_close_wo = CASE WHEN role = 'admin' THEN 1 WHEN role = 'technician' THEN 0 ELSE 1 END,
  show_dashboard = CASE WHEN role IN ('admin','staff') THEN 1 ELSE 0 END,
  show_contractors = CASE WHEN role IN ('admin','staff') THEN 1 ELSE 0 END,
  show_admin = CASE WHEN role IN ('admin','staff') THEN 1 ELSE 0 END;
