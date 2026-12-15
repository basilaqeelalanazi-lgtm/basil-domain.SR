import { DEPT_UR, DICT_UR } from './i18n-ur.js';
import { DEPT_HI, DICT_HI } from './i18n-hi.js';
// Arabic → English UI dictionary. Keys are exact rendered Arabic strings
// (whitespace-normalized). Values are professional administrative English.
// User-entered content is never translated: it will not match any key.
export const DICT = {
  // ---------- Shell / login ----------
  'منصة ميثاق | نظام إدارة الصيانة وأوامر العمل': 'Mithaq Platform | Maintenance & Work Orders',
  'إدارة الصيانة والمرافق': 'Facility & Maintenance Management',
  'من الموقع إلى الإنجاز، كل شيء بميثاق.': 'From site to delivery, everything with Mithaq.',
  'متابعة دقيقة للزيارات، وربط مباشر بين أوامر العمل والعقود، وسجل كامل لكل خطوة.': 'Precise visit tracking, direct links between work orders and contracts, and a complete record of every step.',
  'لوحة تحكم لحظية بجميع الحالات والتنبيهات': 'Live dashboard covering all statuses and alerts',
  'أرشيف إلكتروني متكامل لمقاولي الباطن والعقود': 'Integrated digital archive for subcontractors and contracts',
  'صلاحيات دقيقة وسجل عمليات لكل إجراء': 'Granular permissions and an activity log for every action',
  'الرؤية:': 'Vision:',
  'أن تصبح ميثاق منصة موحدة تربط أصحاب المشاريع بالمقاولين، وتنظم دورة العمل من طلب الخدمة حتى تنفيذها واستلامها.': 'To make Mithaq a unified platform connecting project owners with contractors and organizing the workflow from service request through execution and handover.',
  'Mithaq Platform — جميع الحقوق محفوظة': 'Mithaq Platform — All rights reserved',
  'مرحباً بعودتك': 'Welcome back',
  'تسجيل الدخول': 'Sign in',
  'أدخل بيانات حسابك للوصول إلى لوحة التحكم.': 'Enter your account details to access the dashboard.',
  'اسم المستخدم': 'Username',
  'كلمة المرور': 'Password',
  'إبقاء الجلسة مفتوحة على هذا الجهاز': 'Keep me signed in on this device',
  'دخول إلى النظام': 'Sign in',
  'بالدخول أنت توافق على سياسة الاستخدام الداخلي وحماية البيانات.': 'By signing in, you accept the internal use and data protection policy.',
  'إظهار كلمة المرور': 'Show password',
  'إخفاء كلمة المرور': 'Hide password',
  'يتطلب هذا النظام تشغيل JavaScript.': 'This system requires JavaScript.',
  'إدارة الصيانة': 'Maintenance Management',
  'الرئيسية': 'Home',
  'لوحة التحكم': 'Dashboard',
  'العمليات': 'Operations',
  'أوامر العمل': 'Work Orders',
  'المقاولات': 'Contractors',
  'مقاولو الباطن': 'Subcontractors',
  'العقود': 'Contracts',
  'زيارات المقاولين': 'Contractor Visits',
  'التحليلات والإدارة': 'Analytics & Administration',
  'التقارير اليومية': 'Daily Reports',
  'سجل العمليات': 'Activity Log',
  'المستخدمون والصلاحيات': 'Users & Permissions',
  'استيراد البيانات': 'Data Import',
  'نظرة عامة على العمليات': 'Operations overview',
  'الملف الشخصي': 'Profile',
  'تغيير كلمة المرور': 'Change password',
  'تسجيل الخروج': 'Sign out',
  'القائمة': 'Menu',
  'تبديل الوضع': 'Toggle theme',
  'ابحث برقم أمر العمل أو الوصف…': 'Search by work order number or description…',

  // ---------- Page titles / subtitles ----------
  'إدارة ومتابعة كافة الأوامر': 'Manage and track all work orders',
  'أمر عمل جديد': 'New Work Order',
  'إنشاء أمر عمل': 'Create work order',
  'تفاصيل أمر العمل': 'Work Order Details',
  'تعديل أمر العمل': 'Edit Work Order',
  'زيارات مقاولي الباطن': 'Subcontractor Visits',
  'تسجيل ومتابعة الزيارات': 'Log and track visits',
  'جدول الزيارات': 'Visit Schedule',
  'ملفات وسجلات المقاولين': 'Contractor files and records',
  'ملف المقاول': 'Contractor Profile',
  'إدارة العقود': 'Manage contracts',
  'العقود والارتباطات': 'Contracts and links',
  'تفاصيل العقد': 'Contract Details',
  'ملفات المقاولين — Drive': 'Contractor Files — Drive',
  'ملخص الحركة اليومية': 'Daily activity summary',
  'الإدارة والنظام': 'Administration & System',
  'استيراد البيانات القديمة': 'Import legacy data',
  'الحساب': 'Account',

  // ---------- Session / errors ----------
  'يرجى تغيير كلمة المرور المؤقتة من صفحة الملف الشخصي.': 'Please change your temporary password from your profile page.',
  'انتهت الجلسة. يرجى تسجيل الدخول من جديد.': 'Your session has ended. Please sign in again.',
  'انتهت الجلسة. تم تسجيل الخروج تلقائياً.': 'Your session has ended. You have been signed out automatically.',
  'تعذر تسجيل الدخول.': 'Unable to sign in.',
  'تم تسجيل الخروج بنجاح.': 'Signed out successfully.',
  'حدث خطأ غير متوقع.': 'An unexpected error occurred.',
  'صفحة غير موجودة': 'Page not found',
  'ليست لديك صلاحية الوصول لهذه الصفحة.': 'You do not have permission to access this page.',
  'تعذر الاتصال بالخادم. تأكد من تشغيل النظام ثم أعد المحاولة.': 'Unable to connect to the server. Check your connection and try again.',
  'تعذر الاتصال بالخادم. تحقق من الشبكة ثم أعد المحاولة.': 'Unable to connect to the server. Check your network and try again.',
  'انتهت الجلسة. يرجى تسجيل الدخول.': 'Your session has ended. Please sign in.',
  'تعذر الاتصال بالخادم أثناء رفع الملف.': 'Unable to connect to the server while uploading the file.',
  'تعذر رفع الملفات.': 'Unable to upload files.',
  'تعذر استيراد الملف.': 'Unable to import the file.',
  'هذا الحساب مخصص لعرض أوامر العمل فقط.': 'This account is restricted to viewing work orders.',

  // ---------- Common UI ----------
  'إغلاق': 'Close',
  'تأكيد العملية': 'Confirm action',
  'تأكيد': 'Confirm',
  'إلغاء': 'Cancel',
  'حذف': 'Delete',
  'حفظ': 'Save',
  'حفظ التعديلات': 'Save changes',
  'إضافة': 'Add',
  'تعديل': 'Edit',
  'عرض': 'View',
  'بحث': 'Search',
  'مسح': 'Clear',
  'مسح الكل': 'Clear all',
  'إزالة': 'Remove',
  'مؤرشف': 'Archived',
  'مسودة': 'Draft',
  'بدون تاريخ انتهاء': 'No end date',
  'لا توجد بيانات': 'No data',
  'لا توجد نتائج مطابقة': 'No matching results',
  'جرّب تغيير الفلاتر أو كلمة البحث.': 'Try adjusting the filters or search term.',
  'جارٍ التحميل…': 'Loading…',
  'جارٍ الحفظ…': 'Saving…',
  'الكل': 'All',
  'الموقع': 'Site',
  'الموقع / التحويلة': 'Site / Annex',
  'الموقع/التحويلة': 'Site / Annex',
  'المكتب / الوحدة': 'Office / Unit',
  'المكتب/الوحدة': 'Office / Unit',
  'القسم': 'Department',
  'الأولوية': 'Priority',
  'الحالة': 'Status',
  'التاريخ': 'Date',
  'الملاحظات': 'Notes',
  'ملاحظة': 'Note',
  'المرفقات': 'Attachments',
  'الورشة': 'Workshop',
  'المقاول': 'Contractor',
  'المقاول / العقد': 'Contractor / Contract',
  'العقد': 'Contract',
  'العقد المرتبط': 'Linked contract',
  'رقم أمر العمل': 'Work Order No.',
  'رقم الأمر': 'Order No.',
  'الوصف': 'Description',
  'الوصف الإنجليزي': 'English description',
  'وصف المشكلة': 'Issue description',
  'الوصف بالإنجليزية': 'English description',
  'الترجمة الإنجليزية': 'English translation',
  'ترجمة للأجانب': 'Translate',
  'تاريخ الإنشاء': 'Created',
  'تاريخ الاستحقاق': 'Due date',
  'تاريخ التسليم': 'Delivered',
  'تاريخ الإغلاق': 'Closed',
  'أُنشئ بواسطة': 'Created by',
  'آخر تحديث': 'Last updated',
  'المستلم': 'Recipient',
  'اسم المستلم': 'Recipient name',
  'الشخص المستلم': 'Recipient',
  'السجل': 'History',
  'الزيارات': 'Visits',
  'المرفقات وتقرير الإنجاز': 'Attachments & completion report',
  'لا توجد ملاحظات': 'No notes',
  'لا يوجد سجل بعد': 'No history yet',
  'لا توجد زيارات مرتبطة': 'No linked visits',
  'لا توجد زيارات مرتبطة.': 'No linked visits.',
  'لا توجد مرفقات.': 'No attachments.',
  'لا توجد مرفقات بعد.': 'No attachments yet.',
  'بدون وصف': 'No description',
  'متأخر': 'Overdue',
  'متأخرة': 'Overdue',
  'مغلقة': 'Closed',
  'مفتوحة': 'Open',
  'تحت الإجراء': 'In Progress',
  'قيد المعالجة': 'In Progress',
  'قيد التنفيذ': 'In Progress',
  'بانتظار قطع الغيار': 'Awaiting Spare Parts',
  'بانتظار التوريد': 'Awaiting Supply',
  'بانتظار مقاول': 'Awaiting Contractor',
  'مكتملة': 'Completed',
  'مكتمل': 'Completed',
  'مؤجلة': 'Postponed',
  'ملغاة': 'Cancelled',
  'قيد الانتظار': 'Pending',
  'مرتّب': 'Scheduled',
  'حرجة': 'Critical',
  'عالية': 'High',
  'متوسطة': 'Medium',
  'منخفضة': 'Low',
  'النشطة': 'Active',
  'المؤرشفة': 'Archived',
  'الأرشيف': 'Archive',
  'أرشفة': 'Archive',
  'استعادة': 'Restore',
  'تسليم': 'Deliver',
  'تسليم الأمر': 'Deliver order',
  'تغيير الحالة': 'Change status',
  'إضافة ملاحظة': 'Add note',
  'أضف ملاحظة متابعة…': 'Add a follow-up note…',
  'عرض التفاصيل': 'View details',
  'عرض الزيارة': 'View visit',
  'من تاريخ': 'From date',
  'إلى تاريخ': 'To date',
  'كل المواقع': 'All sites',
  'كل الأقسام': 'All departments',
  'كل المقاولين': 'All contractors',
  'كل الحالات': 'All statuses',
  'كل الأنواع': 'All types',
  'كل التصنيفات': 'All categories',
  'تصدير CSV': 'Export CSV',
  'طباعة': 'Print',
  'إضافة مرفق': 'Add attachment',
  'رفع ملف': 'Upload file',
  'رفع الملفات': 'Upload files',
  'تنزيل': 'Download',
  'تنزيل الملف': 'Download file',
  'عرض الصورة': 'View image',
  'قراءة الملف': 'Open file',
  'حذف المرفق': 'Delete attachment',
  'تم الحفظ.': 'Saved.',
  'تم الحفظ': 'Saved',
  'تمت الإضافة.': 'Added.',
  'تم التحديث.': 'Updated.',
  'تم الحذف.': 'Deleted.',
  'تم الحذف': 'Deleted',
  'مطلوب': 'Required',
  'اختياري': 'Optional',
  'نعم': 'Yes',
  'لا': 'No',
  'يوم': 'day(s)',
  'أيام': 'days',
  'ساعة': 'hours',
  'ساعات': 'hours',
  'الآن': 'Just now',
  'أمس': 'Yesterday',
  'أسبوع': 'Week',
  'شهر': 'Month',
  'سنة': 'Year',
  'عرض الكل': 'View all',
  'الأحدث': 'Latest',
  'الأحدث إنشاءً': 'Newest first',
  'الأقدم أولاً': 'Oldest first',
  'الرقم تنازلي': 'Number: high to low',
  'الرقم تصاعدي': 'Number: low to high',
  'الاستحقاق الأقرب': 'Due soonest',
  'متبقي': 'Remaining',
  'ينتهي اليوم': 'Expires today',
  'منتهي منذ': 'Expired',
  'السابق': 'Previous',
  'التالي': 'Next',
  'صفحة': 'Page',
  'من': 'of',
  'إلى': 'to',
  'منذ': 'ago',
  'حتى': 'to',
  'اليوم': 'Today',
  'بدون': 'None',
  'غير محدد': 'Not set',
  'الاسم': 'Name',
  'الجوال': 'Mobile',
  'الهاتف': 'Phone',
  'البريد الإلكتروني': 'Email',
  'الأدوار': 'Roles',
  'الدور': 'Role',
  'الصلاحيات': 'Permissions',
  'نشط': 'Active',
  'غير نشط': 'Inactive',
  'محذوف': 'Deleted',
  'آخر دخول': 'Last login',
  'العنوان': 'Title',
  'النوع': 'Type',
  'التصنيف': 'Category',
  'الحجم': 'Size',
  'ملف': 'File',
  'صورة': 'Image',
  'معاينة': 'Preview',
  'الاسم بالعربية': 'Arabic name',
  'الاسم بالإنجليزية': 'English name',
  'الاسم العربي': 'Arabic name',
  'الاسم الإنجليزي': 'English name',
  'جاري الحفظ…': 'Saving…',

  // ---------- Charts ----------
  'اتجاه الإنشاء والإغلاق': 'Created vs closed',
  'توزيع الحالات': 'Status breakdown',
  'زيارات آخر 8 أسابيع': 'Visits — last 8 weeks',
  'أمر عمل': 'work orders',
  'زيارة': 'visits',

  // ---------- Error messages from the server (common) ----------
  'بيانات الدخول غير صحيحة.': 'Incorrect username or password.',
  'يرجى تسجيل الدخول أولاً.': 'Please sign in first.',
  'ليس لديك صلاحية لهذا الإجراء.': 'You do not have permission to perform this action.',
  'الجلسة منتهية الصلاحية.': 'Your session has expired.',
  'اسم المستخدم مستخدم مسبقاً.': 'This username is already in use.',
  'كلمة المرور الحالية غير صحيحة.': 'The current password is incorrect.',
  'الملف غير موجود.': 'The file was not found.',
  'السجل غير موجود.': 'The record was not found.',
  'أمر العمل غير موجود.': 'The work order was not found.',
  'المقاول غير موجود.': 'The contractor was not found.',
  'العقد غير موجود.': 'The contract was not found.',
  'المستخدم غير موجود.': 'The user was not found.',
  'الزيارة غير موجودة.': 'The visit was not found.',
  // ---------- Dashboard ----------
  '— إليك ملخص حركة الصيانة وأوامر العمل.': '— here is the maintenance activity summary.',
  'آخر أسبوع': 'Last 7 days',
  'آخر 30 يوم': 'Last 30 days',
  'آخر 90 يوم': 'Last 90 days',
  'تحديث': 'Refresh',
  'إجمالي أوامر العمل': 'Total work orders',
  'أُضيف خلال الفترة:': 'Created in period:',
  'قيد المعالجة حالياً': 'Currently in progress',
  'متأخرة عن الاستحقاق': 'Past due',
  'تحتاج متابعة عاجلة': 'Requires urgent attention',
  'أُغلقت خلال الفترة:': 'Closed in period:',
  'زيارات الفترة': 'Visits in period',
  'متوسط الإغلاق:': 'Average closure:',
  'مقاولون نشطون': 'Active contractors',
  'ملفات مقاولي الباطن': 'Subcontractor records',
  'عقود سارية': 'Active contracts',
  'تنتهي قريباً:': 'Expiring soon:',
  'اتجاه أوامر العمل': 'Work order trend',
  'الإنشاء والإغلاق اليومي خلال الفترة': 'Daily creation and closures in the period',
  'أُنشئت': 'Created',
  'أُغلقت': 'Closed',
  'أوامر العمل النشطة والمغلقة': 'Active and closed work orders',
  'أحدث أوامر العمل': 'Latest work orders',
  'آخر ما أُضيف إلى النظام': 'Most recently added',
  'عقود تنتهي قريباً': 'Contracts expiring soon',
  'خلال 30 يوماً': 'within 30 days',
  'لا توجد عقود قريبة الانتهاء': 'No contracts expiring soon',
  'آخر 8 أسابيع': 'Last 8 weeks',
  'سجل الزيارات': 'Visit log',
  'آخر العمليات': 'Recent activity',
  'سجل التحديثات على أوامر العمل': 'Work order updates',
  'السجل الكامل': 'Full log',

  // ---------- Work orders list ----------
  'متابعة جميع أوامر العمل وتصفيتها حسب الحالة والموقع والمقاول.': 'Review all work orders and filter by status, site and contractor.',
  'فلاتر': 'Filters',
  'الترتيب': 'Sort',
  'إعادة ضبط': 'Reset',
  'الوصف والقسم': 'Description & department',
  'الإنشاء / الاستحقاق': 'Created / Due',
  'الارتباطات': 'Links',
  'متأخرة فقط': 'Overdue only',
  '· مؤرشف': '· Archived',
  'غازات طبية': 'Medical Gases',
  'فني سلامه': 'Safety Technician',
  'عزل مائي': 'Waterproofing',

  // ---------- Work order detail / form ----------
  'تقرير الإنجاز': 'Completion report',
  'تسجيل زيارة على هذا الأمر': 'Log a visit for this order',
  'مقاول الباطن': 'Subcontractor',
  'لم يُربط مقاول بهذا الأمر.': 'No contractor linked to this order.',
  'لا يوجد عقد مرتبط.': 'No linked contract.',
  'ارتباطات سريعة': 'Quick links',
  'كل زيارات هذا الأمر': 'All visits for this order',
  'أوامر المقاول': 'Contractor work orders',
  'ليست لديك صلاحية إضافة أوامر عمل.': 'You do not have permission to create work orders.',
  'ليست لديك صلاحية تعديل أوامر العمل.': 'You do not have permission to edit work orders.',
  'الحالة الحالية:': 'Current status:',
  'الحالة الجديدة': 'New status',
  'تحديث بيانات الأمر': 'Update work order details',
  'أدخل بيانات المشكلة واربطها بالمقاول أو العقد إن وجد.': 'Enter the issue details and link a contractor or contract if applicable.',
  'مثال: مبنى العيادات - الدور الثاني': 'e.g., Clinics Building - Second floor',
  'مثال: مكتب 204': 'e.g., Office 204',
  'وصف دقيق للمشكلة والموقع…': 'Detailed description of the issue and location…',
  'أرقام مقترحة حسب الموقع.': 'Suggested numbers based on the site.',
  'اختر القسم…': 'Select department…',
  'المقاول المرتبط': 'Linked contractor',
  'بدون مقاول': 'No contractor',
  'بدون عقد': 'No contract',
  'تُعرض عقود المقاول المحدد فقط.': 'Only the selected contractor’s contracts are shown.',
  'الوصف بالإنجليزية (اختياري)': 'English description (optional)',
  'تسليم الأمر': 'Deliver order',
  'تحديث البيانات': 'Update details',
  'أرشفة أمر العمل': 'Archive work order',
  'استعادة أمر العمل': 'Restore work order',
  'سيتم إخفاء الأمر من القوائم النشطة مع الاحتفاظ بكل بياناته وسجله.': 'The order will be hidden from active lists; all its data and history will be kept.',
  'ستتم إعادة الأمر إلى القوائم النشطة.': 'The order will be returned to active lists.',
  'حذف أمر العمل': 'Delete work order',
  'حذف نهائي': 'Delete permanently',
  'اكتب نص الملاحظة أولاً.': 'Write the note first.',
  'تمت إضافة الملاحظة.': 'Note added.',
  'تغيير حالة أمر العمل': 'Change work order status',
  'تم تحديث الحالة.': 'Status updated.',
  'تسليم أمر العمل': 'Deliver work order',
  'سيُسجَّل اسم المستلم ووقت التسليم في السجل.': 'The recipient name and delivery time will be recorded in the history.',
  'أدخل اسم الشخص المستلم.': 'Enter the recipient’s name.',
  'تم التسليم.': 'Delivered.',
  'تم إنشاء أمر العمل': 'Work order created',
  'تم حفظ التعديلات.': 'Changes saved.',

  // ---------- Visits ----------
  'تسجيل الزيارات وربطها بأوامر العمل والمقاولين مع حفظ التقارير والمرفقات.': 'Log visits, link them to work orders and contractors, and keep reports and attachments.',
  'تسجيل زيارة': 'Log visit',
  'كل العقود': 'All contracts',
  'أمر العمل': 'Work order',
  'الأعمال المنفذة': 'Work performed',
  'زيارة عامة': 'General visit',
  'ابحث بالمقاول، الأعمال، المنفّذين، رقم الأمر…': 'Search by contractor, work performed, staff or order number…',
  'مرفقات الزيارة — عرض أو رفع': 'Visit attachments — view or upload',

  // ---------- Visit schedule ----------
  'جدول الزيارات القادمة': 'Upcoming Visit Schedule',
  'جدولة زيارات المقاولين ومتابعة المواعيد القادمة والمتأخرة.': 'Schedule contractor visits and track upcoming and overdue appointments.',
  'جدولة زيارة': 'Schedule visit',
  'القادمة': 'Upcoming',
  'خلال 7 أيام': 'Next 7 days',
  'هذا الشهر': 'This month',
  'زيارات اليوم': 'Today’s visits',
  'مواعيد اليوم المجدولة': 'Scheduled appointments today',
  'من اليوم حتى نهاية الأسبوع': 'From today to end of week',
  'مواعيد مضت دون تسجيل إنجاز': 'Past appointments without a recorded completion',
  'كل المجدولة': 'All scheduled',
  'بانتظار التنفيذ': 'Awaiting execution',
  'الزيارات القادمة': 'Upcoming visits',
  'لا توجد زيارات مجدولة': 'No scheduled visits',
  'ابدأ بجدولة زيارة قادمة لأحد المقاولين لتظهر هنا.': 'Schedule an upcoming visit for a contractor to see it here.',
  'جداول المقاولين': 'Contractor schedules',
  'كل المقاولين ومواعيد زياراتهم الدورية، مع إبراز المتأخر منها.': 'All contractors and their recurring visit schedules, highlighting overdue ones.',
  'زيارة دورية': 'Recurring visit',
  'التكرار': 'Frequency',
  'تبدأ من': 'Starts',
  'الموعد القادم': 'Next appointment',
  'لا توجد زيارات دورية بعد': 'No recurring visits yet',
  'أضف جدولة متكررة (مثلاً كل 3 أشهر) وسيظهر الموعد القادم هنا.': 'Add a recurring schedule (e.g., every 3 months) and the next appointment will appear here.',
  'إضافة زيارة دورية': 'Add recurring visit',

  // ---------- Contractors ----------
  'ملفات كاملة لكل مقاول: العقود، الزيارات، أوامر العمل والمستندات.': 'Complete records for each contractor: contracts, visits, work orders and documents.',
  'إضافة مقاول': 'Add contractor',
  'إجمالي المقاولين': 'Total contractors',
  'نشط:': 'Active:',
  '· موقوف:': '· Suspended:',
  'المقاولون المؤرشفون': 'Archived contractors',
  'ملفات محفوظة دون حذف': 'Records kept without deletion',
  'إجمالي العقود': 'Total contracts',
  'عقود منتهية أو مؤرشفة': 'Expired or archived contracts',
  'منتهية:': 'Expired:',
  '· مؤرشفة:': '· Archived:',
  'التواصل': 'Contact',
  'التخصص': 'Specialty',
  'أوامر نشطة': 'Active orders',
  'آخر زيارة': 'Last visit',
  'الاسم، الشركة، الجوال، التخصص…': 'Name, company, mobile, specialty…',
  'قراءة العقد': 'Read contract',
  'عقد جديد': 'New contract',
  'تعديل الملف': 'Edit profile',
  'نشطة:': 'Active:',
  'المستندات': 'Documents',
  'ملفات ومستندات رسمية': 'Official files and documents',
  'الجدولة الدورية': 'Recurring schedule',
  'مواعيد الزيارات المتكررة لهذا المقاول': 'Recurring visit appointments for this contractor',
  'إدارة الجدولة': 'Manage schedule',
  'لا توجد جدولة دورية': 'No recurring schedule',
  'أضف موعداً متكرراً (مثل كل 3 أشهر) من صفحة جدول الزيارات ليظهر هنا.': 'Add a recurring appointment (e.g., every 3 months) from the Visit Schedule page to see it here.',
  'الملفات': 'Files',
  'رقم العقد': 'Contract No.',
  'الفترة': 'Period',
  'القيمة': 'Value',
  'أوامر مرتبطة': 'Linked orders',
  'الانتهاء': 'End',
  'ليس رقمًا': 'Not a number',
  'عامة': 'General',
  'لا توجد أوامر عمل مرتبطة': 'No linked work orders',
  'الوقت': 'Time',
  'المستخدم': 'User',
  'العملية': 'Action',
  'التفاصيل': 'Details',
  'إضافة عقد': 'Add contract',
  'رفع مرفق': 'Upload attachment',
  'إضافة زيارة مقاول': 'Add contractor visit',
  'بيانات التواصل': 'Contact details',
  'الشخص المسؤول': 'Responsible person',
  'البريد': 'Email',
  'السجل التجاري': 'Commercial registration',
  'الرقم الضريبي': 'Tax number',
  'مواقع الخدمة': 'Service sites',
  'جميع المواقع': 'All sites',
  'ملاحظات': 'Notes',
  'روابط سريعة': 'Quick links',
  'كل زيارات المقاول': 'All contractor visits',
  'كل أوامر العمل': 'All work orders',

  // ---------- Contracts ----------
  'متابعة العقود وتواريخ الانتهاء وربطها بأوامر العمل والزيارات.': 'Track contracts and expiry dates, and link them to work orders and visits.',
  'سارية': 'Active',
  'مؤرشفة': 'Archived',
  'تنتهي قريباً': 'Expiring soon',
  'العقود القريبة من الانتهاء فقط': 'Only contracts nearing expiry',
  'أوامر': 'Orders',
  'رقم العقد، الاسم، المقاول، النطاق…': 'Contract number, title, contractor, scope…',
  'تفاصيل': 'Details',
  'أوامر العقد': 'Contract work orders',
  'تعديل العقد': 'Edit contract',
  'إضافة عقد جديد': 'New contract',
  'اربط العقد بمقاول الباطن وأرفق نسخته (PDF) — تُحفظ النسخة في «المستندات» داخل صفحة العقد.': 'Link the contract to the subcontractor and attach a PDF copy — it is saved under Documents in the contract page.',
  'اختر المقاول…': 'Select contractor…',
  'اسم العقد / نطاقه': 'Contract name / scope',
  'عقد صيانة أنظمة التكييف': 'Air conditioning maintenance contract',
  'قيمة العقد (ر.س)': 'Contract value (SAR)',
  'حالة العقد': 'Contract status',
  'نسخة العقد (PDF أو صور)': 'Contract copy (PDF or images)',
  'تُرفع بعد الحفظ وتظهر في تبويب «المستندات» داخل صفحة العقد للقراءة أو التنزيل.': 'Uploaded after saving; appears under Documents in the contract page to view or download.',
  'إضافة العقد': 'Add contract',
  'وصف الأعمال والمواقع المشمولة بالعقد…': 'Description of work and sites covered by the contract…',
  'تعديل بيانات المقاول': 'Edit contractor details',
  'إضافة مقاول باطن': 'Add subcontractor',
  'اسم الشركة / المقاول': 'Company / contractor name',
  'الاسم المسجل': 'Registered name',
  'الشخص المسؤول': 'Contact person',
  'اسم مسؤول التواصل': 'Contact person name',
  'الاسم التجاري (إن اختلف)': 'Trade name (if different)',
  'الاسم التجاري': 'Trade name',
  'رقم التواصل': 'Contact number',
  'التخصص / نوع الأعمال': 'Specialty / type of work',
  'تكييف، كهرباء، سباكة…': 'Air conditioning, electrical, plumbing…',
  'السجل التجاري': 'Commercial registration',
  'رقم السجل التجاري': 'CR number',
  'الرقم الضريبي': 'Tax number',
  'الرقم الضريبي (إن وجد)': 'Tax number (if applicable)',
  'المواقع التي يقدم فيها خدماته': 'Sites served',
  'اتركها فارغة إن كان المقاول يخدم جميع المواقع.': 'Leave empty if the contractor serves all sites.',
  'عنوان التواصل': 'Address',
  'إضافة المقاول': 'Add contractor',
  'العقد الساري:': 'Current contract:',
  'تسجيل زيارة مقاول': 'Record contractor visit',
  'املأ بيانات الزيارة واربطها بأمر عمل إن لزم.': 'Enter the visit details and link them to a work order if needed.',
  'يمكن اختيار الموقعين معاً إذا شملت الزيارة العيون والظهران.': 'Both sites can be selected if the visit covers Eye and Dhahran.',
  'عقود المقاول المختار فقط.': 'Contracts of the selected contractor only.',
  'أمر العمل المرتبط': 'Linked work order',
  'اتركه فارغاً لتسجيل زيارة عامة غير مرتبطة بأمر عمل.': 'Leave empty to record a general visit not linked to a work order.',
  'تاريخ الزيارة': 'Visit date',
  'وقت الزيارة': 'Visit time',
  'المنفّذون من المقاول': 'Contractor staff',
  'ملاحظات وتوصيات': 'Notes and recommendations',
  'حالة الزيارة': 'Visit status',
  'تقرير الزيارة (PDF أو صور)': 'Visit report (PDF or images)',
  'يُرفع بعد حفظ الزيارة ويظهر في تبويب «تقرير الزيارة والمرفقات» داخل تفاصيل الزيارة — منفصل عن مرفقات العقود وأوامر العمل.': 'Uploaded after saving; appears under Visit report & attachments in the visit details, separate from contract and work order attachments.',
  'تسجيل الزيارة': 'Record visit',
  'ابحث برقم الأمر أو الوصف…': 'Search by order number or description…',
  'أسماء الفنيين أو أرقامهم': 'Technician names or IDs',
  'المكان الذي تمت زيارته': 'Location visited',
  'وصف الأعمال التي تمت خلال الزيارة…': 'Work performed during the visit…',
  'ملاحظات، توصيات، قطع غيار مطلوبة…': 'Notes, recommendations, required spare parts…',
  'جدولة زيارة مقاول': 'Schedule contractor visit',
  'حدد المقاول والتاريخ والوقت لحفظ الموعد في الجدول.': 'Select the contractor, date and time to add the appointment to the schedule.',
  'حفظ الموعد': 'Save appointment',
  'زيارة دورية جديدة': 'New recurring visit',
  'حدد المقاول والتكرار وتاريخ البداية للزيارات الدورية.': 'Select the contractor, frequency and start date for recurring visits.',
  'كل شهر': 'Every month',
  'كل شهرين': 'Every 2 months',
  'كل 3 أشهر': 'Every 3 months',
  'كل 4 أشهر': 'Every 4 months',
  'كل 6 أشهر': 'Every 6 months',
  'كل سنة': 'Every year',
  'نوع الزيارة': 'Visit type',
  'مثال: صيانة دورية لأنظمة التكييف': 'Example: routine air conditioning maintenance',
  'إنشاء أمر العمل': 'Create work order',
  'حذف العقد': 'Delete contract',
  'حذف المقاول': 'Delete contractor',
  'تنفيذ الاستيراد الفعلي': 'Run actual import',
  'تسجيل إنجاز الزيارة': 'Mark visit as completed',
  'حذف الزيارة الدورية': 'Delete recurring visit',
  'تعطيل المستخدم': 'Deactivate user',
  'حذف الزيارة': 'Delete visit',
  'حذف المحدد': 'Delete selected',
  'تأكيد التسليم': 'Confirm delivery',
  'سيتم نقل الزيارة إلى «منجزة». يمكنك إضافة الأعمال والمرفقات من سجل الزيارات.': 'The visit will be marked as Completed. You can add work details and attachments from the visits log.',
  'سيتم حذف الزيارة ومرفقاتها نهائياً. هل تريد المتابعة؟': 'The visit and its attachments will be permanently deleted. Continue?',
  'سيتم حذف الزيارة ومرفقاتها نهائياً.': 'The visit and its attachments will be permanently deleted.',
  'تاريخ البداية': 'Start date',
  'تاريخ النهاية': 'End date',
  'قيمة العقد': 'Contract value',
  'المتبقي على الانتهاء': 'Time to expiry',
  'نطاق الأعمال': 'Scope of work',
  'نسخة العقد والمستندات': 'Contract copy and documents',
  'لا توجد أوامر عمل مرتبطة بهذا العقد': 'No work orders linked to this contract',
  'بيانات المقاول': 'Contractor details',
  'إحصاءات': 'Statistics',
  'تنبيه التجديد': 'Renewal alert',
  'العقد ساري ضمن المدة الطبيعية.': 'The contract is active within its normal term.',

  // ---------- Daily report ----------
  'التقرير اليومي': 'Daily Report',
  'حركة أوامر العمل خلال اليوم المحدد': 'Work order activity for the selected day',
  'أوامر منشأة اليوم': 'Orders created today',
  'أوامر مسلَّمة اليوم': 'Orders delivered today',
  'أوامر مغلقة اليوم': 'Orders closed today',
  'متوسط زمن الإغلاق': 'Average closure time',
  'أوامر منشأة': 'Created orders',
  'أوامر مسلَّمة': 'Delivered orders',
  'أوامر مغلقة': 'Closed orders',
  'سابقة لم تُغلق': 'Previously open, not closed',
  'لا توجد أوامر عمل لهذه القائمة': 'No work orders in this list',

  // ---------- Activity log ----------
  'سجل النشاط': 'Activity Log',
  'تتبع كل إضافة وتعديل وحذف في النظام مع المستخدم والوقت': 'Track every addition, update and deletion with user and time',
  'حذف المحدد (': 'Delete selected (',
  'مسح السجل': 'Clear log',
  'كل المستخدمين': 'All users',
  'نوع الكيان': 'Entity type',
  'مقاول': 'Contractor',
  'مستخدم': 'User',
  'تقرير': 'Report',
  'مرفق': 'Attachment',
  'إعدادات': 'Settings',
  'الإجراء': 'Action',
  'الكيان': 'Entity',
  'تسجيل دخول': 'Signed in',
  'تسجيل خروج': 'Signed out',
  'إضافة مستخدم': 'Add user',
  'حذف زيارة مقاول': 'Delete contractor visit',
  'تغيير حالة': 'Status change',
  'تم إضافة ملاحظة جديدة': 'New note added',
  'موافقة على حذف': 'Deletion approval',
  'إضافة أمر': 'Add work order',
  'تم إضافة أمر عمل جديد': 'New work order added',
  'حذف عقد': 'Delete contract',
  'حذف أمر عمل': 'Delete work order',
  'تصدير أوامر العمل': 'Export work orders',
  'تصدير التقرير اليومي': 'Export daily report',
  'تعطيل مستخدم': 'Deactivate user',
  'تم إضافة ملاحظة': 'Note added',
  'حذف سجل النشاط': 'Delete activity record',
  'سيتم حذف هذا السجل نهائياً من سجل النشاط. هل تريد المتابعة؟': 'This record will be permanently deleted from the activity log. Continue?',
  'حذف السجلات المحددة': 'Delete selected records',
  'تم حذف السجلات المحددة.': 'Selected records deleted.',
  'مسح سجل النشاط': 'Clear activity log',
  'سيتم حذف جميع سجلات النشاط نهائياً ولا يمكن التراجع. هل تريد المتابعة؟': 'All activity records will be permanently deleted. This cannot be undone. Continue?',
  'تم مسح سجل النشاط.': 'Activity log cleared.',
  'تم حذف السجل.': 'Record deleted.',
  'بحث في الإجراءات والتفاصيل…': 'Search actions and details…',
  'تحديد الكل': 'Select all',
  'تحديد السجل': 'Select record',
  'حذف السجل': 'Delete record',
  'مغلقة - Closed': 'Closed',
  'قطع غيار - Spare Parts': 'Spare Parts',
  'تحتاج موارد - Need Request': 'Need Request',

  // ---------- Users / sites ----------
  'إدارة المستخدمين': 'User Management',
  'عقد': 'Contract',
  'إدارة حسابات المستخدمين وأدوارهم ومواقعهم.': 'Manage user accounts, roles and sites.',
  'مستخدم جديد': 'New user',
  'المواقع': 'Sites',
  'العيون · الظهران': 'Eye · Dhahran',
  'معطّل': 'Inactive',
  'مواقع المنشآت': 'Facility sites',
  'المواقع المتاحة في أوامر العمل والزيارات والفلاتر.': 'Sites available in work orders, visits and filters.',
  'إضافة موقع': 'Add site',
  'سيتم إنشاء الحساب مع صلاحيات الدور المحدد': 'The account will be created with the selected role permissions.',
  'الاسم الكامل': 'Full name',
  'اسم المستخدم (إنجليزي)': 'Username (English)',
  'حروف/أرقام إنجليزية بطول 3 أحرف على الأقل': 'English letters/numbers, at least 3 characters',
  'المسمى الوظيفي': 'Job title',
  '8 أحرف على الأقل — سيُطلب من المستخدم تغييرها عند أول دخول': 'At least 8 characters — the user will be asked to change it at first sign-in',
  'المواقع المسموحة': 'Allowed sites',
  'إنشاء الحساب': 'Create account',
  'سيظهر الموقع مباشرة في أوامر العمل والزيارات': 'The site will appear immediately in work orders and visits',
  'رمز الموقع (إنجليزي)': 'Site code (English)',
  'حروف/أرقام إنجليزية بطول 2–20 حرفاً': 'English letters/numbers, 2–20 characters',
  'مثال: Riyadh': 'Example: Riyadh',
  'الرمز': 'Code',
  'بحث بالاسم أو اسم المستخدم…': 'Search by name or username…',
  'تعطيل': 'Deactivate',
  'تفعيل': 'Activate',
  'حذف المستخدم': 'Delete user',

  // ---------- Profile ----------
  'ملفي الشخصي': 'My Profile',
  'بيانات الحساب وكلمة المرور': 'Account details and password',
  'آخر تسجيل دخول': 'Last sign-in',
  'حالة كلمة المرور': 'Password status',
  'مطلوب تغييرها': 'Change required',
  'محدّثة': 'Updated',
  'إضافة صورة': 'Add photo',
  'تغيير الصورة': 'Change photo',
  'إزالة الصورة': 'Remove photo',
  'إزالة الصورة الشخصية': 'Remove profile photo',
  'سيتم إزالة صورتك الشخصية من حسابك.': 'Your profile photo will be removed from your account.',
  'صورة شخصية بصيغة PNG أو JPG أو WebP (بحد أقصى 4 ميجابايت).': 'Profile photo in PNG, JPG or WebP format (max 4 MB).',
  'صيغة الصورة غير مدعومة (المسموح: PNG أو JPG أو WebP).': 'Unsupported image format (allowed: PNG, JPG or WebP).',
  'حجم الصورة كبير جداً.': 'The image is too large.',
  'تعذر معالجة الصورة.': 'Could not process the image.',
  'تعذر قراءة الصورة.': 'Could not read the image.',
  'لتغيير دورك أو مواقعك تواصل مع مدير النظام.': 'To change your role or sites, contact the system administrator.',
  'كلمة المرور الحالية': 'Current password',
  'كلمة المرور الجديدة': 'New password',
  '8 أحرف على الأقل': 'At least 8 characters',
  'تأكيد كلمة المرور الجديدة': 'Confirm new password',
  'حفظ كلمة المرور': 'Save password',
  'عند التغيير تُنهى جلساتك على الأجهزة الأخرى.': 'Changing your password signs you out on other devices.',
  'نصائح أمان': 'Security tips',
  'استخدم كلمة مرور فريدة لا تقل عن 8 أحرف.': 'Use a unique password of at least 8 characters.',
  'لا تشارك بيانات دخولك مع أي شخص.': 'Never share your sign-in details with anyone.',
  'سجّل الخروج عند استخدام جهاز مشترك.': 'Sign out when using a shared device.',
  'تُقفل الحساب مؤقتاً بعد محاولات دخول خاطئة متكررة.': 'The account is temporarily locked after repeated failed sign-in attempts.',
  'الجلسة': 'Session',
  'جلسة آمنة تنتهي تلقائياً عند عدم الاستخدام وفق سياسة النظام.': 'A secure session that ends automatically after inactivity, per system policy.',

  // ---------- Legacy import ----------
  'رفع ملفات CSV من Google Sheets إلى النظام — للمدير فقط.': 'Upload CSV files from Google Sheets into the system — administrators only.',
  'يُنصح بتشغيل': 'Recommended: run',
  'أولاً للتحقق من المحتوى، ثم إعادة الرفع للتنفيذ الفعلي. إعادة الرفع آمنة ولا تكرر السجلات.': 'first to verify the content, then re-upload to apply. Re-uploading is safe and will not duplicate records.',
  'لن تُحفظ الملفات؛ تُقرأ لاستخراج البيانات فقط. افحص المحتوى أولاً.': 'Files are not stored; they are read only to extract data. Review the content first.',
  'معاينة فقط': 'Preview only',
  'ألغِ التحديد ثم أعد الرفع للاستيراد الفعلي. السجلات المكررة تُتجاوز تلقائياً.': 'Clear the option and re-upload to run the actual import. Duplicate records are skipped automatically.',
  'نوع البيانات': 'Data type',
  'الوصف الإنجليزي للأوامر (اختياري)': 'English description for orders (optional)',
  'المستخدمون وكلمات المرور': 'Users and passwords',
  'ملاحظات أوامر العمل': 'Work order notes',
  'سجل التسليم والإغلاق': 'Delivery and closure log',
  'سجل التدقيق القديم': 'Legacy audit log',
  'أرشيف خام (البريك والإعدادات)': 'Raw archive (breaks and settings)',
  'اختر الملف الذي سترفعه الآن.': 'Choose the file to upload now.',
  '— اختر —': '— Select —',
  'العيون التخصصي — Eye': 'Eye Specialist — Eye',
  'الرعاية المديدة — Dhahran': 'Extended Care — Dhahran',
  'مطلوب لأوامر العمل والوصف الإنجليزي.': 'Required for work orders and the English description.',
  'اسم المصدر': 'Source name',
  'يميّز صفوف الأرشيف داخل الجدول.': 'Identifies archive rows in the table.',
  'ملف CSV': 'CSV file',
  'صدّر الشيت من Google Sheets بصيغة CSV.': 'Export the sheet from Google Sheets as CSV.',
  'معاينة فقط (بدون كتابة)': 'Preview only (no writes)',
  'بدء الاستيراد': 'Start import',
  'ملفا Eye.csv و Dhahran.csv — استورد العيون والظهران كلٌّ على حدة.': 'Eye.csv and Dhahran.csv — import each site separately.',
  'ترتيب الاستيراد الموصى به': 'Recommended import order',
  'المستخدمون': 'Users',
  'أوامر العيون': 'Eye work orders',
  'أوامر الظهران': 'Dhahran work orders',
  'سجل التدقيق': 'Audit log',
  'أرشيف البريك': 'Breaks archive',
  'لا ترفع': 'Do not upload',
  'قبل أوامر العمل. ملفات': 'before work orders. Files',
  'تُحفظ في أرشيف خام فقط لأن وحدة البريك غير موجودة في النظام الجديد بعد.': 'are stored in the raw archive only, because breaks are not yet supported in the new system.',
  'مثال: Breaks أو Set_Breaks': 'e.g., Breaks or Set_Breaks',

  // ---------- Server messages ----------
  'تم تسليم أمر العمل': 'Work order delivered',
  'تم حذف أمر العمل': 'Work order deleted',
  'تم أرشفة أمر العمل.': 'Work order archived.',
  'تمت استعادة أمر العمل.': 'Work order restored.',
  'تم حذف أمر العمل نهائياً.': 'Work order permanently deleted.',
  'تم تحديث حالة أمر العمل.': 'Work order status updated.',
  'تم إضافة الملاحظة.': 'Note added.',
  'تم رفع المرفق.': 'Attachment uploaded.',
  'تم حذف المرفق.': 'Attachment deleted.',
  'تم حفظ بيانات المقاول.': 'Contractor saved.',
  'تم حفظ العقد.': 'Contract saved.',
  'تم حفظ المستخدم.': 'User saved.',
  'تم حفظ الموقع.': 'Site saved.',
  'تم حفظ الزيارة.': 'Visit saved.',
  'تم حذف الزيارة.': 'Visit deleted.',
  // ---------- Lookups / meta ----------
  'مستشفى العيون التخصصي': 'Eye Specialist Hospital',
  'مستشفى الرعاية المديدة': 'Extended Care Hospital',
  'العيون': 'Eye',
  'الظهران': 'Dhahran',
  'مدير النظام': 'System Administrator',
  'مدير النظام (ميثاق)': 'System Administrator (Mithaq)',
  'محمي': 'Protected',
  'حساب محمي لا يمكن تعديله أو تعطيله أو حذفه': 'Protected account — cannot be edited, disabled, or deleted',
  'حجب الأقسام عن هذا المستخدم': 'Hide sections from this user',
  'ضع علامة على أي قسم تريد حجبه عن هذا المستخدم، أو «حجب الكل» لحجب جميع الأقسام.': 'Tick any section you want to hide from this user, or "Hide all" to hide every section.',
  'حجب الكل': 'Hide all',
  'فني': 'Technician',
  'موظف': 'Staff',
  'مدير النظام يرى جميع الأقسام ويملك كافة الصلاحيات.': 'The system administrator sees all sections and has full permissions.',
  'الفني يرى أوامر العمل فقط، ويستطيع إضافة مرفقات بحد أقصى 4 مرفقات لكل أمر عمل.': 'The technician sees work orders only and can add up to 4 attachments per work order.',
  'الفني يرى أوامر العمل فقط، ويمكنك تحديد عدد الصور وصلاحية الحذف له.': 'The technician sees work orders only; you can set the image limit and deletion permission for them.',
  'اختر ما يظهر للموظف وما يُسمح له به.': 'Choose what the staff member sees and what they are allowed to do.',
  'صلاحيات وإظهار أقسام الموظف': 'Staff permissions and visible sections',
  'إضافة أوامر العمل': 'Create work orders',
  'إغلاق أوامر العمل': 'Close work orders',
  'تعديل أمر العمل وإعادة فتحها': 'Edit work orders and reopen them',
  'تسليم أوامر العمل': 'Deliver work orders',
  'إظهار الرئيسية (لوحة التحكم)': 'Show Home (dashboard)',
  'إظهار المقاولات (المقاولون، العقود، الزيارات)': 'Show Contracting (contractors, contracts, visits)',
  'إظهار الإدارة والتحليلات (التقارير وسجل العمليات)': 'Show Administration & Analytics (reports and activity log)',
  'صلاحيات أوامر العمل': 'Work order permissions',
  'الصور والمرفقات على أمر العمل': 'Work order images and attachments',
  'حد الصور على أمر العمل الواحد': 'Maximum images per work order',
  'اختر عدد الصور/المرفقات المسموح بها لكل أمر عمل (من 1 إلى 50).': 'Choose how many images/attachments are allowed per work order (1 to 50).',
  'حذف الصور على أمر العمل': 'Delete images on work orders',
  'السماح للموظف بحذف الصور والمرفقات': 'Allow the staff member to delete images and attachments',
  'إذا لم يتم التحديد لا يستطيع الموظف حذف أي صورة/مرفق على أمر العمل حتى التي رفعها.': 'If not ticked, the staff member cannot delete any image/attachment on a work order, even ones they uploaded.',
  'إظهار الأقسام': 'Show sections',
  'إذا لم يتم تحديد «إظهار» يُحجب القسم عن الموظف.': 'If “Show” is not ticked, the section is hidden from the staff member.',
  'ضع علامة «صح» على كل قسم تريد إظهاره والسماح للمستخدم بدخوله — أي قسم بدون «صح» سيختفي ويُرفض الدخول إليه.': 'Tick each section you want to show and allow this user to enter — any unticked section is hidden and access is denied.',
  'تحديد الكل': 'Select all',
  '(للمدير فقط)': '(Admin only)',
  'مدير النظام يملك كافة الصلاحيات في الأقسام المحددة له.': 'The system administrator has full permissions in their allowed sections.',
  'الفني للعرض فقط في الأقسام المحددة له، ويمكنك تحديد حد الصور وصلاحية الحذف له.': 'The technician has view-only access in their allowed sections; you can set the image limit and deletion permission.',
  'اختر الأقسام المسموح للمستخدم بدخولها وما يُسمح له به.': 'Choose which sections the staff member can enter and what they are allowed to do.',
  'لا يمكن إزالة صلاحية «المستخدمون والصلاحيات» من آخر مدير يملكها.': 'Cannot remove “Users & Permissions” access from the last admin who has it.',
  'الحد الأقصى 4 مرفقات لكل أمر عمل.': 'Maximum 4 attachments per work order.',
  'بلغت الحد الأقصى للمرفقات (4).': 'Attachment limit reached (4).',
  'ليست لديك صلاحية الوصول لهذه الصفحة.': 'You do not have access to this page.',
  'بانتظار مقاول الباطن': 'Waiting for Contractor',
  'عادية': 'Normal',
  'عاجلة': 'Urgent',
  'مجدولة': 'Scheduled',
  'منجزة': 'Completed',
  'ساري': 'Active',
  'موقوف': 'Suspended',
  'كهربائي - Electrical': 'Electrical',
  'مكانيكا - Mechanical': 'Mechanical',
  'تكييف - AC': 'Air Conditioning',
  'الكترونيات - Electronics': 'Electronics',
  'سباك - Plumping': 'Plumbing',
  'نجار - Carpenty': 'Carpentry',
  'دهان - Painting': 'Painting',
  'بناء - Masonry': 'Masonry',
  'لحام - Welding': 'Welding',
  'اجهزة منزلية - Home Appliances': 'Home Appliances',
  'اخرى - Others': 'Others',

  // ---------- Misc page copy ----------
  'تعذر تحميل الصفحة': 'Unable to load the page',
  'إعادة المحاولة': 'Retry',
  'الصفحة غير موجودة': 'Page not found',
  'تأكد من الرابط أو عد إلى القائمة.': 'Check the link or return to the menu.',
  'رجوع': 'Back',
  'جارٍ تحميل الصورة…': 'Loading image…',
  'ملف مرفق': 'attachment',
  'لكل صفحة': 'Per page',
  'جارٍ تجهيز ملف التصدير…': 'Preparing export file…',
  'رقم الأمر، الوصف، المقاول، الموقع، القسم…': 'Order number, description, contractor, site, department…',
  'جارٍ ضغط الصور…': 'Compressing images…',
  'تعذر عرض الصورة. جرّب تنزيلها.': 'Unable to display the image. Try downloading it.',
};



// Department values are stored in legacy shapes ("Arabic - English" pairs, joined lists, English-only, Arabic-only aliases).
// canonicalDepartment() normalizes any shape to the plain Arabic department name(s) the user expects.
const DEPT_EN = {
  'كهرباء': 'Electrical', 'كهربائي': 'Electrical', 'مكانيكا': 'Mechanical', 'ميكانيكا': 'Mechanical',
  'تكييف': 'Air Conditioning', 'الكترونيات': 'Electronics', 'إلكترونيات': 'Electronics',
  'سباك': 'Plumbing', 'سباكة': 'Plumbing', 'نجار': 'Carpentry', 'دهان': 'Painting', 'صباغ': 'Painting',
  'بناء': 'Masonry', 'لحام': 'Welding', 'اجهزة منزلية': 'Home Appliances', 'أجهزة منزلية': 'Home Appliances',
  'اخرى': 'Others', 'أخرى': 'Others', 'غازات طبية': 'Medical Gases', 'فني سلامه': 'Safety Technician',
  'فني سلامة': 'Safety Technician', 'عزل مائي': 'Waterproofing',
};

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
  const canon = hitFirst || hitSecond || '';
  const latinSide = (t) => /[A-Za-z]/.test(t) && !/[\u0600-\u06FF]/.test(t);
  const latin = second ? (latinSide(first) ? first : latinSide(second) ? second : '') : '';
  if (canon) return { canon, known: true, latin };
  const fallback = second ? (/[\u0600-\u06FF]/.test(first) ? first : /[\u0600-\u06FF]/.test(second) ? second : latin || first) : seg;
  return { canon: fallback, known: !!second, latin };
}

/** "كهربائي - Electrical" / "Carpenty - نجار" / "AC" / comma lists → "كهرباء" / "نجار" / "تكييف". */
/** All canonical Arabic department names contained in a stored value (handles comma-joined legacy lists). */
export function canonicalDepartmentList(raw) {
  const segs = deptSegments(raw);
  if (!segs.length) return [];
  const seen = new Set();
  const out = [];
  for (const p of segs.map(parseDeptSegment)) {
    const k = deptKey(p.canon);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p.canon);
  }
  return out;
}

export const DEPT_ORDER = [
  'كهرباء', 'ميكانيكا', 'تكييف', 'إلكترونيات', 'سباكة', 'نجار', 'صباغ', 'بناء',
  'لحام', 'أجهزة منزلية', 'غازات طبية', 'عزل مائي', 'أخرى',
];

/** Build an ordered, duplicate-free canonical department list from any raw values. */
export function buildDepartmentOptions(values, { exclude = [] } = {}) {
  const skip = new Set(exclude.map((v) => deptKey(v)));
  const map = new Map();
  for (const raw of values || []) {
    for (const canon of canonicalDepartmentList(raw)) {
      const k = deptKey(canon);
      if (skip.has(k) || map.has(k)) continue;
      map.set(k, canon);
    }
  }
  const rank = new Map(DEPT_ORDER.map((d, i) => [deptKey(d), i]));
  return [...map.values()].sort((a, b) => {
    const ra = rank.has(deptKey(a)) ? rank.get(deptKey(a)) : 999;
    const rb = rank.has(deptKey(b)) ? rank.get(deptKey(b)) : 999;
    return ra !== rb ? ra - rb : a.localeCompare(b, 'ar');
  });
}

export function canonicalDepartment(raw) {
  return canonicalDepartmentList(raw).join('، ');
}

/** Display label for a stored department value in the requested language (defaults to the plain Arabic name). */
export function departmentLabel(raw, lang = 'ar') {
  const segs = deptSegments(raw);
  if (!segs.length) return '';
  const map = lang === 'en' ? DEPT_EN : lang === 'ur' ? DEPT_UR : lang === 'hi' ? DEPT_HI : null;
  const seen = new Set();
  const out = [];
  for (const p of segs.map(parseDeptSegment)) {
    const k = deptKey(p.canon);
    if (seen.has(k)) continue;
    seen.add(k);
    if (lang === 'ar') { out.push(p.canon); continue; }
    const known = map && map[p.canon];
    if (known) out.push(known);
    else if (lang === 'en') out.push(p.latin || p.canon);
    else out.push(p.canon);
  }
  return out.join(lang === 'ar' ? '، ' : ', ');
}

function deptListFor(s, lang = 'en') {
  const segs = deptSegments(s);
  if (!segs.length) return null;
  const parts = segs.map(parseDeptSegment);
  if (parts.some((p) => !p.known)) return null;
  return departmentLabel(s, lang);
}

function deptList(s) { return deptListFor(s, 'en'); }

function composeParts(s, sep, lang = 'en') {
  if (!s.includes(sep)) return null;
  const dict = lang === 'ur' ? DICT_UR : lang === 'hi' ? DICT_HI : DICT;
  const depts = lang === 'ur' ? DEPT_UR : lang === 'hi' ? DEPT_HI : DEPT_EN;
  let hit = false;
  const out = s.split(sep).map((p) => {
    const k = dict[p.trim()] || (lang !== 'en' ? DICT[p.trim()] : null) || depts[p.trim()];
    if (k) { hit = true; return k; }
    return p;
  });
  return hit ? out.join(sep) : null;
}

// "Site · Arabic - English department" cells.
function siteDeptFor(s, lang) {
  const m = /^(.+?) · (.+)$/.exec(s);
  if (!m) return null;
  const dict = lang === 'ur' ? DICT_UR : lang === 'hi' ? DICT_HI : DICT;
  const site = dict[m[1].trim()] || null;
  const dept = deptListFor(m[2], lang);
  if (!site || !dept) return null;
  return `${site} · ${dept}`;
}

const TAILS = {
  en: { delivered: 'Work order delivered', closed: 'Closed via status change', to: 'Delivered to', dept: 'Department' },
  ur: { delivered: 'ورک آرڈر حوالے کیا گیا', closed: 'حیثیت تبدیل کر کے بند کیا گیا', to: 'حوالے کیا گیا', dept: 'شعبہ' },
  hi: { delivered: 'वर्क ऑर्डर डिलीवर किया गया', closed: 'स्थिति बदलकर बंद किया गया', to: 'डिलीवर किया गया', dept: 'विभाग' },
};

function deliveredDetailRawFor(s, lang) {
  const m = /^(.+) — سُلِّم إلى: (.+) — (تسليم أمر العمل|تم الإغلاق عبر تغيير حالة أمر العمل)$/.exec(s);
  if (!m) return null;
  const t = TAILS[lang] || TAILS.en;
  const dept = deptListFor(m[1], lang) || m[1];
  const tail = m[3] === 'تسليم أمر العمل' ? t.delivered : t.closed;
  return `${dept} — ${t.to}: ${m[2]} — ${tail}`;
}

function deliveredDetailFor(s, lang) {
  const m = /^القسم: (.+) — سُلِّم إلى: (.+) — (تم الإغلاق عبر تغيير حالة أمر العمل|تسليم أمر العمل)$/.exec(s);
  if (!m) return null;
  const t = TAILS[lang] || TAILS.en;
  const dept = deptListFor(m[1], lang) || m[1];
  const tail = m[3] === 'تسليم أمر العمل' ? t.delivered : t.closed;
  return `${t.dept}: ${dept} — ${t.to}: ${m[2]} — ${tail}`;
}

function dictEntry(k, lang) {
  if (lang === 'ur') return DICT_UR[k] || DICT[k];
  if (lang === 'hi') return DICT_HI[k] || DICT[k];
  return DICT[k];
}

function dictNum(s, lang) {
  const m = /^(.+): ([\d,]+)$/.exec(s);
  const d = dictEntry(m[1], lang);
  return d ? `${d}: ${m[2]}` : null;
}

function dictColon(s, lang) {
  const m = /^(.+):$/.exec(s);
  const d = dictEntry(m[1], lang);
  return d ? `${d}:` : null;
}

// Dynamic strings: numbers/names embedded in rendered text.
export const PATTERNS = [
  { re: /^مرحباً (.+)\.$/, en: 'Welcome, $1.', ur: 'خوش آمدید، $1۔', hi: 'स्वागत है, $1।' },
  { re: /^الحد الأقصى لمرفقات أمر العمل (\d+) مرفقات\.$/, en: 'Maximum $1 attachments per work order.', ur: 'ورک آرڈر کے لیے زیادہ سے زیادہ $1 اٹیچمنٹس۔', hi: 'वर्क ऑर्डर में अधिकतम $1 अटैचमेंट।' },
  { re: /^الحد الأقصى لمرفقات أمر العمل (\d+) مرفقات\. يمكنك إضافة (\d+) ملف فقط\.$/, en: 'Maximum $1 attachments per work order. You can add $2 more file(s).', ur: 'ورک آرڈر کے لیے زیادہ سے زیادہ $1 اٹیچمنٹس۔ آپ صرف $2 فائل مزید شامل کر سکتے ہیں۔', hi: 'वर्क ऑर्डर के लिए अधिकतम $1 अटैचमेंट। आप केवल $2 फ़ाइलें और जोड़ सकते हैं।' },
  { re: /^جارٍ رفع (\S+) ملف…$/, en: 'Uploading $1 file(s)…', ur: '$1 فائل اپ لوڈ ہو رہی ہے…', hi: '$1 फ़ाइल अपलोड हो रही है…' },
  { re: /^جارٍ رفع (\S+) ملفات…$/, en: 'Uploading $1 files…', ur: '$1 فائلیں اپ لوڈ ہو رہی ہیں…', hi: '$1 फ़ाइलें अपलोड हो रही हैं…' },
  { re: /^سيتم حذف الملف «(.+)» نهائياً\. هل تريد المتابعة؟$/, en: 'The file “$1” will be permanently deleted. Continue?', ur: 'فائل «$1» مستقل طور پر حذف ہو جائے گی۔ کیا آپ جاری رکھنا چاہتے ہیں؟', hi: 'फ़ाइल “$1” स्थायी रूप से हटा दी जाएगी। क्या आप जारी रखना चाहते हैं?' },
  { re: /^تعذر إتمام العملية \((\d+)\)\.$/, en: 'The operation could not be completed ($1).', ur: 'کارروائی مکمل نہیں ہو سکی ($1)۔', hi: 'कार्रवाई पूरी नहीं हो सकी ($1)।' },
  { re: /^قبل (.+) دقيقة$/, en: '$1 minutes ago', ur: '$1 منٹ پہلے', hi: '$1 मिनट पहले' },
  { re: /^قبل (.+) ساعة$/, en: '$1 hours ago', ur: '$1 گھنٹے پہلے', hi: '$1 घंटे पहले' },
  { re: /^قبل (.+) يوم$/, en: '$1 days ago', ur: '$1 دن پہلے', hi: '$1 दिन पहले' },
  { re: /^قبل (.+) شهر$/, en: '$1 months ago', ur: '$1 ماہ پہلے', hi: '$1 महीने पहले' },
  { re: /^كل (\S+) أشهر$/, en: 'Every $1 months', ur: 'ہر $1 ماہ', hi: 'हर $1 महीने' },
  { re: /^([\d,]+) من ([\d,]+)$/, en: '$1 of $2', ur: '$1 از $2', hi: '$2 में से $1' },
  { re: /^عقد (#?[A-Za-z0-9][A-Za-z0-9/_.-]*)$/, en: 'Contract $1', ur: 'معاہدہ $1', hi: 'अनुबंध $1' },
  { re: /^العقد #(.+)$/, en: 'Contract #$1', ur: 'معاہدہ #$1', hi: 'अनुबंध #$1' },
  { re: /^الموقع: (.+)$/, en: 'Site: $1', ur: 'سائٹ: $1', hi: 'स्थान: $1' },
  { test: (s) => s.startsWith('القسم: ') && s.includes(' — سُلِّم إلى: '), en: (s) => deliveredDetailFor(s, 'en'), ur: (s) => deliveredDetailFor(s, 'ur'), hi: (s) => deliveredDetailFor(s, 'hi') },
  { test: (s) => s.includes(' — سُلِّم إلى: ') && / — (تسليم أمر العمل|تم الإغلاق عبر تغيير حالة أمر العمل)$/.test(s), en: (s) => deliveredDetailRawFor(s, 'en'), ur: (s) => deliveredDetailRawFor(s, 'ur'), hi: (s) => deliveredDetailRawFor(s, 'hi') },
  // Audit details like "WO-12 — سباك": translate the department part only.
  {
    test: (s) => s.includes(' — ') && deptListFor(s.slice(s.lastIndexOf(' — ') + 3), 'en') !== null,
    en: (s) => { const i = s.lastIndexOf(' — '); return `${s.slice(0, i)} — ${deptListFor(s.slice(i + 3), 'en')}`; },
    ur: (s) => { const i = s.lastIndexOf(' — '); return `${s.slice(0, i)} — ${deptListFor(s.slice(i + 3), 'ur')}`; },
    hi: (s) => { const i = s.lastIndexOf(' — '); return `${s.slice(0, i)} — ${deptListFor(s.slice(i + 3), 'hi')}`; },
  },
  { test: (s) => s.startsWith('القسم: '), en: (s) => { const v = s.slice(7); return `Department: ${deptListFor(v, 'en') || v}`; }, ur: (s) => { const v = s.slice(7); return `شعبہ: ${deptListFor(v, 'ur') || v}`; }, hi: (s) => { const v = s.slice(7); return `विभाग: ${deptListFor(v, 'hi') || v}`; } },
  { re: /^المقاول: (.+)$/, en: 'Contractor: $1', ur: 'کنٹریکٹر: $1', hi: 'ठेकेदार: $1' },
  { re: /^من: (.+)$/, en: 'From: $1', ur: 'از: $1', hi: 'से: $1' },
  { re: /^إلى: (.+)$/, en: 'To: $1', ur: 'تا: $1', hi: 'तक: $1' },
  { re: /^عرض (\S+) من (\S+)$/, en: 'Showing $1 of $2', ur: '$2 میں سے $1 دکھائے جا رہے ہیں', hi: '$2 में से $1 दिखाए जा रहे हैं' },
  { re: /^أهلاً، (.+)$/, en: 'Hello, $1', ur: 'سلام، $1', hi: 'नमस्ते, $1' },
  { re: /^أُضيف (.+)$/, en: 'Added $1', ur: '$1 شامل کیا گیا', hi: '$1 जोड़ा गया' },
  { re: /^آخر زيارة: (.+)$/, en: 'Last visit: $1', ur: 'آخری وزٹ: $1', hi: 'अंतिम विज़िट: $1' },
  { re: /^حتى (.+)$/, en: 'Until $1', ur: '$1 تک', hi: '$1 तक' },
  { re: /^الحالة الحالية: (.+)$/, en: 'Current status: $1', ur: 'موجودہ حیثیت: $1', hi: 'वर्तमान स्थिति: $1' },
  { re: /^الحالة الجديدة: (.+)$/, en: 'New status: $1', ur: 'نئی حیثیت: $1', hi: 'नई स्थिति: $1' },
  { re: /^تحديث بيانات الأمر رقم (.+)$/, en: 'Update work order $1', ur: 'ورک آرڈر $1 کی تفصیلات اپ ڈیٹ کریں', hi: 'वर्क ऑर्डर $1 अपडेट करें' },
  { re: /^سيتم حذف الأمر رقم (.+) وجميع سجله ومرفقاته نهائياً\. لا يمكن التراجع\.$/, en: 'Work order $1, its history and attachments will be permanently deleted. This cannot be undone.', ur: 'ورک آرڈر $1، اس کا تمام ریکارڈ اور اٹیچمنٹس مستقل طور پر حذف ہو جائیں گے۔ واپسی ممکن نہیں۔', hi: 'वर्क ऑर्डर $1, उसका पूरा इतिहास और अटैचमेंट स्थायी रूप से हटा दिए जाएंगे। इसे वापस नहीं लाया जा सकता।' },
  { re: /^تم التوليد: (.+) · التاريخ: (.+)$/, en: 'Generated: $1 · Date: $2', ur: 'تخلیق: $1 · تاریخ: $2', hi: 'तैयार किया गया: $1 · दिनांक: $2' },
  { re: /^(\S+) متأخر$/, en: '$1 overdue', ur: '$1 متاخر', hi: '$1 विलंबित' },
  { re: /^(\S+) سجل$/, en: '$1 record(s)', ur: '$1 ریکارڈ', hi: '$1 रिकॉर्ड' },
  { re: /^(.+) ملف مرفق$/, en: '$1 attachment(s)', ur: '$1 اٹیچمنٹ', hi: '$1 अटैचमेंट' },
  { re: /^(\S+) يوم$/, en: '$1 day(s)', ur: '$1 دن', hi: '$1 दिन' },
  { re: /^مقاول #(.+)$/, en: 'Contractor #$1', ur: 'کنٹریکٹر #$1', hi: 'ठेकेदार #$1' },
  { re: /^حذف (\S+) سجل$/, en: 'Deleted $1 record(s)', ur: '$1 ریکارڈ حذف کیا گیا', hi: '$1 रिकॉर्ड हटाए गए' },
  { re: /^سجل #(.+)$/, en: 'Record #$1', ur: 'ریکارڈ #$1', hi: 'रिकॉर्ड #$1' },
  { re: /^(.+) \(إعادة تعيين كلمة المرور\)$/, en: '$1 (password reset)', ur: '$1 (پاس ورڈ ری سیٹ)', hi: '$1 (पासवर्ड रीसेट)' },
  { re: /^تمت الموافقة على حذف أمر بناءً على طلب من (.+)$/, en: 'Deletion approved at the request of $1', ur: '$1 کی درخواست پر حذف کی منظوری دی گئی', hi: '$1 के अनुरोध पर हटाने को मंज़ूरी दी गई' },
  { re: /^استحقاق: (.+)$/, en: 'Due: $1', ur: 'مقررہ: $1', hi: 'नियत तिथि: $1' },
  { re: /^المستخدم: (.+)$/, en: 'User: $1', ur: 'صارف: $1', hi: 'उपयोगकर्ता: $1' },
  { re: /^النوع: (.+)$/, en: 'Type: $1', ur: 'قسم: $1', hi: 'प्रकार: $1' },
  { re: /^من (\d{4}-\d{2}-\d{2})$/, en: 'From $1', ur: 'از $1', hi: '$1 से' },
  { re: /^إلى (\d{4}-\d{2}-\d{2})$/, en: 'To $1', ur: 'تا $1', hi: '$1 तक' },
  { re: /^بحث: (.+)$/, en: 'Search: $1', ur: 'تلاش: $1', hi: 'खोज: $1' },
  { re: /^سيتم حذف (\S+) سجل نهائياً من سجل النشاط\. هل تريد المتابعة؟$/, en: '$1 record(s) will be permanently deleted from the activity log. Continue?', ur: '$1 ریکارڈ سرگرمی لاگ سے مستقل طور پر حذف ہو جائے گا۔ کیا آپ جاری رکھنا چاہتے ہیں؟', hi: '$1 रिकॉर्ड गतिविधि लॉग से स्थायी रूप से हटा दिए जाएंगे। क्या आप जारी रखना चाहते हैं?' },
  { re: /^سيتم حذف العقد «(.+)» وكل مستنداته نهائياً\. لا يمكن حذف عقد مرتبط بأوامر عمل\.$/, en: 'Contract “$1” and all its documents will be permanently deleted. A contract linked to work orders cannot be deleted.', ur: 'معاہدہ «$1» اور اس کی تمام دستاویزات مستقل طور پر حذف ہو جائیں گی۔ ورک آرڈرز سے منسلک معاہدہ حذف نہیں کیا جا سکتا۔', hi: 'अनुबंध “$1” और उसके सभी दस्तावेज़ स्थायी रूप से हटा दिए जाएंगे। वर्क ऑर्डर से जुड़ा अनुबंध हटाया नहीं जा सकता।' },
  { re: /^سيتم حذف العقد «(.+)» ومرفقاته نهائياً\. لا يمكن حذف عقد مرتبط بأوامر عمل — يمكنك أرشفته بدلاً من ذلك\.$/, en: 'Contract “$1” and its attachments will be permanently deleted. A contract linked to work orders cannot be deleted — you can archive it instead.', ur: 'معاہدہ «$1» اور اس کے اٹیچمنٹس مستقل طور پر حذف ہو جائیں گے۔ ورک آرڈرز سے منسلک معاہدہ حذف نہیں کیا جا سکتا — اس کے بجائے آپ اسے آرکائیو کر سکتے ہیں۔', hi: 'अनुबंध “$1” और उसके अटैचमेंट स्थायी रूप से हटा दिए जाएंगे। वर्क ऑर्डर से जुड़ा अनुबंध हटाया नहीं जा सकता — आप इसके बदले उसे आर्काइव कर सकते हैं।' },
  { re: /^سيتم حذف ملف «(.+)» نهائياً\. لا يمكن الحذف إذا كان مرتبطاً بعقود أو زيارات أو أوامر عمل — يمكنك أرشفته بدلاً من ذلك\.$/, en: 'The file “$1” will be permanently deleted. It cannot be deleted if linked to contracts, visits or work orders — you can archive it instead.', ur: 'فائل «$1» مستقل طور پر حذف ہو جائے گی۔ اگر یہ معاہدوں، وزٹس یا ورک آرڈرز سے منسلک ہو تو حذف نہیں کی جا سکتی — اس کے بجائے آپ اسے آرکائیو کر سکتے ہیں۔', hi: 'फ़ाइल “$1” स्थायी रूप से हटा दी जाएगी। यदि यह अनुबंधों, विज़िट या वर्क ऑर्डर से जुड़ी है तो हटाई नहीं जा सकती — आप इसके बदले उसे आर्काइव कर सकते हैं।' },
  { re: /^سيتم إدخال بيانات «(.+)» في قاعدة البيانات\. المكرر سيُتجاوز تلقائياً\. هل تريد المتابعة؟$/, en: 'Data for “$1” will be imported. Duplicate records are skipped automatically. Continue?', ur: '«$1» کا ڈیٹا ڈیٹا بیس میں درج کیا جائے گا۔ مکرر ریکارڈز خودکار طور پر نظر انداز ہوں گے۔ کیا آپ جاری رکھنا چاہتے ہیں؟', hi: '“$1” का डेटा डेटाबेस में आयात किया जाएगा। डुप्लिकेट रिकॉर्ड अपने आप छोड़ दिए जाएंगे। क्या आप जारी रखना चाहते हैं?' },
  { re: /^سيتم حذف جدول «(.+)» نهائياً\.$/, en: 'The schedule for “$1” will be permanently deleted.', ur: '«$1» کا شیڈول مستقل طور پر حذف ہو جائے گا۔', hi: '“$1” का शेड्यूल स्थायी रूप से हटा दिया जाएगा।' },
  { re: /^سيتم تعطيل حساب «(.+)» وإنهاء جلساته الحالية\.$/, en: 'The account “$1” will be deactivated and its active sessions ended.', ur: 'اکاؤنٹ «$1» غیر فعال کر دیا جائے گا اور اس کے موجودہ سیشن ختم ہو جائیں گے۔', hi: 'खाता “$1” निष्क्रिय कर दिया जाएगा और उसके सक्रिय सत्र समाप्त कर दिए जाएंगे।' },
  { re: /^سيتم حذف المستخدم «(.+)» نهائياً ولا يمكن التراجع\.$/, en: 'The user “$1” will be permanently deleted. This cannot be undone.', ur: 'صارف «$1» مستقل طور پر حذف ہو جائے گا اور اسے واپس نہیں لایا جا سکتا۔', hi: 'उपयोगकर्ता “$1” स्थायी रूप से हटा दिया जाएगा। इसे वापस नहीं लाया जा सकता।' },
  { test: (s) => /^(.+): [\d,]+$/.test(s) && !!DICT[/^(.+): [\d,]+$/.exec(s)[1]], en: (s) => dictNum(s, 'en'), ur: (s) => dictNum(s, 'ur'), hi: (s) => dictNum(s, 'hi') },
  { test: (s) => /^(.+):$/.test(s) && !!DICT[/^(.+):$/.exec(s)[1]], en: (s) => dictColon(s, 'en'), ur: (s) => dictColon(s, 'ur'), hi: (s) => dictColon(s, 'hi') },
  { re: /^(.+) · أمر #(.+)$/, en: '$1 · Order #$2', ur: '$1 · آرڈر #$2', hi: '$1 · ऑर्डर #$2' },
  { test: (s) => s.includes(' · ') && s.includes(' - '), en: (s) => siteDeptFor(s, 'en'), ur: (s) => siteDeptFor(s, 'ur'), hi: (s) => siteDeptFor(s, 'hi') },
  { test: (s) => s.includes(' · '), en: (s) => composeParts(s, ' · ', 'en'), ur: (s) => composeParts(s, ' · ', 'ur'), hi: (s) => composeParts(s, ' · ', 'hi') },
  { test: (s) => deptList(s) !== null, en: deptList, ur: (s) => deptListFor(s, 'ur'), hi: (s) => deptListFor(s, 'hi') },
];
