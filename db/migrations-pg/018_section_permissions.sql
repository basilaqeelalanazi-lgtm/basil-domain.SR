-- فصل صلاحيات دخول الأقسام التسعة لكل مستخدم (صح = مسموح، غير محدد = مرفوض).
ALTER TABLE users ADD COLUMN IF NOT EXISTS allowed_sections TEXT;

UPDATE users
SET allowed_sections = BTRIM(
  (CASE WHEN (is_owner = 1 OR role = 'admin' OR (role = 'staff' AND show_dashboard = 1))
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,dashboard,%')
        THEN 'dashboard,' ELSE '' END) ||
  (CASE WHEN (is_owner = 1 OR role IN ('admin', 'staff', 'technician'))
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,work-orders,%')
        THEN 'work-orders,' ELSE '' END) ||
  (CASE WHEN (is_owner = 1 OR role = 'admin' OR (role = 'staff' AND show_contractors = 1))
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,contractors,%')
        THEN 'contractors,' ELSE '' END) ||
  (CASE WHEN (is_owner = 1 OR role = 'admin' OR (role = 'staff' AND show_contractors = 1))
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,contracts,%')
        THEN 'contracts,' ELSE '' END) ||
  (CASE WHEN (is_owner = 1 OR role = 'admin' OR (role = 'staff' AND show_contractors = 1))
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,visits,%')
        THEN 'visits,' ELSE '' END) ||
  (CASE WHEN (is_owner = 1 OR role = 'admin' OR (role = 'staff' AND show_admin = 1))
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,reports,%')
        THEN 'reports,' ELSE '' END) ||
  (CASE WHEN (is_owner = 1 OR role = 'admin' OR (role = 'staff' AND show_admin = 1))
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,activity,%')
        THEN 'activity,' ELSE '' END) ||
  (CASE WHEN role = 'admin'
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,users,%')
        THEN 'users,' ELSE '' END) ||
  (CASE WHEN role = 'admin'
         AND (is_owner = 1 OR (',' || REPLACE(COALESCE(hidden_sections, ''), ' ', '') || ',') NOT LIKE '%,import-legacy,%')
        THEN 'import-legacy,' ELSE '' END),
  ','
)
WHERE allowed_sections IS NULL;
