-- حد الصور/المرفقات لكل أمر عمل على مستوى المستخدم + صلاحية حذف صور أوامر العمل.
ALTER TABLE users ADD COLUMN max_wo_attachments INTEGER NOT NULL DEFAULT 4;
ALTER TABLE users ADD COLUMN can_delete_wo_attachments INTEGER NOT NULL DEFAULT 1;
