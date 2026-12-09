-- إضافة دور «مشاهد أوامر العمل» (wo_viewer) إلى أدوار المستخدمين.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin','editor','eye_follow_up','dhahran_follow_up','viewer','wo_viewer'));
