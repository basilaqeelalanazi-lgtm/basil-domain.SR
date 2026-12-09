import { api, loadLookups, qstring, uploadAttachments } from '../api.js';
import { state } from '../state.js';
import { esc, icon, fmtNum, fmtDayKey, fmtMoney, debounce } from '../utils.js';
import {
  viewHeader, contractStatusBadge, expiryBadge, emptyState, skeletonRows, pagerHtml, bindPager,
  modal, confirmDialog, toast, errorToast, setLoading,
} from '../ui.js';

const TABS = [
  { key: '', label: 'الكل' },
  { key: 'active', label: 'سارية' },
  { key: 'draft', label: 'مسودة' },
  { key: 'archived', label: 'مؤرشفة' },
];

export async function openContractForm(contract, onDone, opts = {}) {
  const lookups = await loadLookups(true).catch(() => ({ contractors: [] }));
  const isEdit = !!contract;
  if (!(lookups.contractors || []).length) {
    toast('أضف مقاولاً واحداً على الأقل قبل إنشاء عقد.', 'error');
    return;
  }

  const presetContractor = contract?.contractor_id || opts.contractorId || '';
  const m = modal({
    title: isEdit ? 'تعديل العقد' : 'إضافة عقد جديد',
    sub: 'اربط العقد بمقاول الباطن وأرفق نسخته (PDF) — تُحفظ النسخة في «المستندات» داخل صفحة العقد.',
    size: 'wide',
    body: `<form id="k-form"><div id="k-form-error" class="alert alert-error hidden mb-3"></div>
      <div class="form-grid">
        <div class="field"><label>المقاول <span class="req">*</span></label>
          <select name="contractorId" required>
            <option value="">اختر المقاول…</option>
            ${(lookups.contractors || []).map((c) => `<option value="${c.id}" ${String(c.id) === String(presetContractor) ? 'selected' : ''}>${esc(c.name)}${c.company ? ' — ' + esc(c.company) : ''}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>رقم العقد <span class="req">*</span></label>
          <input type="text" name="number" maxlength="100" required value="${esc(contract?.number || '')}" placeholder="C-2026-001">
        </div>
        <div class="field span-2"><label>اسم العقد / نطاقه <span class="req">*</span></label>
          <input type="text" name="title" maxlength="300" required value="${esc(contract?.title || '')}" placeholder="عقد صيانة أنظمة التكييف">
        </div>
        <div class="field"><label>تاريخ البداية</label>
          <input type="date" name="startDate" value="${esc(contract?.start_date || '')}">
        </div>
        <div class="field"><label>تاريخ النهاية</label>
          <input type="date" name="endDate" value="${esc(contract?.end_date || '')}">
        </div>
        <div class="field"><label>قيمة العقد (ر.س)</label>
          <input type="number" name="value" min="0" step="0.01" value="${contract?.value ?? ''}">
        </div>
        <div class="field"><label>حالة العقد</label>
          <select name="status">
            ${(state.meta.contractStatuses || []).map((s) => `<option value="${s.key}" ${s.key === (contract?.status || 'active') ? 'selected' : ''}>${esc(s.ar)}</option>`).join('')}
          </select>
        </div>
        <div class="field span-2"><label>نطاق الأعمال</label>
          <textarea name="scope" rows="3" maxlength="5000" placeholder="وصف الأعمال والمواقع المشمولة بالعقد…">${esc(contract?.scope || '')}</textarea>
        </div>
        <div class="field span-2"><label>ملاحظات</label>
          <textarea name="notes" rows="2" maxlength="5000">${esc(contract?.notes || '')}</textarea>
        </div>
        <div class="field span-2"><label>نسخة العقد (PDF أو صور)</label>
          <input type="file" name="contractFiles" multiple accept=".pdf,application/pdf,image/*">
          <div class="hint">تُرفع بعد الحفظ وتظهر في تبويب «المستندات» داخل صفحة العقد للقراءة أو التنزيل.</div>
        </div>
      </div></form>`,
    footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
      <button type="submit" form="k-form" class="btn btn-primary" id="k-submit">${icon('check')} ${isEdit ? 'حفظ التعديلات' : 'إضافة العقد'}</button>`,
  });
  m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);

  const form = m.body.querySelector('#k-form');
  const errBox = m.body.querySelector('#k-form-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const btn = m.foot.querySelector('#k-submit');
    const fd = new FormData(form);
    const body = {
      contractorId: Number(fd.get('contractorId')) || null,
      number: String(fd.get('number') || '').trim(),
      title: String(fd.get('title') || '').trim(),
      startDate: fd.get('startDate') || null,
      endDate: fd.get('endDate') || null,
      value: fd.get('value') === '' ? null : Number(fd.get('value')),
      status: fd.get('status'),
      scope: fd.get('scope'),
      notes: fd.get('notes'),
    };
    setLoading(btn, true);
    try {
      const files = fd.getAll('contractFiles').filter((f) => f && f.size);
      const res = isEdit
        ? await api.patch(`/api/contracts/${contract.id}`, body)
        : await api.post('/api/contracts', body);
      if (files.length && res.contract?.id) {
        try {
          await uploadAttachments('contract', res.contract.id, files);
        } catch (upErr) {
          errorToast(new Error(`تم حفظ العقد، لكن تعذر رفع نسخة العقد: ${upErr.message}`));
        }
      }
      toast(res.message || 'تم الحفظ.', 'success');
      m.close();
      if (onDone) await onDone(res.contract);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
      errorToast(err);
      setLoading(btn, false);
    }
  });
}

export async function render(el, ctx) {
  const lookups = await loadLookups().catch(() => ({ contractors: [] }));
  const canManage = state.perms.canManageContracts;

  const F = {
    status: ctx.query.status || '',
    expiring: ctx.query.expiring === '1',
    contractorId: ctx.query.contractorId || '',
    q: ctx.query.q || '',
    page: Math.max(1, Number(ctx.query.page) || 1),
    size: Number(ctx.query.size) || 25,
  };

  el.innerHTML = `
    ${viewHeader({
      title: 'إدارة العقود',
      sub: 'متابعة العقود وتواريخ الانتهاء وربطها بأوامر العمل والزيارات.',
      actions: canManage ? `<button type="button" class="btn btn-primary" id="contract-new">${icon('plus')} عقد جديد</button>` : '',
    })}
    <div class="toolbar">
      <div class="search-field">${icon('search')}
        <input type="search" id="k-search" placeholder="رقم العقد، الاسم، المقاول، النطاق…" value="${esc(F.q)}" autocomplete="off">
        <button type="button" class="row-icon-btn clear ${F.q ? '' : 'hidden'}" id="k-clear">${icon('x')}</button>
      </div>
      <div class="spacer"></div>
      <button type="button" class="btn btn-sm" id="k-toggle-filters">${icon('filter')} فلاتر</button>
    </div>
    <div class="segmented mb-3" id="k-tabs"></div>
    <div class="filters-panel hidden" id="k-filters">
      <div class="filters-bar">
        <div class="field"><label>المقاول</label>
          <select id="kf-contractor"><option value="">كل المقاولين</option>
            ${(lookups.contractors || []).map((c) => `<option value="${c.id}" ${String(c.id) === String(F.contractorId) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <label class="checkbox" style="height:38px">
          <input type="checkbox" id="kf-expiring" ${F.expiring ? 'checked' : ''}> العقود القريبة من الانتهاء فقط
        </label>
        <button type="button" class="btn btn-sm" id="k-reset">${icon('refresh')} إعادة ضبط</button>
      </div>
    </div>
    <div class="chips mb-2" id="k-chips"></div>
    <div class="loading-line hidden mb-2" id="k-loading" style="border-radius:8px"></div>

    <section class="panel">
      <div class="table-wrap" id="k-table">
        <table class="data">
          <thead><tr><th>رقم العقد</th><th>المقاول</th><th>الفترة</th><th>القيمة</th><th>أوامر</th><th>الانتهاء</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${skeletonRows(8, 7)}</tbody>
        </table>
      </div>
      <div id="k-pager"></div>
    </section>`;

  const tabsEl = el.querySelector('#k-tabs');
  const tableEl = el.querySelector('#k-table');
  const pagerEl = el.querySelector('#k-pager');
  const chipsEl = el.querySelector('#k-chips');
  const loadingEl = el.querySelector('#k-loading');
  const searchEl = el.querySelector('#k-search');
  const clearBtn = el.querySelector('#k-clear');
  const filtersEl = el.querySelector('#k-filters');

  function renderTabs(counts = {}) {
    const n = (key) => (counts[key] !== undefined ? ` <span class="n">${fmtNum(counts[key])}</span>` : '');
    tabsEl.innerHTML = TABS.map((t) => `<button type="button" class="seg-btn ${!F.expiring && F.status === t.key ? 'active' : ''}" data-tab="${t.key}">${esc(t.label)}${n(t.key || 'all')}</button>`).join('')
      + `<button type="button" class="seg-btn ${F.expiring ? 'active' : ''}" data-expiring="1">${icon('alert', 'icon-sm')} تنتهي قريباً${n('expiring')}</button>`;
    tabsEl.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      F.status = b.dataset.tab; F.expiring = false; F.page = 1; load();
    }));
    tabsEl.querySelector('[data-expiring]').addEventListener('click', () => {
      F.expiring = !F.expiring; F.status = ''; F.page = 1; load();
    });
  }

  function renderChips() {
    const chips = [];
    const c = (lookups.contractors || []).find((x) => String(x.id) === String(F.contractorId));
    if (c) chips.push({ label: `المقاول: ${c.name}`, clear: () => { F.contractorId = ''; el.querySelector('#kf-contractor').value = ''; } });
    if (F.expiring) chips.push({ label: 'تنتهي قريباً', clear: () => { F.expiring = false; el.querySelector('#kf-expiring').checked = false; } });
    chipsEl.innerHTML = chips.length
      ? chips.map((ch, i) => `<span class="chip">${esc(ch.label)}<button type="button" data-chip="${i}">${icon('x')}</button></span>`).join('')
        + '<button type="button" class="btn btn-sm btn-ghost" id="k-chips-clear">مسح الكل</button>'
      : '';
    chipsEl.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => {
      chips[Number(b.dataset.chip)].clear(); F.page = 1; load();
    }));
    const all = chipsEl.querySelector('#k-chips-clear');
    if (all) all.addEventListener('click', () => {
      F.contractorId = ''; F.expiring = false; F.page = 1;
      el.querySelector('#kf-contractor').value = ''; el.querySelector('#kf-expiring').checked = false;
      load();
    });
  }

  function renderRows(res) {
    if (!res.items.length) {
      const noContractors = !(lookups.contractors || []).length;
      const pristine = !F.q && !F.status && !F.expiring && !F.contractorId;
      let state;
      if (noContractors && pristine) {
        state = emptyState({
          iconName: 'contractors',
          title: 'لا يوجد مقاولون بعد',
          sub: 'العقود تُربط بمقاولي الباطن. أضف مقاولاً أولاً ثم أنشئ له عقداً.',
          action: canManage ? '<a class="btn btn-primary" href="#/contractors">إضافة مقاول</a>' : '',
        });
      } else {
        state = emptyState({
          iconName: 'contracts',
          title: 'لا توجد عقود',
          sub: 'أضف عقداً جديداً أو غيّر الفلاتر.',
          action: canManage ? '<button class="btn btn-primary" id="k-empty-add">عقد جديد</button>' : '',
        });
      }
      tableEl.innerHTML = `<table class="data"><thead><tr><th>العقود</th></tr></thead><tbody><tr><td>${state}</td></tr></tbody></table>`;
      const add = tableEl.querySelector('#k-empty-add');
      if (add) add.addEventListener('click', () => openContractForm(null, async () => { await load(); }));
      return;
    }
    tableEl.innerHTML = `<table class="data">
      <thead><tr><th>رقم العقد</th><th>المقاول</th><th>الفترة</th><th>القيمة</th><th>أوامر</th><th>الانتهاء</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${res.items.map((k) => `<tr class="clickable" data-id="${k.id}">
        <td><div class="cell-main mono">${esc(k.number)}</div><div class="cell-sub">${esc(k.title)}</div></td>
        <td>${esc(k.contractor_name)}<div class="cell-sub">${esc(k.contractor_company || '')}</div></td>
        <td class="cell-nowrap fs-11">${esc(fmtDayKey(k.start_date))}<br><span class="text-muted">إلى</span> ${esc(fmtDayKey(k.end_date))}</td>
        <td class="cell-nowrap">${esc(fmtMoney(k.value))}</td>
        <td class="num">${fmtNum(k.orders_count)}</td>
        <td>${expiryBadge(k)}</td>
        <td>${contractStatusBadge(k.status)}</td>
        <td class="cell-actions">
          <button type="button" class="row-icon-btn" data-open="${k.id}" title="تفاصيل">${icon('chevron-left')}</button>
          ${canManage ? `<button type="button" class="row-icon-btn" data-edit="${k.id}" title="تعديل">${icon('edit')}</button>
          <button type="button" class="row-icon-btn danger" data-del="${k.id}" title="حذف">${icon('trash')}</button>` : ''}
        </td>
      </tr>`).join('')}</tbody></table>`;

    tableEl.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      location.hash = `#/contracts/${tr.dataset.id}`;
    }));
    tableEl.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation(); location.hash = `#/contracts/${b.dataset.open}`;
    }));
    tableEl.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const k = res.items.find((x) => String(x.id) === b.dataset.edit);
      openContractForm(k, async () => { await load(); });
    }));
    tableEl.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const k = res.items.find((x) => String(x.id) === b.dataset.del);
      const ok = await confirmDialog({
        title: 'حذف العقد',
        message: `سيتم حذف العقد «${k?.number || ''}» ومرفقاته نهائياً. لا يمكن حذف عقد مرتبط بأوامر عمل — يمكنك أرشفته بدلاً من ذلك.`,
        confirmText: 'حذف', danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/api/contracts/${b.dataset.del}`);
        toast('تم حذف العقد.', 'success');
        load();
      } catch (err) { errorToast(err); }
    }));
  }

  async function load() {
    loadingEl.classList.remove('hidden');
    try {
      const res = await api.get(`/api/contracts${qstring({
        status: F.expiring ? '' : F.status, expiring: F.expiring ? '1' : '', contractorId: F.contractorId,
        q: F.q, page: F.page, size: F.size,
      })}`);
      renderTabs(res.counts);
      renderRows(res);
      pagerEl.innerHTML = pagerHtml(res);
      bindPager(pagerEl, res, {
        onPage: (p) => { F.page = p; load(); },
        onSize: (s) => { F.size = s; F.page = 1; load(); },
      });
      renderChips();
      const p = {};
      if (F.status) p.status = F.status;
      if (F.expiring) p.expiring = '1';
      if (F.contractorId) p.contractorId = F.contractorId;
      if (F.q) p.q = F.q;
      if (F.page > 1) p.page = F.page;
      if (F.size !== 25) p.size = F.size;
      history.replaceState(null, '', `#/contracts${qstring(p)}`);
    } catch (err) {
      errorToast(err);
      if (err?.status !== 401) tableEl.innerHTML = emptyState({ iconName: 'alert', title: 'تعذر تحميل العقود', sub: err.message });
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  function resetFilters() {
    F.status = ''; F.expiring = false; F.contractorId = ''; F.q = ''; F.page = 1;
    searchEl.value = ''; clearBtn.classList.add('hidden');
    el.querySelector('#kf-contractor').value = '';
    el.querySelector('#kf-expiring').checked = false;
    load();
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
  el.querySelector('#k-toggle-filters').addEventListener('click', () => filtersEl.classList.toggle('hidden'));
  el.querySelector('#kf-contractor').addEventListener('change', (e) => { F.contractorId = e.target.value; F.page = 1; load(); });
  el.querySelector('#kf-expiring').addEventListener('change', (e) => { F.expiring = e.target.checked; F.page = 1; load(); });
  el.querySelector('#k-reset').addEventListener('click', resetFilters);
  const newBtn = el.querySelector('#contract-new');
  if (newBtn) newBtn.addEventListener('click', () => openContractForm(null, async () => { await load(); }));

  await load();
}
