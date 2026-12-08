# basil-domain.SR — نظام إدارة الصيانة وأوامر العمل

نظام إدارة أوامر العمل والصيانة ومقاولي الباطن والعقود والزيارات — Node.js 24 + SQLite بدون أي مكتبات خارجية.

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

## النشر على Render (رابط عام دائم)

المستودع يحتوي `render.yaml` جاهزاً (Node 24 + قرص دائم 1GB لقاعدة SQLite والمرفقات):

1. ادخل إلى [dashboard.render.com](https://dashboard.render.com) وسجّل بحساب GitHub.
2. **New +** ← **Blueprint** ← اختر مستودع `basil-domain.SR` ووافق على صلاحية الوصول.
3. Render يقرأ `render.yaml` تلقائياً؛ أدخل قيمة **ADMIN_PASSWORD** (كلمة مرور المدير الأولى) ثم **Apply**.
4. بعد اكتمال البناء يصبح الرابط جاهزاً بالشكل: `https://sraco-maintenance.onrender.com`.

ملاحظات:
- البيانات تُحفظ في القرص `/var/data` وتبقى بين عمليات إعادة النشر وإعادة التشغيل.
- القرص الدائم يتطلب خطة **Starter** أو أعلى (الخطة المجانية تفقد البيانات).
- كل push إلى `main` يعيد النشر تلقائياً (`autoDeploy`).
- عند أول دخول سيُطلب تغيير كلمة المرور.
- إن فشل البناء بسبب إصدار Node، غيّر `NODE_VERSION` في `render.yaml` إلى `22.13.1` ثم أعد الرفع.

## ملاحظات

- لا ترفع مجلد `data/` أو `backups/` أو `data-perf/` إلى المستودع (مستثناة في `.gitignore`).
- اختبارات GitHub Actions تعمل تلقائياً عند كل push إلى `main`.
