-- حساب مدير النظام (ميثاق) المحمي + إمكانية حجب أقسام عن المستخدمين.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_owner INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS hidden_sections TEXT NOT NULL DEFAULT '';
UPDATE users SET is_owner = 1 WHERE LOWER(username) = 'basil';
