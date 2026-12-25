import { api, loadLookups, qstring, download } from '../api.js';
import { dataText, deptLabel, canonicalDepartment, buildDepartmentOptions } from '../i18n.js';
import { state, siteShort } from '../state.js';
import { esc, icon, fmtNum, fmtDate, fmtDayKey, timeAgo, debounce } from '../utils.js';
import {
  viewHeader, statusBadge, priorityBadge, emptyState, skeletonRows, pagerHtml, bindPager, toast, errorToast,
} from '../ui.js';
import { speakOrderNow, prefetchOrderAudio, isOrderSpeaking } from '../sound.js';

const SORTS = [
  { key: '', label: 'الأحدث إنشاءً' },
  { key: 'updated_desc', label: 'آخر تحديث' },
  { key: 'created_asc', label: 'الأقدم أولاً' },
  { key: 'number_desc', label: 'الرقم تنازلي' },
  { key: 'number_asc', label: 'الرقم تصاعدي' },
  { key: 'priority', label: 'الأولوية' },
  { key: 'due_asc', label: 'الاستحقاق الأقرب' },
];

function optionList(items, selected, placeholder) {
  return `<option value="">${esc(placeholder)}</option>` + items.map((it) => {
    const val = typeof it === 'string' ? it : it.value;
    const label = typeof it === 'string' ? it : it.label;
    return `<option value="${esc(val)}" ${String(val) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('');
}

export async function render(el, ctx) {
  const lookups = await loadLookups().catch(() => ({ contractors: [], departments: [] }));
  const allowedSites = state.user.role === 'admin'
    ? state.meta.sites
    : state.meta.sites.filter((s) => (state.user.allowedSites || []).includes(s.id));

  const departments = buildDepartmentOptions(
    [...(state.meta.departments || []), ...(lookups.departments || [])],
    { exclude: ['فني سلامة', 'عزل مائي'] },
  );
  const F = {
    status: ctx.query.status || 'active',
    archived: ctx.query.archived === '1',
    overdue: ctx.query.overdue === '1',
    q: ctx.query.q || '',
    site: ctx.query.site || '',
    department: canonicalDepartment(ctx.query.department || ''),
    contractorId: ctx.query.contractorId || '',
    contractId: ctx.query.contractId || '',
    from: ctx.query.from || '',
    to: ctx.query.to || '',
    sort: ctx.query.sort || '',
    page: Math.max(1, Number(ctx.query.page) || 1),
    size: Number(ctx.query.size) || 25,
  };
  if (F.archived) F.status = 'all';

  const canCreate = state.perms.canCreateWo;
  const canEdit = state.perms.canEditWo;
  const canExport = state.perms.canExport;
  const canArchive = state.perms.canArchiveWo;
  const canDelete = state.perms.canDeleteWo;

  const actions = [
    canCreate ? `<a class="btn btn-primary" href="#/work-orders/new">${icon('plus')} أمر عمل جديد</a>` : '',
    canExport ? `<button type="button" class="btn" id="wo-export">${icon('download')} تصدير CSV</button>` : '',
  ].join('');

  el.innerHTML = `
    ${viewHeader({ title: 'أوامر العمل', sub: 'متابعة جميع أوامر العمل وتصفيتها حسب الحالة والموقع والمقاول.', actions })}
    <div class="toolbar">
      <div class="search-field">
        ${icon('search')}
        <input type="search" id="wo-search" placeholder="رقم الأمر، الوصف، المقاول، الموقع، القسم…" value="${esc(F.q)}" autocomplete="off">
        <button type="button" class="row-icon-btn clear ${F.q ? '' : 'hidden'}" id="wo-clear-search" title="مسح">${icon('x')}</button>
      </div>
      <div class="spacer"></div>
    </div>

    <div class="segmented mb-3" id="wo-tabs"></div>
    <div class="filters-panel" id="wo-filters">
      <div class="filters-bar">
        <div class="field"><label>الموقع</label>
          <select id="f-site">${optionList(allowedSites.map((s) => ({ value: s.id, label: s.nameAr })), F.site, 'كل المواقع')}</select>
        </div>
        <div class="field"><label>القسم</label>
          <select id="f-dept">${optionList(departments.map((d) => ({ value: d, label: deptLabel(d) })), F.department, 'كل الأقسام')}</select>
        </div>
        <div class="field"><label>المقاول</label>
          <select id="f-contractor">${optionList((lookups.contractors || []).map((c) => ({ value: c.id, label: c.name })), F.contractorId, 'كل المقاولين')}</select>
        </div>
        <div class="field"><label>من تاريخ</label><input type="date" id="f-from" value="${esc(F.from)}"></div>
        <div class="field"><label>إلى تاريخ</label><input type="date" id="f-to" value="${esc(F.to)}"></div>
        <div class="field"><label>الترتيب</label>
          <select id="f-sort">${SORTS.map((s) => `<option value="${s.key}" ${s.key === F.sort ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
        </div>
        <button type="button" class="btn btn-sm" id="f-reset">${icon('refresh')} إعادة ضبط</button>
      </div>
    </div>

    <div class="chips mb-2" id="wo-chips"></div>
    <div class="loading-line hidden mb-2" id="wo-loading" style="border-radius:8px"></div>

    <section class="panel">
      <div id="wo-table-wrap" class="table-wrap">
        <table class="data wo-table">
          <thead><tr>
            <th>رقم الأمر</th><th>الوصف والقسم</th><th>الحالة</th><th>الأولوية</th>
            <th>المقاول / العقد</th><th>الإنشاء / الاستحقاق</th><th>الارتباطات</th><th></th>
          </tr></thead>
          <tbody>${skeletonRows(8, 8)}</tbody>
        </table>
      </div>
      <div id="wo-pager"></div>
    </section>`;

  const tabsEl = el.querySelector('#wo-tabs');
  const tableWrap = el.querySelector('#wo-table-wrap');
  const pagerEl = el.querySelector('#wo-pager');
  const loadingEl = el.querySelector('#wo-loading');
  const chipsEl = el.querySelector('#wo-chips');
  const searchEl = el.querySelector('#wo-search');
  const clearSearchBtn = el.querySelector('#wo-clear-search');

  function hashForFilters() {
    const params = {};
    if (F.status !== 'active') params.status = F.status;
    if (F.archived) params.archived = '1';
    if (F.overdue) params.overdue = '1';
    if (F.q) params.q = F.q;
    if (F.site) params.site = F.site;
    if (F.department) params.department = F.department;
    if (F.contractorId) params.contractorId = F.contractorId;
    if (F.from) params.from = F.from;
    if (F.to) params.to = F.to;
    if (F.sort) params.sort = F.sort;
    if (F.page > 1) params.page = F.page;
    if (F.size !== 25) params.size = F.size;
    return `#/work-orders${qstring(params)}`;
  }

  function renderTabs(counts) {
    const tabs = [
      { key: 'active', label: 'النشطة', n: counts.active },
      { key: 'all', label: 'الكل', n: counts.total },
      { key: 'in_progress', label: 'تحت الإجراء', n: counts.in_progress },
      { key: 'waiting_parts', label: 'بانتظار قطع الغيار', n: counts.waiting_parts },
      { key: 'waiting_contractor', label: 'بانتظار مقاول', n: counts.waiting_contractor },
      { key: 'closed', label: 'مغلقة', n: counts.closedTotal },
      { key: 'overdue', label: 'متأخرة', n: null, tone: 'rose' },
    ];
    if (canArchive) tabs.push({ key: 'archived', label: 'المؤرشفة', n: counts._archived });
    tabsEl.innerHTML = tabs.map((t) => {
      const active = t.key === 'overdue' ? F.overdue
        : t.key === 'archived' ? F.archived
          : (!F.overdue && !F.archived && F.status === t.key);
      return `<button type="button" class="seg-btn ${active ? 'active' : ''}" data-tab="${t.key}">
        ${esc(t.label)}${t.n !== null ? ` <span class="n">${fmtNum(t.n)}</span>` : ''}
      </button>`;
    }).join('');
    tabsEl.querySelectorAll('[data-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.tab;
        F.page = 1;
        if (key === 'overdue') { F.overdue = !F.overdue; F.archived = false; }
        else if (key === 'archived') { F.archived = !F.archived; F.overdue = false; F.status = F.archived ? 'all' : 'active'; }
        else {
          F.overdue = false; F.archived = false; F.status = key;
        }
        load();
      });
    });
  }

  function renderChips() {
    const chips = [];
    const add = (label, clear) => chips.push({ label, clear });
    if (F.site) add(`الموقع: ${allowedSites.find((s) => s.id === F.site)?.nameAr || F.site}`, () => { F.site = ''; el.querySelector('#f-site').value = ''; });
    if (F.department) add(`القسم: ${deptLabel(F.department)}`, () => { F.department = ''; el.querySelector('#f-dept').value = ''; });
    if (F.contractorId) {
      const c = (lookups.contractors || []).find((x) => String(x.id) === String(F.contractorId));
      add(`المقاول: ${c?.name || F.contractorId}`, () => { F.contractorId = ''; el.querySelector('#f-contractor').value = ''; });
    }
    if (F.from) add(`من: ${fmtDayKey(F.from)}`, () => { F.from = ''; el.querySelector('#f-from').value = ''; });
    if (F.to) add(`إلى: ${fmtDayKey(F.to)}`, () => { F.to = ''; el.querySelector('#f-to').value = ''; });
    if (F.overdue) add('متأخرة فقط', () => { F.overdue = false; });
    if (F.archived) add('المؤرشفة', () => { F.archived = false; F.status = 'active'; });
    if (F.contractId) add(`العقد #${F.contractId}`, () => { F.contractId = ''; });

    chipsEl.innerHTML = chips.length
      ? chips.map((c, i) => `<span class="chip">${esc(c.label)}<button type="button" data-chip="${i}" title="إزالة">${icon('x')}</button></span>`).join('')
        + `<button type="button" class="btn btn-sm btn-ghost" id="chips-clear">مسح الكل</button>`
      : '';
    chipsEl.querySelectorAll('[data-chip]').forEach((b) => {
      b.addEventListener('click', () => { chips[Number(b.dataset.chip)].clear(); F.page = 1; load(); });
    });
    const clearAll = chipsEl.querySelector('#chips-clear');
    if (clearAll) clearAll.addEventListener('click', resetFilters);
  }

  function renderRows(res) {
    if (!res.items.length) {
      tableWrap.innerHTML = `<table class="data"><thead><tr><th>رقم الأمر</th><th>الوصف</th><th>الحالة</th><th></th></tr></thead>
        <tbody><tr><td colspan="4">${emptyState({ iconName: 'search', title: 'لا توجد نتائج مطابقة', sub: 'جرّب تغيير الفلاتر أو كلمة البحث.' })}</td></tr></tbody></table>`;
      return;
    }
    tableWrap.innerHTML = `
      <table class="data wo-table">
        <thead><tr>
          <th>رقم الأمر</th><th>الوصف والقسم</th><th>الحالة</th><th>الأولوية</th>
          <th>المقاول / العقد</th><th>الإنشاء / الاستحقاق</th><th>الارتباطات</th><th></th>
        </tr></thead>
        <tbody>
          ${res.items.map((r) => `<tr class="clickable${isOrderSpeaking(r.id) ? ' wo-speaking' : ''}" data-id="${r.id}">
            <td>
              <div class="cell-main mono">#${esc(r.wo_number)}</div>
              <div class="cell-sub">${esc(siteShort(r.site_id))}${r.archived ? ' · مؤرشف' : ''}</div>
            </td>
            <td>
              <div class="cell-desc" title="${esc(dataText(r.description, r.description_en) || '')}">${esc(dataText(r.description, r.description_en) || '')}</div>
              <div class="cell-sub">${esc(deptLabel(r.department) || r.department_en || '')}${(() => { const loc = dataText(r.location, r.location_en); return loc ? ' · ' + esc(loc) : ''; })()}</div>
            </td>
            <td>
              ${statusBadge(r.status)}
              ${r.is_overdue ? '<div style="margin-top:4px"><span class="badge badge-rose">متأخر</span></div>' : ''}
            </td>
            <td>${priorityBadge(r.priority)}</td>
            <td>
              ${r.contractor_name ? `<div class="cell-main" style="font-size:12.5px">${esc(r.contractor_name)}</div>` : '<span class="text-muted">—</span>'}
              ${r.contract_number ? `<div class="cell-sub">عقد ${esc(r.contract_number)}</div>` : ''}
            </td>
            <td class="cell-nowrap">
              <div>${esc(fmtDate(r.created_at))}</div>
              <div class="cell-sub">استحقاق: ${r.due_date ? esc(fmtDayKey(r.due_date)) : '—'}</div>
            </td>
            <td class="cell-nowrap">
              <div class="meta-inline">${icon('paperclip')} ${fmtNum(r.attachments_count)} · ${icon('visits')} ${fmtNum(r.visits_count)} · ${icon('note')} ${fmtNum(r.notes_count)}</div>
              <div class="cell-sub">${esc(timeAgo(r.updated_at))}</div>
            </td>
            <td class="cell-actions">
              <button type="button" class="row-icon-btn" data-speak="${r.id}" title="سماع أمر العمل">${icon('volume-on')}</button>
              <button type="button" class="row-icon-btn" data-open="${r.id}" title="عرض التفاصيل">${icon('chevron-left')}</button>
              ${canEdit ? `<button type="button" class="row-icon-btn" data-edit="${r.id}" title="تعديل">${icon('edit')}</button>` : ''}
            </td>
          </tr>`).join('')}
        </tbody>
      </table>`;

    tableWrap.querySelectorAll('tr[data-id]').forEach((tr) => {
      tr.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        location.hash = `#/work-orders/${tr.dataset.id}`;
      });
    });
    tableWrap.querySelectorAll('[data-speak]').forEach((b) => {
      const warm = () => {
        const row = res.items.find((x) => String(x.id) === String(b.dataset.speak));
        if (row) prefetchOrderAudio(row);
      };
      b.addEventListener('pointerenter', warm, { passive: true });
      b.addEventListener('focus', warm, { passive: true });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const row = res.items.find((x) => String(x.id) === String(b.dataset.speak));
        if (row) speakOrderNow(row);
      });
    });
    tableWrap.querySelectorAll('[data-open]').forEach((b) => {
      b.addEventListener('click', (e) => { e.stopPropagation(); location.hash = `#/work-orders/${b.dataset.open}`; });
    });
    tableWrap.querySelectorAll('[data-edit]').forEach((b) => {
      b.addEventListener('click', (e) => { e.stopPropagation(); location.hash = `#/work-orders/${b.dataset.edit}/edit`; });
    });
  }

  async function load() {
    loadingEl.classList.remove('hidden');
    try {
      const params = {
        status: F.archived ? 'all' : F.status,
        archived: F.archived ? '1' : '',
        overdue: F.overdue ? '1' : '',
        q: F.q,
        site: F.site,
        department: F.department,
        contractorId: F.contractorId,
        contractId: F.contractId,
        from: F.from,
        to: F.to,
        sort: F.sort,
        page: F.page,
        size: F.size,
      };
      const res = await api.get(`/api/work-orders${qstring(params)}`);
      renderTabs({ ...res.statusCounts, _archived: res.archivedCount });
      renderRows(res);
      pagerEl.innerHTML = pagerHtml(res);
      bindPager(pagerEl, res, {
        onPage: (p) => { F.page = p; load(); },
        onSize: (s) => { F.size = s; F.page = 1; load(); },
      });
      renderChips();
      history.replaceState(null, '', hashForFilters());
      tableWrap.scrollTop = 0;
    } catch (err) {
      errorToast(err);
      if (err?.status !== 401) {
        tableWrap.innerHTML = emptyState({ iconName: 'alert', title: 'تعذر تحميل أوامر العمل', sub: err.message });
      }
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  function resetFilters() {
    F.status = 'active'; F.archived = false; F.overdue = false;
    F.q = ''; F.site = ''; F.department = ''; F.contractorId = ''; F.contractId = '';
    F.from = ''; F.to = ''; F.sort = ''; F.page = 1;
    searchEl.value = '';
    clearSearchBtn.classList.add('hidden');
    el.querySelector('#f-site').value = '';
    el.querySelector('#f-dept').value = '';
    el.querySelector('#f-contractor').value = '';
    el.querySelector('#f-from').value = '';
    el.querySelector('#f-to').value = '';
    el.querySelector('#f-sort').value = '';
    load();
  }

  const runSearch = debounce(() => { F.page = 1; load(); }, 420);
  searchEl.addEventListener('input', () => {
    F.q = searchEl.value.trim();
    clearSearchBtn.classList.toggle('hidden', !F.q);
    runSearch();
  });
  searchEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch.cancel(); F.page = 1; load(); } });
  clearSearchBtn.addEventListener('click', () => {
    searchEl.value = ''; F.q = ''; F.page = 1;
    clearSearchBtn.classList.add('hidden');
    load();
    searchEl.focus();
  });

  el.querySelector('#f-site').addEventListener('change', (e) => { F.site = e.target.value; F.page = 1; load(); });
  el.querySelector('#f-dept').addEventListener('change', (e) => { F.department = e.target.value; F.page = 1; load(); });
  el.querySelector('#f-contractor').addEventListener('change', (e) => { F.contractorId = e.target.value; F.page = 1; load(); });
  el.querySelector('#f-from').addEventListener('change', (e) => { F.from = e.target.value; F.page = 1; load(); });
  el.querySelector('#f-to').addEventListener('change', (e) => { F.to = e.target.value; F.page = 1; load(); });
  el.querySelector('#f-sort').addEventListener('change', (e) => { F.sort = e.target.value; F.page = 1; load(); });
  el.querySelector('#f-reset').addEventListener('click', resetFilters);
  const exportBtn = el.querySelector('#wo-export');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      download(`/api/work-orders/export${qstring({
        status: F.archived ? 'all' : F.status, archived: F.archived ? '1' : '', overdue: F.overdue ? '1' : '',
        q: F.q, site: F.site, department: F.department, contractorId: F.contractorId, from: F.from, to: F.to, sort: F.sort,
      })}`);
      toast('جارٍ تجهيز ملف التصدير…', 'info');
    });
  }

  await load();
}
