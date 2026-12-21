-- صلاحيات منفصلة لإنشاء وتعطيل حسابات المستخدمين لمديري النظام غير الميثاق.
ALTER TABLE users ADD COLUMN IF NOT EXISTS can_create_users INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS can_disable_users INTEGER NOT NULL DEFAULT 0;

UPDATE users SET can_create_users = 1, can_disable_users = 1
WHERE role = 'admin';
