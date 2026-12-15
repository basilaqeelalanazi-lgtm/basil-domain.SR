-- فصل صلاحيات أوامر العمل للموظف: تعديل/إعادة فتح وتسليم مستقلين عن الإنشاء والإغلاق.
ALTER TABLE users ADD COLUMN can_edit_wo INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN can_deliver_wo INTEGER NOT NULL DEFAULT 1;
