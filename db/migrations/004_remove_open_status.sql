-- إزالة حالة «مفتوحة» نهائياً: تحويل أي أوامر قديمة إلى «تحت الإجراء»
UPDATE work_orders SET status = 'in_progress' WHERE status = 'open';
