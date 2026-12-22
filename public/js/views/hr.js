import { api } from '../api.js';
import { uploadHrMaster } from '../api.js';
import { state } from '../state.js';
import { esc, icon, fmtDate, fmtDateTime, fmtNum } from '../utils.js';
import { viewHeader, modal, toast, errorToast, field, emptyState } from '../ui.js';

const TABS = [
  ['dashboard','لوحة تحكم الموارد البشرية'],
  ['employees','بيانات الموظفين'],
  ['master','MASTER DATA'],
  ['files','ملفات الموظفين'],
  ['warnings','الإنذارات'],
  ['leaves','الإجازات'],
  ['oracle','متابعة Oracle'],
  ['contracts','العقود'],
  ['archive','الأرشيف'],
  ['reports','التقارير'],
  ['templates','النماذج والقوالب'],
  ['audit','سجل العمليات'],
];

function projectSelector(projects, selected) {
  return `
    <div class="field" style="min-width:260px">
      <label>المشاريع المصرح بها</label>
      <select class="input" id="hr-projects" multiple size="3">
        ${projects.map((p) => `<option value="${esc(p.projectNumber)}" ${selected.includes(p.projectNumber) ? 'selected' : ''}>${esc(p.projectName)} — ${esc(p.projectNumber)}</option>`).join('')}
      </select>
      <div class="hint">يمكن تحديد مشروع واحد أو عدة مشاريع.</div>
    </div>`;
}

export async function render(el) {
  let projects = [];
  let selected = [];
  let activeTab = 'dashboard';

  el.innerHTML = `${viewHeader({
    title: 'الموارد البشرية',
    sub: 'إدارة الموظفين والملفات والمعاملات والعقود',
    actions: `<span class="badge badge-amber">HR</span>`,
  })}
  <section class="panel mb-3"><div id="hr-project-box" class="form-grid" style="align-items:end"></div></section>
  <div class="tabs" id="hr-tabs">${TABS.map(([key,label]) => `<button type="button" class="tab" data-tab="${key}">${label}</button>`).join('')}</div>
  <section class="panel mt-3"><div id="hr-content"></div></section>`;

  const projectBox = el.querySelector('#hr-project-box');
  const content = el.querySelector('#hr-content');

  try {
    const res = await api.get('/api/hr/projects');
    projects = res.projects || [];
    selected = projects.map((p) => p.projectNumber);
  } catch (err) {
    content.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    return;
  }
  projectBox.innerHTML = projectSelector(projects, selected);
  const selector = el.querySelector('#hr-projects');
  selector.addEventListener('change', () => {
    selected = [...selector.selectedOptions].map((o) => o.value);
    loadTab(activeTab);
  });

  function projectQuery() {
    return selected.length ? `?projects=${encodeURIComponent(selected.join(','))}` : '';
  }

  async function loadDashboard() {
    content.innerHTML = '<div class="fs-12 text-muted">جارٍ تحميل مؤشرات الموارد البشرية…</div>';
    const d = await api.get(`/api/hr/dashboard${projectQuery()}`);
    content.innerHTML = `<div class="form-grid">
      ${[
        ['إجمالي الموظفين','totalEmployees'],['الموظفون النشطون','activeEmployees'],['غير النشطين','inactiveEmployees'],
        ['عدد المشاريع','totalProjects'],['العقود القريبة الانتهاء','contractsExpiring'],['العقود المنتهية','contractsExpired'],
        ['معاملات Oracle المعلقة','oraclePending'],
      ].map(([label,key]) => `<div class="stat-card"><div class="k">${label}</div><div class="v">${fmtNum(d[key] || 0)}</div></div>`).join('')}
    </div>
    <div class="mt-3 alert ${d.latestMasterData ? 'alert-info' : 'alert-amber'}">
      <b>هل MASTER DATA محدثة؟</b><br>
      ${d.latestMasterData
        ? `آخر اعتماد: ${esc(d.latestMasterData.approvedName || '—')} في ${fmtDateTime(d.latestMasterData.approvedAt)}`
        : 'لا توجد نسخة MASTER DATA معتمدة بعد.'}
    </div>`;
  }

  async function loadEmployees() {
    content.innerHTML = '<div class="fs-12 text-muted">جارٍ تحميل الموظفين…</div>';
    const res = await api.get(`/api/hr/employees${projectQuery()}`);
    content.innerHTML = `
      <div class="toolbar"><div class="search-field"><input id="hr-employee-search" type="search" placeholder="بحث بالاسم أو الرقم أو الإقامة"></div></div>
      <div class="table-wrap mt-3"><table class="data"><thead><tr><th>الموظف</th><th>الرقم</th><th>المشروع</th><th>المسمى</th><th>الحالة</th></tr></thead>
      <tbody>${res.employees.map((e) => `<tr class="cursor-pointer" data-person="${esc(e.person_number)}"><td>${esc(e.employee_name || e.arabic_name || '—')}</td><td class="mono">${esc(e.person_number)}</td><td>${esc(e.project_name || e.project_number || '—')}</td><td>${esc(e.job_title || e.position_name || '—')}</td><td>${esc(e.employee_status || '—')}</td></tr>`).join('') || `<tr><td colspan="5">${emptyState({iconName:'users',title:'لا توجد سجلات موظفين'})}</td></tr>`}</tbody></table></div>`;
    content.querySelector('#hr-employee-search').addEventListener('input', async (ev) => {
      const q = encodeURIComponent(ev.target.value.trim());
      const sep = projectQuery() ? '&' : '?';
      const filtered = await api.get(`/api/hr/employees${projectQuery()}${q ? sep + 'q=' + q : ''}`);
      const tbody = content.querySelector('tbody');
      tbody.innerHTML = filtered.employees.map((e) => `<tr class="cursor-pointer" data-person="${esc(e.person_number)}"><td>${esc(e.employee_name || e.arabic_name || '—')}</td><td class="mono">${esc(e.person_number)}</td><td>${esc(e.project_name || e.project_number || '—')}</td><td>${esc(e.job_title || e.position_name || '—')}</td><td>${esc(e.employee_status || '—')}</td></tr>`).join('') || `<tr><td colspan="5">${emptyState({iconName:'users',title:'لا توجد نتائج'})}</td></tr>`;
    });
    content.querySelectorAll('[data-person]').forEach((row) => row.addEventListener('click', () => openEmployee(row.dataset.person)));
  }

  async function openEmployee(personNumber) {
    const data = await api.get(`/api/hr/employees/${encodeURIComponent(personNumber)}`);
    const e = data.employee;
    const m = modal({
      title: e.employee_name || e.arabic_name || personNumber,
      sub: `PERSON_NUMBER: ${personNumber}`,
      body: `<div class="form-grid">
        ${field('الاسم العربي', `<div class="input" style="min-height:38px">${esc(e.arabic_name || '—')}</div>`)}
        ${field('الاسم الإنجليزي', `<div class="input" style="min-height:38px">${esc(e.employee_name || '—')}</div>`)}
        ${field('المشروع', `<div class="input" style="min-height:38px">${esc(e.project_name || e.project_number || '—')}</div>`)}
        ${field('القسم', `<div class="input" style="min-height:38px">${esc(e.department_name || '—')}</div>`)}
        ${field('الإقامة', `<div class="input" style="min-height:38px">${esc(e.iqama_number || '—')}</div>`)}
        ${field('انتهاء الإقامة', `<div class="input" style="min-height:38px">${esc(e.iqama_expiry_date ? fmtDate(e.iqama_expiry_date) : '—')}</div>`)}
      </div>
      <div class="mt-3"><b>عدد الإنذارات:</b> ${data.warnings.length} · <b>الإجازات:</b> ${data.leaves.length} · <b>Oracle:</b> ${data.oracle.length} · <b>المرفقات:</b> ${data.documents.length}</div>`,
      footer: `<button type="button" class="btn" data-cancel>إغلاق</button>`,
    });
    m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
  }

  async function loadMaster() {
    content.innerHTML = '<div class="fs-12 text-muted">جارٍ تحميل نسخ MASTER DATA…</div>';
    const res = await api.get('/api/hr/master/versions');
    content.innerHTML = `
      ${res.hrDriveConfigured
        ? '<div class="alert alert-info">Google Drive مهيأ؛ تُحفظ الملفات الجديدة في مجلد HR المخصص.</div>'
        : '<div class="alert alert-amber">مجلد HR في Google Drive غير مهيأ؛ يلزم ضبط GOOGLE_DRIVE_HR_MASTER_FOLDER_ID وبيانات اعتماد Google Drive في إعدادات الاستضافة. لن يمكن اعتماد نسخة حتى يتم حفظها هناك.</div>'}
      <div class="alert alert-info">ارفع أحدث ملف MASTER DATA. اترك اختيار المشروع فارغًا لمعالجة كل المشاريع الموجودة في الملف، أو اختر مشروعًا واحدًا لاستيراد صفوف هذا المشروع فقط. سيعرض النظام الإضافات والتعديلات قبل الاعتماد. لا يوجد سحب تلقائي من Drive. الموظفون غير الموجودين في الملف يُعلّمون للمراجعة فقط.</div>
      ${state.perms.canUploadMaster ? `<div class="form-grid" style="align-items:end">
        ${field('رفع ملف MASTER DATA', `<input type="file" class="input" id="hr-master-file" accept=".xlsx,.xls,.csv,text/csv">`)}
        <button type="button" class="btn btn-primary" id="hr-master-preview">${icon('upload')} رفع ومعاينة</button>
      </div>` : ''}
      <div class="table-wrap mt-3"><table class="data"><thead><tr><th>الملف</th><th>المشروع</th><th>حالة المعالجة</th><th>حالة الاعتماد</th><th>نسخة الملف</th><th>سجلات</th><th>جديد</th><th>معدل</th><th>مفقود للمراجعة</th><th>تاريخ الرفع</th><th></th></tr></thead>
      <tbody>${res.versions.map((v) => `<tr><td>${esc(v.file_name)}${v.processingStatus === 'error' ? `<div class="text-danger fs-12">${esc(v.processingError || 'تعذر تحليل الملف.')}</div>` : ''}</td><td>${esc(v.scopeProjectNumber || 'كل المشاريع')}</td><td>${({
        processing: 'جارٍ التحليل',
        ready: 'جاهزة للمراجعة',
        error: 'فشل التحليل',
      })[v.processingStatus] || 'غير معروفة'}</td><td>${esc(v.status)}</td><td>${({
        stored: 'محفوظة في Drive',
        not_stored: 'غير محفوظة في Drive',
        failed: 'فشل الحفظ في Drive',
        pending: 'جارٍ الحفظ',
      })[v.storage_status] || 'غير معروف'}</td><td>${fmtNum(v.employee_count)}</td><td>${fmtNum(v.new_count)}</td><td>${fmtNum(v.updated_count)}</td><td>${fmtNum(v.missing_count)}</td><td>${fmtDateTime(v.uploaded_at)}</td><td>${[
        state.perms.canUploadMaster && v.status === 'draft' && v.storage_status === 'stored' && v.processingStatus === 'processing' && Date.now() - Number(v.processingStartedAt || v.uploaded_at || 0) >= 5 * 60 * 1000
          ? `<button type="button" class="btn btn-sm" data-master-reprocess="${v.id}">إعادة المعالجة</button>`
          : '',
        state.perms.canRestoreMaster && v.status === 'archived' ? `<button type="button" class="btn btn-sm" data-master-restore="${v.id}">استعادة</button>` : '',
      ].filter(Boolean).join(' ')}</td></tr>`).join('') || `<tr><td colspan="11">${emptyState({iconName:'upload',title:'لا توجد نسخ مرفوعة'})}</td></tr>`}</tbody></table></div>`;
    const previewBtn = content.querySelector('#hr-master-preview');
    if (previewBtn) previewBtn.addEventListener('click', async () => {
      if (selected.length > 1) { toast('اختر مشروعًا واحدًا أو اترك الاختيار فارغًا لمعالجة كل المشاريع في الملف.', 'error'); return; }
      const file = content.querySelector('#hr-master-file').files?.[0];
      if (!file) { toast('اختر ملفًا أولاً.', 'error'); return; }
      const fd = new FormData();
      fd.append('file', file);
      try {
        const r = await uploadHrMaster(fd, selected[0] || '');
        if (r.status === 'processing') {
          toast('تم حفظ نسخة الملف في مجلد HR على Google Drive، وتتم المقارنة في الخلفية…', 'info');
          const waitForPreview = async () => {
            for (let i = 0; i < 120; i++) {
              await new Promise((resolve) => setTimeout(resolve, 1000));
              let status;
              try {
                status = await api.get(`/api/hr/master/${r.versionId}/status`);
              } catch (err) {
                if (err.message) toast(err.message, 'error');
                continue;
              }
              if (status.status === 'error') {
                toast(status.report?.message || 'تعذر تحليل ملف MASTER DATA.', 'error');
                await loadMaster();
                return;
              }
              if (status.status === 'ready' && status.report) {
                showMasterReport({ versionId:r.versionId, report:status.report });
                await loadMaster();
                return;
              }
            }
            toast('المعالجة ما زالت قيد التنفيذ، يمكن تحديث الصفحة لاحقاً.', 'error');
          };
          waitForPreview();
        } else {
          showMasterReport(r);
        }
        await loadMaster();
      } catch (err) {
        const detail = err?.data?.error?.message || err?.message || 'تعذر رفع ملف MASTER DATA.';
        toast(detail, 'error');
        errorToast(new Error(detail));
        await loadMaster();
      }
    });
    content.querySelectorAll('[data-master-restore]').forEach((button) => button.addEventListener('click', async () => {
      try {
        await api.post(`/api/hr/master/${button.dataset.masterRestore}/restore${selected[0] ? '?project=' + encodeURIComponent(selected[0]) : ''}`, {});
        toast('تمت استعادة النسخة.', 'success');
        await loadMaster();
      } catch (err) { errorToast(err); }
    }));
    content.querySelectorAll('[data-master-reprocess]').forEach((button) => button.addEventListener('click', async () => {
      const versionId = button.dataset.masterReprocess;
      try {
        await api.post(`/api/hr/master/${versionId}/reprocess`, {});
        toast('بدأت إعادة معالجة النسخة المحفوظة في Google Drive…', 'info');
        await loadMaster();
        for (let i = 0; i < 120; i++) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          let status;
          try { status = await api.get(`/api/hr/master/${versionId}/status`); } catch (_) { continue; }
          if (status.status === 'error') {
            toast(status.report?.message || 'تعذر تحليل ملف MASTER DATA.', 'error');
            await loadMaster();
            return;
          }
          if (status.status === 'ready' && status.report) {
            showMasterReport({ versionId, report: status.report });
            await loadMaster();
            return;
          }
        }
        toast('المعالجة ما زالت قيد التنفيذ، يمكن تحديث الصفحة لاحقاً.', 'error');
      } catch (err) {
        errorToast(err);
      }
    }));
  }

  function showMasterReport(r) {
    if (!r || !r.report) {
      toast('تقرير المعاينة غير جاهز بعد، حاول تحديث الحالة.', 'error');
      return;
    }
    const report = r.report;
    const baseline = report.comparisonBaseline;
    const updatedEmployees = report.updatedEmployees || [];
    const newEmployees = report.newEmployees || [];
    const missingEmployees = report.missingEmployees || [];
    const changesHtml = updatedEmployees.slice(0, 100).map((employee) => `<tr>
      <td>${esc(employee.employeeName || employee.personNumber)}</td><td class="mono">${esc(employee.personNumber)}</td>
      <td>${(employee.changes || []).map((change) => `<div><b>${esc(change.field)}:</b> ${esc(change.oldValue || '—')} ← ${esc(change.newValue || '—')}</div>`).join('')}</td>
    </tr>`).join('');
    const newHtml = newEmployees.slice(0, 100).map((employee) => `<li>${esc(employee.personNumber)} — ${esc(employee.employeeName || '')}</li>`).join('');
    const missingHtml = missingEmployees.slice(0, 100).map((employee) => `<li>${esc(employee.personNumber)} — ${esc(employee.employeeName || '')}</li>`).join('');
    const m = modal({
      title: 'تقرير مقارنة MASTER DATA',
      sub: `الإصدار ${r.versionId}`,
      body: `${baseline?.type === 'approved_version'
        ? `<div class="alert alert-info">المقارنة مع النسخة النشطة المعتمدة ${esc(baseline.fileName || '')} (الإصدار ${esc(baseline.versionId)}).</div>`
        : '<div class="alert alert-info">لا توجد نسخة سابقة معتمدة؛ تمت المقارنة مع بيانات الموظفين الحالية.</div>'}
      <div class="form-grid">
        ${field('موظفون جدد', `<b>${fmtNum(report.newEmployeeCount ?? report.newEmployees.length)}</b>`)}
        ${field('موظفون تم تعديلهم', `<b>${fmtNum(report.updatedEmployeeCount ?? report.updatedEmployees.length)}</b>`)}
        ${field('غير متغيرين', `<b>${fmtNum(report.unchangedCount)}</b>`)}
        ${field('غير موجودين في الملف الجديد', `<b>${fmtNum(report.missingEmployeeCount ?? report.missingEmployees.length)}</b>`)}
        ${field('سجلات مكررة', `<b>${fmtNum(report.duplicateRecordCount ?? report.duplicateRecords.length)}</b>`)}
        ${field('سجلات غير صحيحة', `<b>${fmtNum(report.invalidRecordCount ?? report.invalidRecords.length)}</b>`)}
      </div>
      ${changesHtml ? `<details class="mt-3"><summary>تفاصيل تعديلات الموظفين (أول ${Math.min(updatedEmployees.length, 100)})</summary><div class="table-wrap mt-2"><table class="data"><thead><tr><th>الموظف</th><th>الرقم</th><th>التغييرات</th></tr></thead><tbody>${changesHtml}</tbody></table></div></details>` : ''}
      ${newHtml ? `<details class="mt-2"><summary>الموظفون الجدد (أول ${Math.min(newEmployees.length, 100)})</summary><ul>${newHtml}</ul></details>` : ''}
      <div class="alert alert-amber mt-3"><b>تنبيه:</b> الموظفون غير الموجودين في الملف الجديد يُعلّمون للمراجعة فقط؛ لا تُحذف سجلاتهم ولا تُنهى خدمتهم تلقائيًا.${missingHtml ? `<details class="mt-2"><summary>قائمة الموظفين للمراجعة (أول ${Math.min(missingEmployees.length, 100)})</summary><ul>${missingHtml}</ul></details>` : ''}</div>`,
      footer: `${state.perms.canApproveMaster ? `<button type="button" class="btn btn-primary" data-approve>اعتماد وتفعيل النسخة</button>` : ''}<button type="button" class="btn" data-cancel>إغلاق</button>`,
    });
    m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
    const approve = m.foot.querySelector('[data-approve]');
    if (approve) approve.addEventListener('click', async () => {
      try {
        await api.post(`/api/hr/master/${r.versionId}/approve${projectQuery() ? '&project=' : '?project='}${encodeURIComponent(selected[0] || '')}`, {});
        toast('تم اعتماد النسخة وتفعيلها.', 'success');
        m.close();
        await loadMaster();
      } catch (err) { errorToast(err); }
    });
  }

  async function loadWarnings() {
    content.innerHTML = '<div class="fs-12 text-muted">جارٍ تحميل الإنذارات…</div>';
    const res = await api.get(`/api/hr/warnings${projectQuery()}`);
    content.innerHTML = `${state.perms.canCreateWarnings ? `<button type="button" class="btn btn-primary mb-3" id="hr-warning-new">${icon('plus')} إنذار جديد</button>` : ''}
      <div class="alert alert-info">النموذج الرسمي «ورقة الإنذار الجديد.xlsx» مرتبط ويمكن معاينته وطباعة PDF أو تنزيل Excel.</div>
      <div class="table-wrap mt-3"><table class="data"><thead><tr><th>الموظف</th><th>النوع</th><th>التاريخ</th><th>Oracle</th><th>الحالة</th><th>النموذج الرسمي</th></tr></thead><tbody>${res.warnings.map((w) => `<tr><td class="mono">${esc(w.person_number)}</td><td>${esc(w.warning_type)}</td><td>${esc(fmtDate(w.warning_date))}</td><td>${esc(w.oracle_status)}</td><td>${esc(w.template_status)}</td><td><button type="button" class="btn btn-sm" data-warning-print="${w.id}">معاينة وطباعة PDF</button> <a class="btn btn-sm" href="/api/hr/warnings/${w.id}/xlsx" target="_blank">تنزيل Excel</a></td></tr>`).join('') || `<tr><td colspan="6">${emptyState({iconName:'alert',title:'لا توجد إنذارات'})}</td></tr>`}</tbody></table></div>`;
    content.querySelectorAll('[data-warning-print]').forEach((button) => button.addEventListener('click', () => {
      window.open(`/api/hr/warnings/${button.dataset.warningPrint}/print`, '_blank', 'noopener');
    }));
    content.querySelector('#hr-warning-new')?.addEventListener('click', async () => {
      const employees = await api.get(`/api/hr/employees${projectQuery()}`);
      const m = modal({
        title: 'إنذار موظف',
        sub: 'نموذج الإنذار الرسمي — ورقة الانذار الجديد.xlsx',
        body: `<div class="form-grid">
          ${field('الموظف', `<select class="input" id="hw-person">${employees.employees.map((e) => `<option value="${esc(e.person_number)}">${esc(e.employee_name || e.arabic_name)} — ${esc(e.person_number)}</option>`).join('')}</select>`)}
          ${field('نوع الإنذار', `<input class="input" id="hw-type" maxlength="100" required>`)}
          ${field('تاريخ الإنذار', `<input class="input" type="date" id="hw-date" value="${new Date().toISOString().slice(0,10)}" required>`)}
          ${field('سبب الإنذار', `<textarea class="input" id="hw-reason" rows="4" maxlength="3000" required></textarea>`, {span:true})}
          ${field('تفاصيل إضافية', `<textarea class="input" id="hw-details" rows="3" maxlength="3000"></textarea>`, {span:true})}
        </div>`,
        footer: `<button type="button" class="btn" data-cancel>إلغاء</button><button type="button" class="btn btn-primary" data-save>حفظ الإنذار</button>`,
      });
      m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
      m.foot.querySelector('[data-save]').addEventListener('click', async () => {
        const personNumber = m.body.querySelector('#hw-person').value;
        const warningType = m.body.querySelector('#hw-type').value.trim();
        const reason = m.body.querySelector('#hw-reason').value.trim();
        if (!warningType || !reason) { toast('نوع الإنذار وسبب الإنذار مطلوبان.', 'error'); return; }
        try {
          await api.post('/api/hr/warnings', {
            projectNumber: selected[0],
            personNumber,
            warningType,
            warningDate: m.body.querySelector('#hw-date').value,
            reason,
            details: m.body.querySelector('#hw-details').value.trim(),
          });
          toast('تم حفظ الإنذار وإنشاء متابعة Oracle.', 'success');
          m.close(); await loadWarnings();
        } catch (err) { errorToast(err); }
      });
    });
  }

  async function loadLeaves() {
    content.innerHTML = '<div class="fs-12 text-muted">جارٍ تحميل الإجازات…</div>';
    const res = await api.get(`/api/hr/leaves${projectQuery()}`);
    content.innerHTML = `${state.perms.canCreateLeaves ? `<button type="button" class="btn btn-primary mb-3" id="hr-leave-new">${icon('plus')} طلب إجازة</button>` : ''}
      <div class="alert alert-amber">سياسة احتساب عطلات الإجازة غير مؤكدّة رسميًا. المدة المعروضة بالأيام التقويمية حتى اعتماد السياسة.</div>
      <div class="table-wrap mt-3"><table class="data"><thead><tr><th>الموظف</th><th>النوع</th><th>البداية</th><th>النهاية</th><th>الأيام</th><th>Oracle</th></tr></thead><tbody>${res.leaves.map((l) => `<tr><td class="mono">${esc(l.person_number)}</td><td>${esc(l.leave_type)}</td><td>${esc(fmtDate(l.start_date))}</td><td>${esc(fmtDate(l.end_date))}</td><td>${fmtNum(l.duration_days)}</td><td>${esc(l.oracle_status)}</td></tr>`).join('') || `<tr><td colspan="6">${emptyState({iconName:'calendar',title:'لا توجد إجازات'})}</td></tr>`}</tbody></table></div>`;
    content.querySelector('#hr-leave-new')?.addEventListener('click', async () => {
      const employees = await api.get(`/api/hr/employees${projectQuery()}`);
      const m = modal({
        title: 'طلب إجازة',
        sub: 'قالب الإجازة المؤقت',
        body: `<div class="form-grid">
          ${field('الموظف', `<select class="input" id="hl-person">${employees.employees.map((e) => `<option value="${esc(e.person_number)}">${esc(e.employee_name || e.arabic_name)} — ${esc(e.person_number)}</option>`).join('')}</select>`)}
          ${field('نوع الإجازة', `<input class="input" id="hl-type" maxlength="100" required>`)}
          ${field('تاريخ البداية', `<input class="input" type="date" id="hl-start" required>`)}
          ${field('تاريخ النهاية', `<input class="input" type="date" id="hl-end" required>`)}
          ${field('تفاصيل', `<textarea class="input" id="hl-details" rows="3" maxlength="3000"></textarea>`, {span:true})}
        </div>`,
        footer: `<button type="button" class="btn" data-cancel>إلغاء</button><button type="button" class="btn btn-primary" data-save>حفظ الإجازة</button>`,
      });
      m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
      m.foot.querySelector('[data-save]').addEventListener('click', async () => {
        try {
          await api.post('/api/hr/leaves', {
            projectNumber: selected[0],
            personNumber: m.body.querySelector('#hl-person').value,
            leaveType: m.body.querySelector('#hl-type').value.trim(),
            startDate: m.body.querySelector('#hl-start').value,
            endDate: m.body.querySelector('#hl-end').value,
            details: m.body.querySelector('#hl-details').value.trim(),
          });
          toast('تم حفظ الإجازة وإنشاء متابعة Oracle.', 'success');
          m.close(); await loadLeaves();
        } catch (err) { errorToast(err); }
      });
    });
  }

  async function loadOracle() {
    const res = await api.get(`/api/hr/oracle${projectQuery()}`);
    content.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>الموظف</th><th>نوع المعاملة</th><th>الحالة</th><th>تاريخ التأكيد</th><th>المؤكد</th><th></th></tr></thead><tbody>${res.transactions.map((t) => `<tr><td class="mono">${esc(t.person_number || '—')}</td><td>${esc(t.transaction_type)}</td><td><span class="badge ${t.status === 'completed' ? 'badge-emerald' : 'badge-rose'}">${esc(t.status)}</span></td><td>${t.confirmed_at ? fmtDateTime(t.confirmed_at) : '—'}</td><td>${esc(t.confirmed_name || '—')}</td><td>${state.perms.canEditOracle ? `<button type="button" class="btn btn-sm" data-oracle-confirm="${t.id}" data-uploaded="${t.status === 'completed' ? 'false' : 'true'}">${t.status === 'completed' ? 'إلغاء التأكيد' : 'تم الرفع إلى Oracle'}</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6">${emptyState({iconName:'check-circle',title:'لا توجد معاملات Oracle'})}</td></tr>`}</tbody></table></div>`;
    content.querySelectorAll('[data-oracle-confirm]').forEach((button) => button.addEventListener('click', async () => {
      try {
        await api.post(`/api/hr/oracle/${button.dataset.oracleConfirm}/confirm`, { uploaded: button.dataset.uploaded === 'true' });
        await loadOracle();
      } catch (err) { errorToast(err); }
    }));
  }

  async function loadContracts() {
    const res = await api.get(`/api/hr/contracts${projectQuery()}`);
    content.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>الموظف</th><th>المشروع</th><th>نهاية العقد</th><th>المتبقي</th><th>الحالة</th><th></th></tr></thead><tbody>${res.contracts.map((c) => {
      const expired = c.remainingDays !== null && c.remainingDays < 0;
      return `<tr><td>${esc(c.employee_name || c.arabic_name || c.person_number)}</td><td>${esc(c.project_name || c.project_number)}</td><td>${c.contractEndDate ? fmtDate(c.contractEndDate) : 'غير متوفر'}</td><td>${c.remainingDays === null ? 'غير متوفر' : fmtNum(c.remainingDays)}</td><td><span class="badge ${expired ? 'badge-rose' : 'badge-emerald'}">${expired ? 'منتهي' : 'ساري'}</span></td><td>${state.perms.canEditHrContracts ? `<button type="button" class="btn btn-sm" data-contract="${esc(c.person_number)}">تعديل العقد</button>` : ''}</td></tr>`;
    }).join('') || `<tr><td colspan="6">${emptyState({iconName:'contract',title:'لا توجد عقود'})}</td></tr>`}</tbody></table></div>`;
    content.querySelectorAll('[data-contract]').forEach((button) => button.addEventListener('click', () => {
      const person = res.contracts.find((c) => c.person_number === button.dataset.contract);
      if (!person) return;
      const m = modal({
        title: 'بيانات العقد',
        sub: person.employee_name || person.person_number,
        body: `<div class="form-grid">
          ${field('تاريخ بداية العقد', `<input class="input" type="date" id="hc-start" value="${esc(person.contract_start_date || '')}">`)}
          ${field('تاريخ نهاية العقد', `<input class="input" type="date" id="hc-end" value="${esc(person.contract_end_date || person.termination_date || '')}">`)}
          ${field('نوع العقد', `<input class="input" id="hc-type" value="${esc(person.contract_type || '')}">`)}
          ${field('حالة العقد', `<input class="input" id="hc-status" value="${esc(person.contract_status || '')}">`)}
          ${field('مدة العقد', `<input class="input" id="hc-duration" value="${esc(person.contract_duration || '')}">`)}
          ${field('الوحدة', `<input class="input" id="hc-unit" value="${esc(person.duration_unit || '')}">`)}
        </div>`,
        footer: `<button type="button" class="btn" data-cancel>إلغاء</button><button type="button" class="btn btn-primary" data-save>حفظ</button>`,
      });
      m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
      m.foot.querySelector('[data-save]').addEventListener('click', async () => {
        try {
          await api.patch(`/api/hr/contracts/${encodeURIComponent(person.person_number)}`, {
            contractStartDate: m.body.querySelector('#hc-start').value,
            contractEndDate: m.body.querySelector('#hc-end').value,
            contractType: m.body.querySelector('#hc-type').value,
            contractStatus: m.body.querySelector('#hc-status').value,
            contractDuration: m.body.querySelector('#hc-duration').value,
            durationUnit: m.body.querySelector('#hc-unit').value,
          });
          toast('تم حفظ بيانات العقد.', 'success');
          m.close(); await loadContracts();
        } catch (err) { errorToast(err); }
      });
    }));
  }

  async function loadArchive() {
    const res = await api.get(`/api/hr/archive${projectQuery()}`);
    content.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>النسخة/المستند</th><th>الحالة</th><th>السجلات</th><th>التاريخ</th></tr></thead><tbody>${res.versions.map((v) => `<tr><td>${esc(v.file_name)}</td><td>MASTER DATA مؤرشفة</td><td>${fmtNum(v.employee_count)}</td><td>${fmtDateTime(v.uploaded_at)}</td></tr>`).join('') || `<tr><td colspan="4">${emptyState({iconName:'archive',title:'الأرشيف فارغ'})}</td></tr>`}</tbody></table></div>`;
  }

  async function loadReports() {
    const res = await api.get(`/api/hr/reports${projectQuery()}`);
    const r = res.report;
    content.innerHTML = `<div class="form-grid">${[
      ['الموظفون',r.employeeCount],['الإنذارات',r.warningCount],['الإجازات',r.leaveCount],['Oracle المعلق',r.oraclePending],
    ].map(([label,value]) => `<div class="stat-card"><div class="k">${label}</div><div class="v">${fmtNum(value)}</div></div>`).join('')}</div>`;
  }

  async function loadTemplates() {
    const res = await api.get('/api/hr/templates');
    content.innerHTML = `<div class="form-grid">${res.templates.map((t) => `<div class="panel"><b>${esc(t.nameAr)}</b><div class="mt-2 text-muted fs-12">${esc(t.message)}</div><span class="badge badge-amber mt-2">مسودة</span></div>`).join('')}</div>`;
  }

  async function loadAudit() {
    const res = await api.get(`/api/hr/audit${projectQuery()}`);
    content.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>المستخدم</th><th>العملية</th><th>القسم</th><th>الموظف</th><th>التاريخ</th></tr></thead><tbody>${res.audit.map((a) => `<tr><td>${esc(a.name || a.username || '—')}</td><td>${esc(a.action)}</td><td>${esc(a.section)}</td><td class="mono">${esc(a.person_number || '—')}</td><td>${fmtDateTime(a.at)}</td></tr>`).join('') || `<tr><td colspan="5">${emptyState({iconName:'activity',title:'لا توجد عمليات'})}</td></tr>`}</tbody></table></div>`;
  }

  async function loadTab(tab) {
    activeTab = tab;
    el.querySelectorAll('#hr-tabs [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    try {
      if (tab === 'dashboard') await loadDashboard();
      else if (tab === 'employees') await loadEmployees();
      else if (tab === 'master') await loadMaster();
      else if (tab === 'files') await loadEmployees();
      else if (tab === 'warnings') await loadWarnings();
      else if (tab === 'leaves') await loadLeaves();
      else if (tab === 'oracle') await loadOracle();
      else if (tab === 'contracts') await loadContracts();
      else if (tab === 'archive') await loadArchive();
      else if (tab === 'reports') await loadReports();
      else if (tab === 'templates') await loadTemplates();
      else if (tab === 'audit') await loadAudit();
    } catch (err) { content.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`; }
  }

  el.querySelectorAll('#hr-tabs [data-tab]').forEach((b) => b.addEventListener('click', () => loadTab(b.dataset.tab)));
  await loadTab('dashboard');
}
