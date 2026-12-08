import { uploadLegacyImport } from '../api.js';
import { esc, icon } from '../utils.js';
import {
  viewHeader, field, errorToast, toast, setLoading, confirmDialog,
} from '../ui.js';

const TYPES = [
  {
    key: 'orders', label: 'أوامر العمل', site: true,
    hint: 'ملفا Eye.csv و Dhahran.csv — استورد العيون والظهران كلٌّ على حدة.',
  },
  {
    key: 'english', label: 'الوصف الإنجليزي للأوامر (اختياري)', site: true,
    hint: 'يملأ description_en فقط للأوامر التي لا تحتوي وصفاً إنجليزياً. استورد بعد أوامر العمل.',
  },
  { key: 'users', label: 'المستخدمون وكلمات المرور', hint: 'تُهشَّر كلمات المرور ولا تُحفظ كنص صريح، ويُطلب تغييرها عند أول دخول.' },
  { key: 'notes', label: 'ملاحظات أوامر العمل', hint: 'يُحدَّد الموقع من عمود «الصفحة» داخل الملف.' },
  { key: 'history', label: 'سجل التسليم والإغلاق', hint: 'يُربط بالأوامر ويستكمل تواريخ التسليم/الإغلاق.' },
  { key: 'audit', label: 'سجل التدقيق القديم', hint: 'يُحفظ في سجل العمليات للرجوع إليه.' },
  {
    key: 'archive', label: 'أرشيف خام (البريك والإعدادات)', source: true,
    hint: 'يحفظ الصفوف كما هي في جدول أرشيف خاص دون ربطها بوحدات الواجهة.',
  },
];

const ORDER = [
  ['المستخدمون', 'SRACO - Users.csv'],
  ['أوامر العيون', 'SRACO - Eye.csv — الموقع: Eye'],
  ['أوامر الظهران', 'SRACO - Dhahran.csv — الموقع: Dhahran'],
  ['الوصف الإنجليزي', 'SRACO - Eye_English.csv (Eye) ثم Dhahran_English.csv (Dhahran)'],
  ['الملاحظات', 'SRACO - Notes.csv'],
  ['سجل التسليم والإغلاق', 'SRACO - WorkOrderHistory.csv'],
  ['سجل التدقيق', 'SRACO - AuditLog.csv'],
  ['أرشيف البريك', 'SRACO - Breaks.csv ثم Set_Breaks.csv (اسم مصدر مختلف لكل ملف)'],
];

export async function render(el) {
  el.innerHTML = `
    ${viewHeader({
      title: 'استيراد البيانات القديمة',
      sub: 'رفع تصديرات Google Sheets (CSV) إلى قاعدة البيانات الحالية — للمدير فقط',
    })}

    <div class="alert alert-info" style="margin-bottom:14px">
      ${icon('alert')}
      <div>
        الملفات تُقرأ في الذاكرة ولا تُخزَّن على الخادم. جرّب دائماً <b>معاينة فقط</b> أولاً،
        ثم أعد الرفع بعد إلغاء التحديد للتنفيذ الفعلي. إعادة الرفع آمنة: المكرر يُتجاوز.
      </div>
    </div>

    <section class="panel">
      <div class="form-grid">
        ${field('نوع البيانات', `<select id="li-type">
          ${TYPES.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join('')}
        </select>`, { hint: 'اختر الملف الذي سترفعه الآن.' })}

        <div id="li-site-wrap">
          ${field('الموقع', `<select id="li-site">
            <option value="">— اختر —</option>
            <option value="Eye">العيون التخصصي — Eye</option>
            <option value="Dhahran">الرعاية المديدة — Dhahran</option>
          </select>`, { hint: 'مطلوب لأوامر العمل والوصف الإنجليزي.' })}
        </div>

        <div id="li-source-wrap" class="hidden">
          ${field('اسم المصدر', `<input type="text" id="li-source" placeholder="مثال: Breaks أو Set_Breaks" maxlength="200">`, { hint: 'يميّز صفوف الأرشيف داخل الجدول.' })}
        </div>

        ${field('ملف CSV', `<input type="file" id="li-file" accept=".csv,text/csv" style="width:100%">`, { span: true, hint: 'صدّر الشيت من Google Sheets بصيغة CSV.' })}
      </div>

      <div class="flex-center gap-3 mt-3" style="flex-wrap:wrap">
        <label class="checkbox"><input type="checkbox" id="li-dry" checked> معاينة فقط (بدون كتابة)</label>
        <button type="button" class="btn btn-primary" id="li-run">${icon('upload')} بدء الاستيراد</button>
        <span class="fs-12 text-muted" id="li-type-hint"></span>
      </div>
    </section>

    <div id="li-result" class="mt-3"></div>

    <section class="panel mt-3">
      <h3 style="margin:0 0 8px">ترتيب الاستيراد الموصى به</h3>
      <ol class="fs-13 text-muted" style="margin:0;padding-inline-start:20px;line-height:2">
        ${ORDER.map(([name, file]) => `<li><b>${esc(name)}</b> — <code>${esc(file)}</code></li>`).join('')}
      </ol>
      <div class="fs-12 text-muted mt-2">
        لا ترفع <code>*_English</code> قبل أوامر العمل. ملفات <code>Breaks</code> تُحفظ في أرشيف خام فقط
        لأن وحدة البريك غير موجودة في النظام الجديد بعد.
      </div>
    </section>`;

  const typeSel = el.querySelector('#li-type');
  const siteWrap = el.querySelector('#li-site-wrap');
  const siteSel = el.querySelector('#li-site');
  const sourceWrap = el.querySelector('#li-source-wrap');
  const sourceInput = el.querySelector('#li-source');
  const fileInput = el.querySelector('#li-file');
  const dryInput = el.querySelector('#li-dry');
  const runBtn = el.querySelector('#li-run');
  const hint = el.querySelector('#li-type-hint');
  const result = el.querySelector('#li-result');

  function currentType() { return TYPES.find((t) => t.key === typeSel.value) || TYPES[0]; }

  function sync() {
    const t = currentType();
    siteWrap.classList.toggle('hidden', !t.site);
    sourceWrap.classList.toggle('hidden', !t.source);
    hint.textContent = t.hint || '';
  }
  typeSel.addEventListener('change', sync);
  sync();

  runBtn.addEventListener('click', async () => {
    const t = currentType();
    const file = fileInput.files && fileInput.files[0];
    if (!file) { toast('اختر ملف CSV أولاً.', 'error'); return; }
    if (!/\.csv$/i.test(file.name)) { toast('الملف يجب أن يكون بصيغة CSV.', 'error'); return; }
    if (t.site && !siteSel.value) { toast('اختر الموقع لهذا النوع.', 'error'); return; }
    if (t.source && !sourceInput.value.trim()) { toast('اكتب اسم المصدر للأرشيف.', 'error'); return; }

    const dryRun = dryInput.checked;
    if (!dryRun) {
      const ok = await confirmDialog({
        title: 'تنفيذ الاستيراد الفعلي',
        message: `سيتم إدخال بيانات «${t.label}» في قاعدة البيانات. المكرر سيُتجاوز تلقائياً. هل تريد المتابعة؟`,
        confirmText: 'نعم، استورد',
      });
      if (!ok) return;
    }

    const fd = new FormData();
    fd.append('type', t.key);
    fd.append('site', siteSel.value || '');
    fd.append('source', sourceInput.value.trim());
    fd.append('dryRun', dryRun ? '1' : '0');
    fd.append('file', file, file.name);

    setLoading(runBtn, true);
    try {
      const res = await uploadLegacyImport(fd);
      const tone = dryRun ? 'alert-info' : 'alert-success';
      result.innerHTML = `
        <div class="alert ${tone}">
          ${icon(dryRun ? 'search' : 'check-circle')}
          <div>
            <b>${dryRun ? 'معاينة فقط' : 'تم الاستيراد'}</b> — ${esc(t.label)}
            ${res.site ? ` · ${esc(res.site)}` : ''}<br>
            إجمالي الصفوف: <b>${res.total}</b> ·
            مضاف: <b>${res.inserted || 0}</b> ·
            محدث: <b>${res.updated || 0}</b> ·
            متجاوز: <b>${res.skipped || 0}</b>
            ${dryRun ? '<br><span class="fs-12">لم تُكتب أي بيانات. ألغِ تحديد «معاينة فقط» ثم أعد الرفع للتنفيذ.</span>' : ''}
          </div>
        </div>`;
      toast(dryRun ? 'اكتملت المعاينة بدون كتابة.' : 'تم الاستيراد بنجاح.', 'success');
    } catch (err) {
      errorToast(err);
    } finally {
      setLoading(runBtn, false);
    }
  });
}
