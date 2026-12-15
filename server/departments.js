'use strict';

// Server-side twin of public/js/i18n-dict.js department canonicalization.
// Legacy work_orders.department values come in many shapes ("Arabic - English" pairs,
// reversed pairs, comma lists, English-only, Arabic-only aliases). Everything is matched
// and displayed by its plain Arabic canonical name(s).
const DEPT_ALIASES = [
  ['كهرباء', ['كهرباء', 'كهربائي', 'كهربائية', 'كهرب', 'كهرباء ومولدات', 'Electrical', 'Electric', 'Electricity', 'Elec']],
  ['ميكانيكا', ['ميكانيكا', 'مكانيكا', 'ميكانيكي', 'ميكانيكية', 'ميكانيك', 'Mechanical', 'Mechanics', 'Mechanic']],
  ['تكييف', ['تكييف', 'تكييف الهواء', 'تكييفات', 'تبريد', 'فني تكييف', 'فني تكييف وتبريد', 'AC', 'A/C', 'Air Conditioning', 'Air Conditioning Technician', 'HVAC', 'Conditioning']],
  ['إلكترونيات', ['إلكترونيات', 'الكترونيات', 'إلكتروني', 'الكتروني', 'Electronics', 'Electronic']],
  ['سباكة', ['سباكة', 'سباك', 'سباكه', 'مياه وصرف صحي', 'Plumbing', 'Plumping', 'Plumber']],
  ['نجار', ['نجار', 'نجارة', 'نجاره', 'أعمال خشبية', 'Carpentry', 'Carpenty', 'Carpenter', 'Woodwork']],
  ['صباغ', ['صباغ', 'صباغة', 'صباغه', 'دهان', 'دهانات', 'Painting', 'Paint', 'Painter']],
  ['بناء', ['بناء', 'بنّاء', 'مباني', 'أعمال مدنية', 'Masonry', 'Mason', 'Construction', 'Civil']],
  ['لحام', ['لحام', 'لحّام', 'Welding', 'Welder']],
  ['أجهزة منزلية', ['أجهزة منزلية', 'اجهزة منزلية', 'أجهزه منزليه', 'اجهزه منزليه', 'الأجهزة المنزلية', 'أجهزة', 'اجهزة', 'Home Appliances', 'Home Appliance', 'Appliances']],
  ['أخرى', ['أخرى', 'اخرى', 'اخري', 'أخر', 'غير ذلك', 'Others', 'Other', 'Misc', 'Miscellaneous']],
  ['غازات طبية', ['غازات طبية', 'غازات طبيه', 'الغازات الطبية', 'غاز طبي', 'Medical Gases', 'Medical Gas']],
  ['فني سلامة', ['فني سلامة', 'فني سلامه', 'فنى سلامة', 'فنى سلامه', 'سلامة', 'السلامة', 'فني أمن وسلامة', 'Safety Technician', 'Safety', 'Safety Officer', 'HSE']],
  ['عزل مائي', ['عزل مائي', 'العزل المائي', 'عزل', 'Waterproofing', 'Water Proofing', 'Waterproof']],
];

function deptKey(s) {
  let x = String(s ?? '').normalize('NFKC').trim().toLowerCase();
  x = x.replace(/[\u064B-\u0652\u0640\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/[\s\u00A0\-_/().,'"،;:]+/g, '');
  return x.replace(/^(ال)+/, '');
}

const DEPT_ALIAS = new Map();
for (const [canon, aliases] of DEPT_ALIASES) {
  for (const alias of [canon, ...aliases]) DEPT_ALIAS.set(deptKey(alias), canon);
}

function deptSegments(raw) {
  return String(raw ?? '').split(/[,،;؛]+/).map((s) => s.trim()).filter(Boolean);
}

function parseDeptSegment(seg) {
  let first = seg;
  let second = '';
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(seg);
  if (m) { first = m[1].trim(); second = m[2].trim(); }
  const hitFirst = DEPT_ALIAS.get(deptKey(first));
  const hitSecond = second ? DEPT_ALIAS.get(deptKey(second)) : undefined;
  const canon = hitFirst || hitSecond;
  if (canon) return canon;
  if (second) return /[\u0600-\u06FF]/.test(first) ? first : /[\u0600-\u06FF]/.test(second) ? second : first;
  return seg;
}

function canonicalDepartmentList(raw) {
  const segs = deptSegments(raw);
  if (!segs.length) return [];
  const seen = new Set();
  const out = [];
  for (const seg of segs) {
    const canon = parseDeptSegment(seg);
    const k = deptKey(canon);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(canon);
  }
  return out;
}

function canonicalDepartment(raw) {
  return canonicalDepartmentList(raw).join('، ');
}

module.exports = { canonicalDepartment, canonicalDepartmentList, deptKey };
