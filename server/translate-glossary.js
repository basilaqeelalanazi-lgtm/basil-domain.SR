'use strict';

/**
 * تصحيحات ترجمة خاصة بمصطلحات المستشفى — تُطبَّق قبل/بعد خدمة الترجمة الحرة.
 * الهدف: منع ترجمات خاطئة ثابتة مثل «تنويم» → Hypnotism.
 */

const EXACT = new Map();
const add = (ar, en) => EXACT.set(ar.replace(/\s+/g, ' ').trim(), en);

// الأقسام
add('الكترونيات - Electronics', 'Electronics');
add('نجار - Carpenty', 'Carpentry');
add('كهربائي - Electrical', 'Electrical');
add('سباك - Plumping', 'Plumbing');
add('تكييف - AC', 'Air Conditioning');
add('اخرى - Others', 'Other');
add('دهان - Painting', 'Painting');
add('بناء - Masonry', 'Masonry');
add('مكانيكا - Mechanical', 'Mechanical');
add('اجهزة منزلية - Home Appliances', 'Home Appliances');
add('Carpenty -  نجار', 'Carpentry');
add('غازات طبية', 'Medical Gases');
add('لحام - Welding', 'Welding');
add('تكييف - AC, بناء - Masonry', 'Air Conditioning, Masonry');
add('سباك - Plumping, بناء - Masonry', 'Plumbing, Masonry');
add('عزل مائي', 'Waterproofing');
add('فني سلامه', 'Safety Technician');
add('كهربائي - Electrical, , دهان - Painting, بناء - Masonry', 'Electrical, Painting, Masonry');
add('كهربائي - Electrical, نجار - Carpenty', 'Electrical, Carpentry');
add('لحام - welding', 'Welding');
add('نجار - Carpenty, لحام - welding', 'Carpentry, Welding');

// مواقع ومكاتب متكررة أو خاطئة الترجمة
add('الطب المنزلي', 'Home Healthcare');
add('المغسلة', 'Laundry');
add('استراحة التمريض', 'Nursing Lounge');
add('التشغيل / المرافق', 'Operations & Facilities');
add('التشغيل/ المرافق', 'Operations & Facilities');
add('التشغيل - المرافق', 'Operations & Facilities');
add('التشغيل', 'Operations');
add('الاستقبال', 'Reception');
add('الدور الارضي', 'Ground Floor');
add('الدور الأرضي', 'Ground Floor');
add('الدور الاول', 'First Floor');
add('الدور الثاني', 'Second Floor');
add('الدور الثالث', 'Third Floor');
add('الامن والسلامه', 'Security & Safety');
add('الامن والسلامة', 'Security & Safety');
add('الأمن والسلامة', 'Security & Safety');
add('امن وسلامه', 'Security & Safety');
add('امن والسلامة', 'Security & Safety');
add('الامن', 'Security');
add('الأمن', 'Security');
add('الخدمات المشتركة', 'Shared Services');
add('العلاج الطبيعي', 'Physical Therapy');
add('العلاج الطبيعي -نساء', 'Physical Therapy - Women');
add('العلاج الطبيعي/ رجال', 'Physical Therapy / Men');
add('العناية المتوسطه', 'Intermediate Care');
add('العناية المتوسطة', 'Intermediate Care');
add('العنايه المتوسطة', 'Intermediate Care');
add('الصيدلية', 'Pharmacy');
add('الصيدليه', 'Pharmacy');
add('المختبر', 'Laboratory');
add('سكن التمريض', 'Nursing Housing');
add('الموارد البشرية', 'Human Resources');
add('مراقبة المخزون', 'Inventory Control');
add('إدارة التشغيل', 'Operations Management');
add('الصيانة الطبية', 'Medical Maintenance');
add('صحة البيئة', 'Environmental Health');
add('التشغيل / صحة البيئة', 'Operations / Environmental Health');
add('التغذيه', 'Nutrition');
add('التمريض', 'Nursing');
add('شئون المرضى', 'Patient Affairs');
add('شؤون المرضى', 'Patient Affairs');
add('شؤون المستفيدين', "Beneficiaries' Affairs");
add('مستودع الأدوية', 'Medicine Warehouse');
add('الاشعة', 'Radiology');
add('الأشعة', 'Radiology');
add('غرفة الكيمرات', 'Camera Room');
add('قسم المغسلة', 'Laundry Department');
add('تنويم الرجال', "Men's Inpatient");
add('تنويم النساء', "Women's Inpatient");
add('اقسام التنويم', 'Inpatient Departments');
add('قسم التنويم', 'Inpatient Department');
add('جناح تنويم A', 'Inpatient Ward A');
add('مستودع اجهزة الطب المنزلي', 'Home Medical Devices Warehouse');
add('قسم ما قبل التنويم', 'Pre-admission Department');
add('قسم ماقبل التنويم', 'Pre-admission Department');
add('استقبال الطوارئ', 'Emergency Reception');
add('استقبال الطواري', 'Emergency Reception');
add('استقبال المختبر', 'Laboratory Reception');
add('استقبال سكن التمريض', 'Nursing Housing Reception');
add('استقبال العلاج الطبيعي', 'Physical Therapy Reception');
add('مقابل الاستقبال الرئيبسي', 'Opposite the Main Reception');
add('Reception الإستقبال', 'Reception');
add('باب المدخل الثاني للمستشفى بجانب المواقف', 'Second Hospital Entrance next to the Parking');
add('الصحة الإلكترونية/ الاستقبال', 'eHealth / Reception');
add('التشغيل - اامرافق', 'Operations - Facilities');
add('التشغيل - الصيانة العامة', 'Operations - General Maintenance');
add('التشغيل - الصيانة العامه', 'Operations - General Maintenance');
add('التشغيل - الصيانه العامه', 'Operations - General Maintenance');
add('التشغيل - صحة البيئة', 'Operations - Environmental Health');
add('التشغيل/ النرافق', 'Operations / Facilities');
add('التشغيل/المرافق', 'Operations / Facilities');
add('التعقيم', 'Sterilization');
add('التعقيم من الخارج', 'External Sterilization');

function lookup(text) {
  const key = String(text || '').replace(/\s+/g, ' ').trim();
  return EXACT.get(key) || null;
}

const FIXES = [
  [/^suite\s+/i, 'Ward '],
  [/hypnosis departments/gi, 'Inpatient Departments'],
  [/pre-hypnosis section/gi, 'Pre-admission Section'],
  [/pre-hypnotic section/gi, 'Pre-admission Section'],
  [/pre-anesthesia department/gi, 'Pre-admission Department'],
  [/pre-anesthesia section/gi, 'Pre-admission Section'],
  [/hypnoti[sz]ing/gi, 'Inpatient'],
  [/hypnoti[sz]e/gi, 'Inpatient'],
  [/hypnotherapy/gi, 'Inpatient'],
  [/hypnotism/gi, 'Inpatient'],
  [/hypnosis/gi, 'Inpatient'],
  [/\bsuite\s*([A-Da-d])\b/g, (m, c) => `Ward ${c.toUpperCase()}`],
  [/\b([A-Da-d])\s+suite\b/g, (m, c) => `Ward ${c.toUpperCase()}`],
  [/\bhospitalization\b/gi, 'Inpatient'],
  [/\bwings\b/gi, 'Wards'],
  [/\bwing\b/gi, 'Ward'],
  [/chimeras/gi, 'Cameras'],
  [/chimera room/gi, 'Camera Room'],
  [/home medicine/gi, 'Home Healthcare'],
  [/operation\s*\/\s*facilities/gi, 'Operations & Facilities'],
  [/operation\s*-\s*facilities/gi, 'Operations & Facilities'],
  [/\boperation(?=\s*-\s*)/gi, 'Operations'],
  [/operation\s*\/\s*environmental health/gi, 'Operations / Environmental Health'],
  [/\bthe second floor\b/gi, 'Second Floor'],
  [/\bsecond floor\b/gi, 'Second Floor'],
  [/\bground floor\b/gi, 'Ground Floor'],
  [/\bthird floor\b/gi, 'Third Floor'],
  [/\bfirst floor\b/gi, 'First Floor'],
  [/nursing break/gi, 'Nursing Lounge'],
];

function postprocess(text) {
  let out = String(text || '');
  for (const [re, to] of FIXES) out = out.replace(re, to);
  return out;
}

module.exports = { lookup, postprocess };
