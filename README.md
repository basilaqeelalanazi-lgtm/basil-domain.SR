# basil-domain.SR — نظام إدارة الصيانة وأوامر العمل

نظام إدارة أوامر العمل والصيانة ومقاولي الباطن والعقود والزيارات — Node.js 24.
يعمل محلياً على SQLite، وفي الإنتاج على PostgreSQL (Supabase) مع ملفات المقاولين في Google Drive.

## التشغيل السريع

```bash
npm start
```

ثم افتح: http://127.0.0.1:3000

- المستخدم الافتراضي: `admin`
- كلمة المرور: `Admin@12345` (غيّرها فور أول دخول)

قاعدة البيانات ومجلد المرفقات يُنشآن تلقائياً داخل `data/` (غير مرفوع إلى Git).

## التشغيل على Codespaces

1. من صفحة المستودع: **Code → Codespaces → Create codespace on main**
2. يبدأ التطبيق تلقائياً (`.devcontainer`) ويظهر رابط معاينة للمنفذ 3000
3. سجّل الدخول بالبيانات أعلاه

## الأوامر

| الأمر | الوظيفة |
|---|---|
| `npm start` | تشغيل الخادم |
| `npm run dev` | تشغيل مع إعادة التحميل التلقائي |
| `npm run migrate` | تطبيق ترحيلات قاعدة البيانات |
| `npm run seed` | تهيئة البيانات الأساسية |
| `npm test` | اختبارات API |
| `npm run seed:perf` | توليد 30 ألف أمر مغلق وقياس الأداء في `data-perf/` |
| `npm run import:legacy -- <file.csv> --type=workorders --site=eye` | استيراد بيانات Google Sheets القديمة |
| `npm run backup` | نسخة احتياطية متسقة إلى `backups/` |

## Docker

```bash
docker build -t sraco .
docker run -p 3000:3000 -v sraco-data:/app/data sraco
```

## النشر: Render Free + Supabase + Google Drive

- **قاعدة البيانات:** مشروع Supabase مجاني (PostgreSQL). انسخ Connection string (URI) من
  `Project Settings → Database` وضعه في متغير `DATABASE_URL`.
- **الملفات:** مجلد Google Drive جذري يحتوي مجلداً لكل مقاول باطن. أنشئ Service Account في
  Google Cloud وفعّل Drive API، وشارك المجلد مع بريد الحساب (قراءة فقط)، ثم ضع:
  `GOOGLE_SA_JSON` (محتوى ملف المفتاح) و `GOOGLE_DRIVE_FOLDER_ID` (معرّف المجلد).
- **الاستضافة:** Render بخطة Free عبر `render.yaml` (بلا قرص دائم — المرفقات داخل قاعدة البيانات).
- **نسخ MASTER DATA:** تُحفظ النسخ في مجلد Google Drive منفصل عن مرفقات المقاولين.
  أضف `GOOGLE_DRIVE_HR_MASTER_FOLDER_ID` بمعرّف مجلد HR مخصص، مع إعداد اعتماد Google Drive
  الموجود (`GOOGLE_OAUTH_JSON` أو متغيرات OAuth، أو `GOOGLE_SA_JSON`/`GOOGLE_SA_FILE`).
  لا يُعاد استخدام مجلد المرفقات الافتراضي. امنح حساب/مستخدم Drive صلاحية الكتابة المطلوبة
  على هذا المجلد فقط، واحتفظ بمشاركة المجلد مقيدة لمصرحي SRACO؛ يتطلب تخزين كل نسخة رفع الملف
  بنجاح. لا تضع مفاتيح الخدمة في Git. لا تُرفع النسخ السابقة تلقائيًا عند الإعداد.

خطوات Render:
1. [dashboard.render.com](https://dashboard.render.com) ← **New +** ← **Blueprint** ← اختر المستودع.
2. أدخل `DATABASE_URL` و `ADMIN_PASSWORD`. عند تفعيل Drive، أضف أسرار اعتماد Drive
   ومعرّفات المجلدات المناسبة، ومنها `GOOGLE_DRIVE_HR_MASTER_FOLDER_ID` لمجلد HR المنفصل،
   ثم **Apply**.
3. الرابط النهائي: `https://mithaq-plateform.onrender.com`.
4. أضف Ping كل 10 دقائق على `/api/health` من [cron-job.org](https://cron-job.org) لمنع
   السكون البطيء (cold start) ولإبقاء مشروع Supabase نشطاً.
5. عند أول دخول: `admin` + `ADMIN_PASSWORD`، ثم استورد ملفات Google Sheets القديمة من صفحة
   «استيراد البيانات» داخل النظام.

## ملاحظات

- لا ترفع مجلد `data/` أو `backups/` أو `data-perf/` إلى المستودع (مستثناة في `.gitignore`).
- اختبارات GitHub Actions تعمل تلقائياً عند كل push إلى `main`.
