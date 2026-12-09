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

// مواقع شائعة ترجمتها خدمة الترجمة ترجمة ركيكة أو خاطئة
[
  ['الصيانة العامة', 'General Maintenance'],
  ['الصيانة العامية', 'General Maintenance'],
  ['الصيانه', 'Maintenance'],
  ['الصيانة', 'Maintenance'],
  ['امن صحي', 'Health Security'],
  ['امن الصحي', 'Health Security'],
  ['امي صحي', 'Health Security'],
  ['الطوارئ', 'Emergency'],
  ['الطوارء', 'Emergency'],
  ['الطوراء', 'Emergency'],
  ['الطورارء', 'Emergency'],
  ['الموارد البشريه', 'Human Resources'],
  ['التخدير', 'Anesthesia'],
  ['الدور', 'Floor'],
  ['الدور 3', 'Third Floor'],
  ['الدور ثاني', 'Second Floor'],
  ['الدور الأول', 'First Floor'],
  ['ليلى - الدور الثاني', 'Second Floor - Laila'],
  ['ليلى الدور الثاني', 'Second Floor - Laila'],
  ['As الدور الثاني', 'Second Floor'],
  ['الدور الثاني BS', 'Second Floor BS'],
  ['الدور الثالث 4311', 'Third Floor 4311'],
  ['الدور الثالث 4417', 'Third Floor 4417'],
  ['الدور الثالث 4503', 'Third Floor 4503'],
  ['الدور الثالث مشغل', 'Third Floor'],
  ['التغذية', 'Nutrition'],
  ['التغذيه', 'Nutrition'],
  ['المطبخ', 'Kitchen'],
  ['انتظار الرجال BG', 'Male Waiting Area BG'],
  ['الحديقة', 'Garden'],
  ['الحديقه', 'Garden'],
  ['خزان الغازات الطبية', 'Medical Gases Tank'],
  ['الغازات الطبية', 'Medical Gases'],
  ['الغزات الطبية', 'Medical Gases'],
  ['غرفة الغازات الطبية', 'Medical Gases Room'],
  ['مضخة الحريق', 'Fire Pump'],
  ['غرفة 115', 'Room 115'],
  ['السجلات الطيبه', 'Medical Records'],
  ['العنايه المركزه', 'Intensive Care'],
  ['المختبر المركزي', 'Central Laboratory'],
  ['المختبر مشلا', 'Laboratory'],
  ['الاخصائيات', 'Statistics'],
  ['الاتصالات', 'Communications'],
  ['المبنى رقم 6', 'Building No. 6'],
  ['موااقف المراجعين', 'Visitor Parking'],
  ['سكن التمريض - عواطف', 'Awatif Nursing Housing'],
  ['سكن التمريض- عواطف', 'Awatif Nursing Housing'],
  ['سكن التمريض عواطف', 'Awatif Nursing Housing'],
  ['سكن تمريض', 'Nursing Housing'],
  ['سكن التمريض 103', 'Nursing Housing 103'],
  ['قسم الكلامة', 'Speech Therapy'],
  ['العلاج باجر', 'Paid Treatment'],
  ['العمليات الضغرى', 'Minor Operations'],
  ['الشلر 1', 'Chiller 1'],
  ['الشلر رقم 3', 'Chiller No. 3'],
  ['البصريات', 'Optics'],
  ['قسم العيون', 'Ophthalmology Department'],
  ['التثقيف الصحي', 'Health Education'],
  ['شؤون التمريض', 'Nursing Affairs'],
  ['الوحدة رقم 7', 'Unit No. 7'],
  ['محولات الكهرباء الخارجية', 'External Power Transformers'],
  ['غرفة العمليات 4', 'Operating Room 4'],
  ['المستودع المركزي', 'Central Warehouse'],
  ['مستودع', 'Warehouse'],
  ['مستودع الرجيع', 'Returns Warehouse'],
  ['مستودع الترجيع (خارجي)', 'Returns Warehouse (External)'],
  ['مستودعات النظافة - رجاء الحسن', 'Housekeeping Warehouses - Raja Al-Hassan'],
  ['مدخل الموافق من جهة التغذية', 'Parking Entrance from the Nutrition Side'],
  ['مكتب مدير المستشفى', "Hospital Director's Office"],
  ['السطح (الخارجي)', 'Roof (Exterior)'],
].forEach(([ar, en]) => add(ar, en));

// مكاتب شائعة ترجمتها خدمة الترجمة ترجمة ركيكة أو خاطئة
[
  ['تنويم', 'Inpatient'],
  ['تتويم', 'Inpatient'],
  ['تنويم مرضى', 'Inpatient'],
  ['المرافق', 'Utilities'],
  ['قاعة المحاضرات', 'Lecture Hall'],
  ['مكتب المدير', 'Office of the Director'],
  ['المستودع الرئيسي', 'Main Warehouse'],
  ['الموارد البشريه', 'Human Resources'],
  ['الحركة', 'Transport'],
  ['الحركه', 'Transport'],
  ['الخركة', 'Transport'],
  ['الخركه', 'Transport'],
  ['المراقق', 'Facilities'],
  ['الإدارة', 'Administration'],
  ['ادارة الموافق', 'Facilities Management'],
  ['إدارة التشغيل / الموافق', 'Operations / Facilities Management'],
  ['التشغبا = المرافق', 'Operations - Facilities'],
  ['جناح  د', 'Ward D'],
  ['الصحة النفسية', 'Mental Health'],
  ['جميع الاقسام', 'All Departments'],
  ['جميع المكاتب', 'All Offices'],
  ['ممر الجناح', 'Ward Corridor'],
  ['دورة المياه', 'Restroom'],
  ['دورة المياه الرئيسية', 'Main Restroom'],
  ['دورة مياه (نساء)', 'Restroom (Women)'],
  ['دورة المياه (نساء)', 'Restroom (Women)'],
  ['دورة مياه نساء', "Women's Restroom"],
  ['زورة اامياه نساء f-10', "Women's Restroom F-10"],
  ['العلاج الطبيعي - رجال', 'Physical Therapy - Men'],
  ['العلاج الطبيعي - نساء', 'Physical Therapy - Women'],
  ['العلاج الطبيعي رجال', 'Physical Therapy - Men'],
  ['العلاج الطبيعي نساء', 'Physical Therapy - Women'],
  ['العلاج الطبيعي /  رجال', 'Physical Therapy / Men'],
  ['العلاج الطبيعي / رجال', 'Physical Therapy / Men'],
  ['العلاج التنفسي', 'Respiratory Therapy'],
  ['عيادة الأسنان', 'Dental Clinic'],
  ['الاتصال المرئي', 'Video Call'],
  ['التدريب', 'Training'],
  ['سلاسل الإمداد', 'Supply Chain'],
  ['مستودع الطب المنزلي (الخارجي)', 'Home Healthcare Depot (External)'],
  ['اقسام التنويم (C+D)', 'Inpatient Departments (C+D)'],
  ['تنويم /جناح- C', 'Inpatient / Ward C'],
  ['تنويم /  جناح B', 'Inpatient / Ward B'],
  ['تنويم /جناح D', 'Inpatient / Ward D'],
  ['تنويم جناح / C', 'Inpatient / Ward C'],
  ['الخدمات المشركة', 'Shared Services'],
  ['مكلفحة العدوى', 'Infection Control'],
  ['مكافحه العدوي', 'Infection Control'],
].forEach(([ar, en]) => add(ar, en));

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
  [/^second round$/i, 'Second Floor'],
  [/^first round$/i, 'First Floor'],
  [/^third round$/i, 'Third Floor'],
  [/^genera!$/i, 'General Maintenance'],
  [/^maintenance:$/i, 'Maintenance'],
  [/^health insurance$/i, 'Health Security'],
  [/^treatments of humanity\.?$/i, 'Human Resources'],
  [/^contingency$/i, 'Emergency'],
  [/^medical gass$/i, 'Medical Gases'],
  [/^sedation$/i, 'Anesthesia'],
  [/^nut$/i, 'Nutrition'],
  [/^the kitchen$/i, 'Kitchen'],
  [/^the garden$/i, 'Garden'],
  [/^physical therapist\.?$/i, 'Physical Therapy'],
  [/^utilities$/i, 'Utilities'],
  [/^anaesthesia$/i, 'Anesthesia'],
  [/^the supervisor$/i, 'Facilities'],
  [/^manage$/i, 'Administration'],
];

function postprocess(text) {
  let out = String(text || '');
  for (const [re, to] of FIXES) out = out.replace(re, to);
  return out;
}

module.exports = { lookup, postprocess };
