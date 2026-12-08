-- إزالة حالة «مفتوحة» نهائياً: تحويل أي أوامر قديمة إلى «تحت الإجراء»
UPDATE work_orders SET status = 'in_progress' WHERE status = 'open';

ALTER TABLE work_orders ALTER COLUMN status SET DEFAULT 'in_progress';

ALTER TABLE work_orders DROP CONSTRAINT IF EXISTS work_orders_status_check;
ALTER TABLE work_orders ADD CONSTRAINT work_orders_status_check
  CHECK (status IN ('in_progress','waiting_parts','waiting_contractor','closed'));
