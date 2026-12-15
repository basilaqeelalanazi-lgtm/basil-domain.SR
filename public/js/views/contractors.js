import { api, loadLookups, qstring } from '../api.js';
import { state } from '../state.js';
import { esc, icon, fmtNum, fmtDate, fmtDayKey, timeAgo, debounce, initials } from '../utils.js';
import {
  viewHeader, contractorStatusBadge, emptyState, skeletonRows, pagerHtml, bindPager,
  modal, confirmDialog, toast, errorToast, setLoading,
} from '../ui.js';
import { openContractForm } from './contracts.js';

const STATUS_TABS = [
  { key: 'all', label: 'الكل' },
  { key: 'active', label: 'نشط' },
  { key: 'suspended', label: 'موقوف' },
  { key: 'archived', label: 'مؤرشف' },
];

export async function openContractorForm(contractor, onDone) {
  const isEdit = !!contractor;
  const serviceSites = String(contractor?.service_sites || '').split(',').map((s) => s.trim()).filter(Boolean);
  const sites = state.meta.sites || [];
  const m = modal({
    title: isEdit ? 'تعديل بيانات المقاول' : 'إضافة مقاول باطن',
    size: 'wide',
    body: `<form id="c-form"><div id="c-form-error" class="alert alert-error hidden mb-3"></div>
      <div class="form-grid">
        <div class="field"><label>اسم الشركة / المقاول <span class="req">*</span></label>
          <input type="text" name="name" maxlength="200" required value="${esc(contractor?.name || '')}" placeholder="الاسم المسجل">
        </div>
        <div class="field"><label>الشخص المسؤول</label>
          <input type="text" name="contactPerson" maxlength="200" value="${esc(contractor?.contact_person || '')}" placeholder="اسم مسؤول التواصل">
        </div>
        <div class="field"><label>الاسم التجاري (إن اختلف)</label>
          <input type="text" name="company" maxlength="200" value="${esc(contractor?.company || '')}" placeholder="الاسم التجاري">
        </div>
        <div class="field"><label>رقم التواصل</label>
          <input type="tel" name="phone" maxlength="50" value="${esc(contractor?.phone || '')}" placeholder="05xxxxxxxx">
        </div>
        <div class="field"><label>البريد الإلكتروني</label>
          <input type="email" name="email" maxlength="150" value="${esc(contractor?.email || '')}" placeholder="name@company.com">
        </div>
        <div class="field"><label>التخصص / نوع الأعمال</label>
          <input type="text" name="specialty" maxlength="150" value="${esc(contractor?.specialty || '')}" placeholder="تكييف، كهرباء، سباكة…">
        </div>
        <div class="field"><label>الحالة</label>
          <select name="status">
            ${(state.meta.contractorStatuses || []).map((s) => `<option value="${s.key}" ${s.key === (contractor?.status || 'active') ? 'selected' : ''}>${esc(s.ar)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>السجل التجاري</label>
          <input type="text" name="crNumber" maxlength="50" value="${esc(contractor?.cr_number || '')}" placeholder="رقم السجل التجاري">
        </div>
        <div class="field"><label>الرقم الضريبي</label>
          <input type="text" name="taxNumber" maxlength="50" value="${esc(contractor?.tax_number || '')}" placeholder="الرقم الضريبي (إن وجد)">
        </div>
        <div class="field span-2"><label>المواقع التي يقدم فيها خدماته</label>
          <div class="flex" style="gap:16px;flex-wrap:wrap;padding-top:4px">
            ${sites.map((s) => `<label class="checkbox"><input type="checkbox" name="serviceSites" value="${s.id}" ${serviceSites.includes(s.id) ? 'checked' : ''}> ${esc(s.nameAr)}</label>`).join('')}
          </div>
          <div class="hint">اتركها فارغة إن كان المقاول يخدم جميع المواقع.</div>
        </div>
        <div class="field span-2"><label>عنوان التواصل</label>
          <input type="text" name="address" maxlength="300" value="${esc(contractor?.address || '')}">
        </div>
        <div class="field span-2"><label>ملاحظات</label>
          <textarea name="notes" rows="3" maxlength="3000">${esc(contractor?.notes || '')}</textarea>
        </div>
      </div></form>`,
    footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
      <button type="submit" form="c-form" class="btn btn-primary" id="c-submit">${icon('check')} ${isEdit ? 'حفظ التعديلات' : 'إضافة المقاول'}</button>`,
  });
  m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);

  const form = m.body.querySelector('#c-form');
  const errBox = m.body.querySelector('#c-form-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const btn = m.foot.querySelector('#c-submit');
    const fd = new FormData(form);
    const body = Object.fromEntries(fd.entries());
    body.serviceSites = fd.getAll('serviceSites');
    setLoading(btn, true);
    try {
      const res = isEdit
        ? await api.patch(`/api/contractors/${contractor.id}`, body)
        : await api.post('/api/contractors', body);
      toast(res.message || 'تم الحفظ.', 'success');
      m.close();
      if (onDone) await onDone(res.contractor);
      if (!isEdit && res.contractor?.id && state.perms.canManageContracts) {
        openContractForm(null, onDone ? async () => { await onDone(res.contractor); } : null, { contractorId: res.contractor.id });
      }
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
      errorToast(err);
      setLoading(btn, false);
    }
  });
}

export async function render(el, ctx) {
  const canManage = state.perms.canManageContractors;
  const F = {
    status: ctx.query.status || '',
    q: ctx.query.q || '',
    page: Math.max(1, Number(ctx.query.page) || 1),
    size: Number(ctx.query.size) || 25,
  };

  el.innerHTML = `
    ${viewHeader({
      title: 'مقاولو الباطن',
      sub: 'ملفات كاملة لكل مقاول: العقود، الزيارات، أوامر العمل والمستندات.',
      actions: canManage ? `<button type="button" class="btn btn-primary" id="contractor-new">${icon('plus')} إضافة مقاول</button>` : '',
    })}
    <div class="kpi-grid mb-3" id="c-kpis"></div>
    <div class="toolbar">
      <div class="search-field">${icon('search')}
        <input type="search" id="c-search" placeholder="الاسم، الشركة، الجوال، التخصص…" value="${esc(F.q)}" autocomplete="off">
        <button type="button" class="row-icon-btn clear ${F.q ? '' : 'hidden'}" id="c-clear">${icon('x')}</button>
      </div>
    </div>
    <div class="segmented mb-3" id="c-tabs"></div>
    <div class="loading-line hidden mb-2" id="c-loading" style="border-radius:8px"></div>
    <section class="panel">
      <div class="table-wrap" id="c-table">
        <table class="data">
          <thead><tr><th>المقاول</th><th>التواصل</th><th>التخصص</th><th>العقود</th><th>أوامر نشطة</th><th>الزيارات</th><th>آخر زيارة</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${skeletonRows(9, 7)}</tbody>
        </table>
      </div>
      <div id="c-pager"></div>
    </section>`;

  const tabsEl = el.querySelector('#c-tabs');
  const tableEl = el.querySelector('#c-table');
  const pagerEl = el.querySelector('#c-pager');
  const loadingEl = el.querySelector('#c-loading');
  const searchEl = el.querySelector('#c-search');
  const clearBtn = el.querySelector('#c-clear');
  const kpisEl = el.querySelector('#c-kpis');

  function renderKpis(res) {
    const k = res.counts || {};
    const cc = res.contractCounts || {};
    const tiles = [
      { label: 'إجمالي المقاولين', value: k.all, iconName: 'contractors', tone: 'gold',
        foot: `نشط: <b class="mono">${fmtNum(k.active)}</b> · موقوف: <b class="mono">${fmtNum(k.suspended)}</b>` },
      { label: 'المقاولون المؤرشفون', value: k.archived, iconName: 'archive', tone: 'slate', foot: 'ملفات محفوظة دون حذف' },
      { label: 'إجمالي العقود', value: cc.all, iconName: 'contracts', tone: 'emerald',
        foot: `سارية: <b class="mono">${fmtNum(cc.active)}</b>` },
      { label: 'عقود منتهية أو مؤرشفة', value: (Number(cc.expired) || 0) + (Number(cc.archived) || 0),
        iconName: 'calendar', tone: 'orange',
        foot: `منتهية: <b class="mono">${fmtNum(cc.expired)}</b> · مؤرشفة: <b class="mono">${fmtNum(cc.archived)}</b>` },
    ];
    kpisEl.innerHTML = tiles.map((t) => `<div class="kpi" style="cursor:default">
      <div class="kpi-icon tone-${t.tone}">${icon(t.iconName)}</div>
      <div class="kpi-label">${esc(t.label)}</div>
      <div class="kpi-value mono">${fmtNum(t.value)}</div>
      <div class="kpi-foot">${t.foot}</div>
    </div>`).join('');
  }

  function renderTabs(counts = {}) {
    tabsEl.innerHTML = STATUS_TABS.map((t) => `<button type="button" class="seg-btn ${F.status === t.key ? 'active' : ''}" data-tab="${t.key}">
      ${esc(t.label)}${counts[t.key] !== undefined ? ` <span class="n">${fmtNum(counts[t.key])}</span>` : ''}</button>`).join('');
    tabsEl.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      F.status = b.dataset.tab; F.page = 1; load();
    }));
  }

  function renderRows(res) {
    if (!res.items.length) {
      tableEl.innerHTML = `<table class="data"><thead><tr><th>المقاولون</th></tr></thead><tbody><tr><td>
        ${emptyState({ iconName: 'contractors', title: 'لا يوجد مقاولون', sub: 'أضف أول مقاول باطن للبدء.', action: canManage ? '<button class="btn btn-primary" id="c-empty-add">إضافة مقاول</button>' : '' })}</td></tr></tbody></table>`;
      const add = tableEl.querySelector('#c-empty-add');
      if (add) add.addEventListener('click', () => openContractorForm(null, async () => { await load(); }));
      return;
    }
    tableEl.innerHTML = `<table class="data">
      <thead><tr><th>المقاول</th><th>التواصل</th><th>التخصص</th><th>العقود</th><th>أوامر نشطة</th><th>الزيارات</th><th>آخر زيارة</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${res.items.map((c) => `<tr class="clickable" data-id="${c.id}">
        <td><div class="flex-center gap-2">
          <div class="avatar sm" data-no-translate>${esc(initials(c.name))}</div>
          <div style="min-width:0"><div class="cell-main">${esc(c.name)}</div><div class="cell-sub">${esc(c.company || '')}</div></div>
        </div></td>
        <td><div class="cell-sub" style="font-size:11.5px">${c.phone ? esc(c.phone) : '—'}</div>
          <div class="cell-sub">${c.email ? esc(c.email) : ''}</div></td>
        <td>${esc(c.specialty || '—')}</td>
        <td class="num">${fmtNum(c.active_contracts)}<span class="cell-sub"> / ${fmtNum(c.contracts_count)}</span></td>
        <td class="num">${c.open_orders ? `<b style="color:var(--warning)">${fmtNum(c.open_orders)}</b>` : '0'}</td>
        <td class="num">${fmtNum(c.visits_count)}</td>
        <td class="cell-nowrap">${c.last_visit ? esc(fmtDayKey(c.last_visit)) : '—'}</td>
        <td>${contractorStatusBadge(c.status)}</td>
        <td class="cell-actions">
          <button type="button" class="row-icon-btn" data-open="${c.id}" title="ملف المقاول">${icon('chevron-left')}</button>
          ${canManage ? `<button type="button" class="row-icon-btn" data-edit="${c.id}" title="تعديل">${icon('edit')}</button>
          <button type="button" class="row-icon-btn danger" data-del="${c.id}" title="حذف">${icon('trash')}</button>` : ''}
        </td>
      </tr>`).join('')}</tbody></table>`;

    tableEl.querySelectorAll('tr[data-id]').forEach((tr) => {
      tr.addEventListener('click', (e) => { if (e.target.closest('button')) return; location.hash = `#/contractors/${tr.dataset.id}`; });
    });
    tableEl.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation(); location.hash = `#/contractors/${b.dataset.open}`;
    }));
    tableEl.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const c = res.items.find((x) => String(x.id) === b.dataset.edit);
      openContractorForm(c, async () => { await load(); });
    }));
    tableEl.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const c = res.items.find((x) => String(x.id) === b.dataset.del);
      const ok = await confirmDialog({
        title: 'حذف المقاول',
        message: `سيتم حذف ملف «${c?.name || ''}» نهائياً. لا يمكن الحذف إذا كان مرتبطاً بعقود أو زيارات أو أوامر عمل — يمكنك أرشفته بدلاً من ذلك.`,
        confirmText: 'حذف', danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/api/contractors/${b.dataset.del}`);
        toast('تم حذف المقاول.', 'success');
        load();
      } catch (err) { errorToast(err); }
    }));
  }

  async function load() {
    loadingEl.classList.remove('hidden');
    try {
      const res = await api.get(`/api/contractors${qstring({ status: F.status, q: F.q, page: F.page, size: F.size })}`);
      renderKpis(res);
      renderTabs(res.counts);
      renderRows(res);
      pagerEl.innerHTML = pagerHtml(res);
      bindPager(pagerEl, res, {
        onPage: (p) => { F.page = p; load(); },
        onSize: (s) => { F.size = s; F.page = 1; load(); },
      });
      const p = {};
      if (F.status) p.status = F.status;
      if (F.q) p.q = F.q;
      if (F.page > 1) p.page = F.page;
      if (F.size !== 25) p.size = F.size;
      history.replaceState(null, '', `#/contractors${qstring(p)}`);
    } catch (err) {
      errorToast(err);
      if (err?.status !== 401) tableEl.innerHTML = emptyState({ iconName: 'alert', title: 'تعذر تحميل المقاولين', sub: err.message });
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  const runSearch = debounce(() => { F.page = 1; load(); }, 420);
  searchEl.addEventListener('input', () => {
    F.q = searchEl.value.trim();
    clearBtn.classList.toggle('hidden', !F.q);
    runSearch();
  });
  clearBtn.addEventListener('click', () => {
    searchEl.value = ''; F.q = ''; F.page = 1; clearBtn.classList.add('hidden'); load();
  });
  const newBtn = el.querySelector('#contractor-new');
  if (newBtn) newBtn.addEventListener('click', () => openContractorForm(null, async () => { await load(); }));

  await load();
}
