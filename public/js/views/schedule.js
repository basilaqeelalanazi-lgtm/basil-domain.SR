import { api, loadLookups, qstring } from '../api.js';
import { state, siteShort } from '../state.js';
import {
  esc, icon, fmtNum, fmtDayKey, fmtWeekday, fmtTime, todayKey, addDaysKey,
} from '../utils.js';
import {
  viewHeader, emptyState, visitStatusBadge, confirmDialog, toast, errorToast, skeletonRows,
} from '../ui.js';
import { openVisitForm } from './visits.js';

const PERIODS = [
  { key: 'upcoming', label: 'القادمة' },
  { key: 'today', label: 'اليوم' },
  { key: 'week', label: 'خلال 7 أيام' },
  { key: 'month', label: 'هذا الشهر' },
];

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
    </section>`;

  const periodsEl = el.querySelector('#sched-periods');
  const kpisEl = el.querySelector('#sched-kpis');
  const tableEl = el.querySelector('#sched-table');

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

  el.querySelector('#sched-contractor').addEventListener('change', (e) => { F.contractorId = e.target.value; load(); });
  el.querySelector('#sched-site').addEventListener('change', (e) => { F.site = e.target.value; load(); });
  const newBtn = el.querySelector('#sched-new');
  if (newBtn) newBtn.addEventListener('click', () => openVisitForm(null, {
    scheduled: true, visitDate: todayKey(), contractorId: F.contractorId,
  }, { lookups, sites, onSaved: load }));

  await load();
}
