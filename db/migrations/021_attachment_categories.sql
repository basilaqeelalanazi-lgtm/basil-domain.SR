-- 021_attachment_categories.sql — تصنيف مرفقات أمر العمل (ورقة أمر العمل الموقعة، قبل، بعد)

ALTER TABLE attachments ADD COLUMN category TEXT;

CREATE INDEX IF NOT EXISTS idx_att_entity_cat ON attachments(entity_type, entity_id, category);
