'use strict';

const DEPARTMENTS = [
  'كهربائي - Electrical',
  'مكانيكا - Mechanical',
  'تكييف - AC',
  'الكترونيات - Electronics',
  'سباك - Plumping',
  'نجار - Carpenty',
  'دهان - Painting',
  'بناء - Masonry',
  'لحام - Welding',
  'اجهزة منزلية - Home Appliances',
  'اخرى - Others',
];

const STATUSES = [
  { key: 'in_progress', ar: 'تحت الإجراء', en: 'In Progress', tone: 'amber', order: 2 },
  { key: 'waiting_parts', ar: 'بانتظار قطع الغيار', en: 'Waiting for Parts', tone: 'violet', order: 3 },
  { key: 'waiting_contractor', ar: 'بانتظار مقاول الباطن', en: 'Waiting for Contractor', tone: 'orange', order: 4 },
  { key: 'closed', ar: 'مغلقة', en: 'Closed', tone: 'emerald', order: 5 },
];
const STATUS_KEYS = STATUSES.map((s) => s.key);

const PRIORITIES = [
  { key: 'low', ar: 'منخفضة', tone: 'slate' },
  { key: 'normal', ar: 'عادية', tone: 'blue' },
  { key: 'high', ar: 'عالية', tone: 'orange' },
  { key: 'urgent', ar: 'عاجلة', tone: 'rose' },
];
const PRIORITY_KEYS = PRIORITIES.map((p) => p.key);

const VISIT_STATUSES = [
  { key: 'pending', ar: 'مجدولة', tone: 'sky' },
  { key: 'in_progress', ar: 'قيد التنفيذ', tone: 'blue' },
  { key: 'completed', ar: 'منجزة', tone: 'emerald' },
  { key: 'postponed', ar: 'مؤجلة', tone: 'amber' },
  { key: 'cancelled', ar: 'ملغاة', tone: 'rose' },
];
const VISIT_STATUS_KEYS = VISIT_STATUSES.map((s) => s.key);

const CONTRACTOR_STATUSES = [
  { key: 'active', ar: 'نشط', tone: 'emerald' },
  { key: 'suspended', ar: 'موقوف', tone: 'amber' },
  { key: 'archived', ar: 'مؤرشف', tone: 'slate' },
];
const CONTRACTOR_STATUS_KEYS = CONTRACTOR_STATUSES.map((s) => s.key);

const CONTRACT_STATUSES = [
  { key: 'draft', ar: 'مسودة', tone: 'slate' },
  { key: 'active', ar: 'ساري', tone: 'emerald' },
  { key: 'archived', ar: 'مؤرشف', tone: 'slate' },
];
const CONTRACT_STATUS_KEYS = CONTRACT_STATUSES.map((s) => s.key);

const SITES = [
  { id: 'Eye', nameAr: 'مستشفى العيون التخصصي', nameEn: 'Eye Specialist Hospital' },
  { id: 'Dhahran', nameAr: 'مستشفى الرعاية المديدة', nameEn: 'Extended Care Hospital' },
];

/** تحويل حالة النظام القديم إلى الحالة الجديدة مع حفظ النص الأصلي. */
function mapLegacyStatus(raw) {
  const s = String(raw || '');
  if (s.includes('مغلقة')) return 'closed';
  if (s.includes('قطع غيار') || s.includes('تحتاج موارد')) return 'waiting_parts';
  if (s.includes('تحت الاجراء') || s.includes('تحت الإجراء')) return 'in_progress';
  if (/closed/i.test(s)) return 'closed';
  if (/spare|parts/i.test(s)) return 'waiting_parts';
  if (/progress/i.test(s)) return 'in_progress';
  return 'in_progress';
}

module.exports = {
  DEPARTMENTS, STATUSES, STATUS_KEYS, PRIORITIES, PRIORITY_KEYS,
  VISIT_STATUSES, VISIT_STATUS_KEYS, CONTRACTOR_STATUSES, CONTRACTOR_STATUS_KEYS,
  CONTRACT_STATUSES, CONTRACT_STATUS_KEYS, SITES, mapLegacyStatus,
};
