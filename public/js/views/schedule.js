import { api, loadLookups, qstring } from '../api.js';
import { state, siteShort } from '../state.js';
import {
  esc, icon, fmtNum, fmtDayKey, fmtWeekday, fmtTime, todayKey, addDaysKey,
} from '../utils.js';
import {
  viewHeader, emptyState, visitStatusBadge, confirmDialog, toast, errorToast, skeletonRows,
  modal, setLoading,
} from '../ui.js';
import { openVisitForm } from './visits.js';

const PERIODS = [
  { key: 'upcoming', label: 'القادمة' },
  { key: 'today', label: 'اليوم' },
  { key: 'week', label: 'خلال 7 أيام' },
  { key: 'month', label: 'هذا الشهر' },
];

const MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

function allowedSites() {
  return state.user.role === 'admin'
    ? state.meta.sites
    : state.meta.sites.filter((s) => (state.user.allowedSites || []).includes(s.id));
}

function periodRange(period) {
  const today = todayKey();
  if (period === 'today') return { from: today, to: today };
  if (period === 'week') return { from: today, to: addDaysKey(today, 6) };
  if (period === 'month') {
    const [y, m] = today.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return { from: today, to: last };
  }
  return { from: today, to: '' };
}

function dayLabel(key) {
  const today = todayKey();
  if (key === today) return 'اليوم';
  if (key === addDaysKey(today, 1)) return 'غداً';
  return fmtWeekday(key);
}

function monthColumns(count) {
  const [y, m] = todayKey().split('-').map(Number);
  const out = [];
  for (let i = 0; i < count; i++) {
    const total = y * 12 + (m - 1) + i;
    out.push({
      key: `${Math.floor(total / 12)}-${String(total % 12 + 1).padStart(2, '0')}`,
      label: MONTH_NAMES[total % 12],
      year: Math.floor(total / 12),
    });
  }
  return out;
}

function intervalLabel(n) {
  const v = Number(n) || 1;
  if (v === 1) return 'كل شهر';
  if (v === 2) return 'كل شهرين';
  if (v === 3) return 'كل 3 أشهر';
  if (v === 4) return 'كل 4 أشهر';
  if (v === 6) return 'كل 6 أشهر';
  if (v === 12) return 'كل سنة';
  return `كل ${fmtNum(v)} أشهر`;
}

export async function render(el, ctx) {
  const lookups = await loadLookups().catch(() => ({ contractors: [] }));
  const sites = allowedSites();
  const canCreate = state.perms.canVisitCreate;
  const canEdit = state.perms.canVisitEdit;

  const F = {
    period: PERIODS.some((p) => p.key === ctx.query.period) ? ctx.query.period : 'upcoming',
    contractorId: ctx.query.contractorId || '',
    site: ctx.query.site || '',
  };

  el.innerHTML = `
    ${viewHeader({
      title: 'جدول الزيارات القادمة',
      sub: 'جدولة زيارات المقاولين ومتابعة المواعيد القادمة والمتأخرة.',
      actions: `<a class="btn" href="#/visits">${icon('visits')} سجل الزيارات</a>`
        + (canCreate ? `<button type="button" class="btn btn-primary" id="sched-new">${icon('plus')} جدولة زيارة</button>` : ''),
    })}
    <div class="segmented mb-3" id="sched-periods"></div>
    <div class="toolbar">
      <div class="field" style="min-width:200px"><label>المقاول</label>
        <select id="sched-contractor"><option value="">كل المقاولين</option>
          ${(lookups.contractors || []).map((c) => `<option value="${c.id}" ${String(c.id) === String(F.contractorId) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field" style="min-width:180px"><label>الموقع</label>
        <select id="sched-site"><option value="">كل المواقع</option>
          ${sites.map((s) => `<option value="${s.id}" ${s.id === F.site ? 'selected' : ''}>${esc(s.nameAr)}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="kpi-grid mb-3" id="sched-kpis"></div>
    <section class="panel" style="overflow:hidden">
      <div class="table-wrap" id="sched-table">
        <table class="data">
          <thead><tr><th>الموعد</th><th>المقاول</th><th>الموقع</th><th>أمر العمل</th><th>الملاحظات</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${skeletonRows(6, 7)}</tbody>
        </table>
      </div>
    </section>
    <section class="panel mt-3" id="plans-panel" style="overflow:hidden">
      <div class="panel-head">
        <div><h3>الزيارات الدورية</h3>
          <div class="sub">مواعيد متكررة لكل مقاول (كل شهر، شهرين، 3 أشهر…) مع الموعد القادم ووقته.</div></div>
        ${canCreate ? `<button type="button" class="btn btn-sm btn-primary" id="plan-new">${icon('plus')} زيارة دورية</button>` : ''}
      </div>
      <div class="table-wrap" id="plans-wrap">
        <table class="data plan-grid"><tbody><tr><td class="text-muted" style="padding:16px">جارٍ التحميل…</td></tr></tbody></table>
      </div>
    </section>`;

  const periodsEl = el.querySelector('#sched-periods');
  const kpisEl = el.querySelector('#sched-kpis');
  const tableEl = el.querySelector('#sched-table');
  const plansWrap = el.querySelector('#plans-wrap');
  let plans = null;

  function renderPeriods() {
    periodsEl.innerHTML = PERIODS.map((p) =>
      `<button type="button" class="seg-btn ${F.period === p.key ? 'active' : ''}" data-period="${p.key}">${esc(p.label)}</button>`).join('');
    periodsEl.querySelectorAll('[data-period]').forEach((b) => b.addEventListener('click', () => {
      F.period = b.dataset.period; load();
    }));
  }

  function renderKpis(counts = {}) {
    kpisEl.innerHTML = `
      <div class="kpi" style="cursor:default"><div class="kpi-icon tone-blue">${icon('calendar')}</div>
        <div class="kpi-label">زيارات اليوم</div><div class="kpi-value mono">${fmtNum(counts.today)}</div>
        <div class="kpi-foot">مواعيد اليوم المجدولة</div></div>
      <div class="kpi" style="cursor:default"><div class="kpi-icon tone-violet">${icon('clock')}</div>
        <div class="kpi-label">خلال 7 أيام</div><div class="kpi-value mono">${fmtNum(counts.week)}</div>
        <div class="kpi-foot">من اليوم حتى نهاية الأسبوع</div></div>
      <div class="kpi" style="cursor:default"><div class="kpi-icon tone-rose">${icon('alert')}</div>
        <div class="kpi-label">متأخرة</div><div class="kpi-value mono">${fmtNum(counts.late)}</div>
        <div class="kpi-foot">مواعيد مضت دون تسجيل إنجاز</div></div>
      <div class="kpi" style="cursor:default"><div class="kpi-icon tone-emerald">${icon('check-circle')}</div>
        <div class="kpi-label">كل المجدولة</div><div class="kpi-value mono">${fmtNum(counts.total)}</div>
        <div class="kpi-foot">بانتظار التنفيذ</div></div>`;
  }

  function rowHtml(v, isLate) {
    const when = isLate
      ? `${esc(fmtDayKey(v.visit_date))}${v.visit_time ? ` — ${esc(fmtTime(v.visit_time))}` : ''}`
      : (v.visit_time ? esc(fmtTime(v.visit_time)) : '<span class="text-muted">بدون وقت</span>');
    const desc = v.notes || v.work_done || '';
    return `<tr class="clickable" data-id="${v.id}">
      <td class="cell-nowrap">${when}</td>
      <td><div class="cell-main">${esc(v.contractor_name)}</div><div class="cell-sub">${esc(v.contractor_company || '')}</div></td>
      <td class="cell-nowrap">${esc(siteShort(v.site_id))}<div class="cell-sub">${esc(v.location || '')}</div></td>
      <td>${v.wo_number ? `<span class="badge badge-soft mono">#${esc(v.wo_number)}</span>` : '<span class="text-muted fs-11">عامة</span>'}</td>
      <td><div class="cell-desc">${esc(desc || '—')}</div></td>
      <td>${isLate ? '<span class="badge badge-rose">متأخرة</span>' : visitStatusBadge(v.status)}</td>
      <td class="cell-actions">
        ${canEdit ? `<button type="button" class="btn btn-sm" data-done="${v.id}" title="تسجيل إنجاز الزيارة">${icon('check')} تمت</button>
        <button type="button" class="row-icon-btn" data-edit="${v.id}" title="تعديل">${icon('edit')}</button>` : ''}
        <a class="row-icon-btn" href="#/visits?open=${v.id}" title="عرض التفاصيل">${icon('chevron-left')}</a>
      </td>
    </tr>`;
  }

  function daySep(key, count) {
    const lbl = dayLabel(key);
    const dateTxt = lbl === 'اليوم' || lbl === 'غداً'
      ? `${fmtWeekday(key)} · ${fmtDayKey(key)}`
      : fmtDayKey(key);
    return `<tr class="sched-sep"><td colspan="7"><div class="sched-day">
      <b>${esc(lbl)}</b><span class="sched-date">${esc(dateTxt)}</span>
      <span class="sched-count">${fmtNum(count)} ${count === 1 ? 'زيارة' : 'زيارات'}</span>
      <span class="spacer"></span>
      ${canCreate ? `<button type="button" class="btn btn-sm" data-add-day="${esc(key)}">${icon('plus')} زيارة</button>` : ''}
    </div></td></tr>`;
  }

  function bindRows() {
    tableEl.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('button, a')) return;
      location.hash = `#/visits?open=${tr.dataset.id}`;
    }));
    tableEl.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await confirmDialog({
        title: 'تسجيل إنجاز الزيارة',
        message: 'سيتم نقل الزيارة إلى «منجزة». يمكنك إضافة الأعمال والمرفقات من سجل الزيارات.',
        confirmText: 'تمت الزيارة',
      });
      if (!ok) return;
      try {
        await api.patch(`/api/visits/${b.dataset.done}`, { status: 'completed' });
        toast('تم تسجيل إنجاز الزيارة.', 'success');
        await load();
      } catch (err) { errorToast(err); }
    }));
    tableEl.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const d = await api.get(`/api/visits/${b.dataset.edit}`);
        openVisitForm(d.visit, {}, { lookups, sites, onSaved: load });
      } catch (err) { errorToast(err); }
    }));
    tableEl.querySelectorAll('[data-add-day]').forEach((b) => b.addEventListener('click', () => {
      openVisitForm(null, { visitDate: b.dataset.addDay, scheduled: true, contractorId: F.contractorId },
        { lookups, sites, onSaved: load });
    }));
  }

  function renderAgenda(res) {
    const late = res.late || [];
    const items = res.items || [];
    const noContractors = !(lookups.contractors || []).length;
    const pristine = !F.contractorId && !F.site;

    if (!late.length && !items.length) {
      tableEl.innerHTML = `<table class="data"><thead><tr><th>الزيارات القادمة</th></tr></thead><tbody><tr><td>
        ${noContractors && pristine
          ? emptyState({
            iconName: 'contractors',
            title: 'لا يوجد مقاولون بعد',
            sub: 'أضف مقاول باطن أولاً، ثم جدول زياراته من هذه الصفحة.',
            action: canCreate ? '<a class="btn btn-primary" href="#/contractors">إضافة مقاول</a>' : '',
          })
          : emptyState({
            iconName: 'calendar',
            title: 'لا توجد زيارات مجدولة',
            sub: pristine ? 'ابدأ بجدولة زيارة قادمة لأحد المقاولين لتظهر هنا.' : 'لا توجد مواعيد مطابقة للفلاتر المحددة.',
            action: canCreate && pristine ? '<button class="btn btn-primary" id="sched-empty-add">جدولة زيارة</button>' : '',
          })}</td></tr></tbody></table>`;
      const add = tableEl.querySelector('#sched-empty-add');
      if (add) add.addEventListener('click', () => openVisitForm(null, { scheduled: true, visitDate: todayKey() }, { lookups, sites, onSaved: load }));
      return;
    }

    const groups = new Map();
    for (const v of items) {
      if (!groups.has(v.visit_date)) groups.set(v.visit_date, []);
      groups.get(v.visit_date).push(v);
    }

    let html = '<table class="data"><thead><tr><th>الموعد</th><th>المقاول</th><th>الموقع</th><th>أمر العمل</th><th>الملاحظات</th><th>الحالة</th><th></th></tr></thead><tbody>';
    if (late.length) {
      html += `<tr class="sched-sep sched-late"><td colspan="7"><div class="sched-day">
        <b>${icon('alert', 'icon-sm')} متأخرة</b><span class="sched-date">مواعيد مضت دون تسجيل إنجاز</span>
        <span class="sched-count">${(res.counts?.late || late.length) > late.length
          ? `عرض ${fmtNum(late.length)} من ${fmtNum(res.counts.late)}` : fmtNum(late.length)}</span></div></td></tr>`;
      html += late.map((v) => rowHtml(v, true)).join('');
    }
    for (const [key, list] of groups) {
      html += daySep(key, list.length);
      html += list.map((v) => rowHtml(v, false)).join('');
    }
    html += '</tbody></table>';
    tableEl.innerHTML = html;
    bindRows();
  }

  function renderPlans() {
    if (!plans) return;
    const visible = (plans.plans || []).filter((p) => !F.contractorId || String(p.contractor_id) === String(F.contractorId));
    const cols = monthColumns(plans.months || 12);
    const today = plans.today || todayKey();
    const span = cols.length + 1 + (canEdit ? 1 : 0);
    const head = `<thead><tr><th class="plan-name-col">المقاول</th>${cols.map((c) => `<th class="plan-month" title="${esc(c.label)} ${c.year}">${esc(c.label)}<div class="plan-year">${c.year}</div></th>`).join('')}${canEdit ? '<th></th>' : ''}</tr></thead>`;

    if (!visible.length) {
      plansWrap.innerHTML = `<table class="data plan-grid">${head}<tbody><tr><td colspan="${span}">${emptyState({
        iconName: 'calendar',
        title: plans.plans && plans.plans.length ? 'لا توجد مواعيد لهذا المقاول' : 'لا توجد زيارات دورية بعد',
        sub: 'أضف جدول زيارة متكرر (مثلاً كل 3 أشهر) وسيظهر هنا كجدول مواعيد.',
        action: canCreate ? '<button class="btn btn-primary" id="plan-empty-add">إضافة زيارة دورية</button>' : '',
      })}</td></tr></tbody></table>`;
      const add = plansWrap.querySelector('#plan-empty-add');
      if (add) add.addEventListener('click', () => openPlanForm(null));
      return;
    }

    const rows = visible.map((p) => {
      const due = !!p.next && p.days_left !== null && p.days_left <= 7;
      let nextLine = 'بدون موعد قادم';
      if (p.next) {
        const time = p.visit_time ? ` · ${fmtTime(p.visit_time)}` : '';
        const left = p.days_left === 0 ? ' · اليوم' : (p.days_left !== null ? ` · خلال ${fmtNum(p.days_left)} يوم` : '');
        nextLine = `القادمة: ${fmtDayKey(p.next)}${time}${left}`;
      }
      const cells = cols.map((c) => {
        const dates = (p.occurrences || []).filter((d) => d.slice(0, 7) === c.key);
        return `<td class="plan-month">${dates.map((d) => {
          const isNext = p.next === d;
          const past = d < today;
          return `<span class="plan-chip${isNext && due ? ' due' : ''}${past ? ' past' : ''}" title="${esc(fmtDayKey(d))}${p.visit_time ? ` · ${esc(fmtTime(p.visit_time))}` : ''}">${Number(d.slice(8, 10))}${p.visit_time ? ` · ${esc(fmtTime(p.visit_time))}` : ''}</span>`;
        }).join('') || '<span class="text-muted fs-11">—</span>'}</td>`;
      }).join('');

      return `<tr class="${p.active ? '' : 'plan-off'}">
        <td class="plan-name-col">
          <div class="cell-main">${esc(p.contractor_name)}</div>
          <div class="cell-sub">${esc(p.contractor_company || '')}${p.title ? ` · ${esc(p.title)}` : ''}</div>
          <div class="plan-next">${esc(intervalLabel(p.interval_months))} — ${esc(nextLine)}${p.active ? '' : ' · موقوف'}</div>
        </td>
        ${cells}
        ${canEdit ? `<td class="cell-actions">
          <button type="button" class="row-icon-btn" data-plan-edit="${p.id}" title="تعديل">${icon('edit')}</button>
          <button type="button" class="row-icon-btn danger" data-plan-del="${p.id}" title="حذف">${icon('trash')}</button>
        </td>` : ''}
      </tr>`;
    }).join('');

    plansWrap.innerHTML = `<table class="data plan-grid">${head}<tbody>${rows}</tbody></table>`;

    plansWrap.querySelectorAll('[data-plan-edit]').forEach((b) => b.addEventListener('click', () => {
      const p = (plans.plans || []).find((x) => String(x.id) === b.dataset.planEdit);
      if (p) openPlanForm(p);
    }));
    plansWrap.querySelectorAll('[data-plan-del]').forEach((b) => b.addEventListener('click', async () => {
      const p = (plans.plans || []).find((x) => String(x.id) === b.dataset.planDel);
      if (!p) return;
      const ok = await confirmDialog({
        title: 'حذف الزيارة الدورية',
        message: `سيتم حذف جدول «${p.contractor_name}» نهائياً.`,
        confirmText: 'حذف',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/api/visits/plans/${p.id}`);
        toast('تم حذف الزيارة الدورية.', 'success');
        await loadPlans();
      } catch (err) { errorToast(err); }
    }));
  }

  async function loadPlans() {
    try {
      plans = await api.get('/api/visits/plans?months=12');
      renderPlans();
    } catch (err) {
      errorToast(err);
      if (err?.status !== 401) plansWrap.innerHTML = emptyState({ iconName: 'alert', title: 'تعذر تحميل الزيارات الدورية', sub: err.message });
    }
  }

  function openPlanForm(plan) {
    if ((plan && !canEdit) || (!plan && !canCreate)) { toast('ليست لديك صلاحية.', 'error'); return; }
    const isEdit = !!plan;
    const contractors = lookups.contractors || [];
    if (!contractors.length) { toast('أضف مقاولاً واحداً على الأقل أولاً.', 'error'); return; }
    const INTERVALS = [1, 2, 3, 4, 6, 12];

    const m = modal({
      title: isEdit ? 'تعديل زيارة دورية' : 'زيارة دورية جديدة',
      sub: 'حدد المقاول والتكرار وتاريخ الانطلاق؛ سيُبنى الجدول تلقائياً.',
      body: `<form id="plan-form"><div id="plan-err" class="alert alert-error hidden mb-3"></div>
        <div class="form-grid">
          <div class="field"><label>المقاول <span class="req">*</span></label>
            <select name="contractorId" required>
              <option value="">اختر المقاول…</option>
              ${contractors.map((c) => `<option value="${c.id}" ${String(c.id) === String(plan?.contractor_id) ? 'selected' : ''}>${esc(c.name)}${c.company ? ' — ' + esc(c.company) : ''}</option>`).join('')}
            </select></div>
          <div class="field"><label>التكرار <span class="req">*</span></label>
            <select name="intervalMonths">
              ${INTERVALS.map((n) => `<option value="${n}" ${Number(plan?.interval_months || 3) === n ? 'selected' : ''}>${intervalLabel(n)}</option>`).join('')}
            </select></div>
          <div class="field"><label>تبدأ من <span class="req">*</span></label>
            <input type="date" name="startDate" required value="${esc(plan?.start_date || todayKey())}"></div>
          <div class="field"><label>الوقت</label>
            <input type="time" name="visitTime" value="${esc(plan?.visit_time || '')}"></div>
          <div class="field span-2"><label>نوع الزيارة</label>
            <input type="text" name="title" maxlength="200" value="${esc(plan?.title || '')}" placeholder="مثال: صيانة دورية لأنظمة التكييف"></div>
          <div class="field span-2"><label>ملاحظات</label>
            <textarea name="notes" rows="2" maxlength="2000">${esc(plan?.notes || '')}</textarea></div>
          ${isEdit ? `<div class="field"><label>الحالة</label>
            <select name="active"><option value="1" ${plan.active ? 'selected' : ''}>نشط</option><option value="0" ${!plan.active ? 'selected' : ''}>موقوف</option></select></div>` : ''}
        </div></form>`,
      footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
        <button type="submit" form="plan-form" class="btn btn-primary" id="plan-submit">${icon('check')} ${isEdit ? 'حفظ' : 'إضافة'}</button>`,
    });
    m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);

    const form = m.body.querySelector('#plan-form');
    const errBox = m.body.querySelector('#plan-err');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const btn = m.foot.querySelector('#plan-submit');
      const fd = new FormData(form);
      const body = {
        contractorId: Number(fd.get('contractorId')) || null,
        intervalMonths: Number(fd.get('intervalMonths')) || 3,
        startDate: fd.get('startDate') || '',
        visitTime: fd.get('visitTime') || '',
        title: fd.get('title') || '',
        notes: fd.get('notes') || '',
      };
      if (isEdit) body.active = fd.get('active') !== '0';
      setLoading(btn, true);
      try {
        const res = isEdit
          ? await api.patch(`/api/visits/plans/${plan.id}`, body)
          : await api.post('/api/visits/plans', body);
        toast(res.message || 'تم الحفظ.', 'success');
        m.close();
        await loadPlans();
      } catch (err) {
        setLoading(btn, false);
        errBox.textContent = err.message || 'تعذر الحفظ.';
        errBox.classList.remove('hidden');
      }
    });
  }

  async function load() {
    try {
      const { from, to } = periodRange(F.period);
      const res = await api.get(`/api/visits/schedule${qstring({
        from, to, contractorId: F.contractorId, site: F.site,
      })}`);
      renderPeriods();
      renderKpis(res.counts);
      renderAgenda(res);
      const p = {};
      if (F.period !== 'upcoming') p.period = F.period;
      if (F.contractorId) p.contractorId = F.contractorId;
      if (F.site) p.site = F.site;
      history.replaceState(null, '', `#/visits/schedule${qstring(p)}`);
    } catch (err) {
      errorToast(err);
      if (err?.status !== 401) tableEl.innerHTML = emptyState({ iconName: 'alert', title: 'تعذر تحميل الجدول', sub: err.message });
    }
  }

  el.querySelector('#sched-contractor').addEventListener('change', (e) => {
    F.contractorId = e.target.value;
    load();
    renderPlans();
  });
  el.querySelector('#sched-site').addEventListener('change', (e) => { F.site = e.target.value; load(); });
  const newBtn = el.querySelector('#sched-new');
  if (newBtn) newBtn.addEventListener('click', () => openVisitForm(null, {
    scheduled: true, visitDate: todayKey(), contractorId: F.contractorId,
  }, { lookups, sites, onSaved: load }));
  const planNew = el.querySelector('#plan-new');
  if (planNew) planNew.addEventListener('click', () => openPlanForm(null));

  await Promise.all([load(), loadPlans()]);
}
