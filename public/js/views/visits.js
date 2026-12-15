import { api, loadLookups, qstring, uploadAttachments } from '../api.js';
import { dataText, deptLabel } from '../i18n.js';
import { state, siteName, siteShort, visitSites, visitSitesShort, visitSitesName, metaLabel } from '../state.js';
import { esc, icon, fmtNum, fmtDayKey, fmtDateTime, fmtTime, todayKey, debounce, initials } from '../utils.js';
import {
  viewHeader, visitStatusBadge, statusBadge, emptyState, skeletonRows, pagerHtml, bindPager,
  modal, confirmDialog, toast, errorToast, setLoading, attachmentsSection,
} from '../ui.js';

function allowedSites() {
  return state.user.role === 'admin'
    ? state.meta.sites
    : state.meta.sites.filter((s) => (state.user.allowedSites || []).includes(s.id));
}

export async function openVisitForm(visit, prefill = {}, opts = {}) {
  if (!state.perms.canVisitCreate && !visit) { toast('ليست لديك صلاحية تسجيل الزيارات.', 'error'); return; }
  const lookups = await loadLookups(true).catch(() => ({ contractors: [] }));
  const sites = opts.sites || allowedSites();
  const isSchedule = !visit && !!prefill.scheduled;

  let woInfo = null;
  const initialWo = visit?.work_order_id || prefill.workOrderId || '';
  if (initialWo) {
    try {
      const d = await api.get(`/api/work-orders/${initialWo}`);
      woInfo = d.order;
    } catch (_) { woInfo = null; }
  }

  const m = modal({
    title: visit ? 'تعديل الزيارة' : (isSchedule ? 'جدولة زيارة مقاول' : 'تسجيل زيارة مقاول'),
    sub: visit
      ? `تحديث زيارة بتاريخ ${fmtDayKey(visit.visit_date)}`
      : (isSchedule ? 'حدد المقاول والتاريخ والوقت لحفظ الموعد في الجدول.' : 'املأ بيانات الزيارة واربطها بأمر عمل إن لزم.'),
    size: 'wide',
    body: `<form id="v-form"><div id="v-form-error" class="alert alert-error hidden mb-3"></div>
      <div class="form-grid">
        <div class="field"><label>المقاول <span class="req">*</span></label>
          <select name="contractorId" id="v-contractor" required>
            <option value="">اختر المقاول…</option>
            ${(lookups.contractors || []).map((c) => `<option value="${c.id}" ${String(c.id) === String(visit?.contractor_id || prefill.contractorId || '') ? 'selected' : ''}>${esc(c.name)}${c.company ? ' — ' + esc(c.company) : ''}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>المواقع <span class="req">*</span></label>
          <div class="flex" style="gap:16px;flex-wrap:wrap;padding-top:4px">
            ${sites.map((s) => {
              const initial = visit ? visitSites(visit) : [];
              const checked = initial.length
                ? initial.includes(s.id)
                : (woInfo ? s.id === woInfo.site_id : s.id === sites[0]?.id);
              return `<label class="checkbox"><input type="checkbox" name="siteIds" value="${s.id}" ${checked ? 'checked' : ''}> ${esc(s.nameAr)}</label>`;
            }).join('')}
          </div>
          <div class="hint">يمكن اختيار الموقعين معاً إذا شملت الزيارة العيون والظهران.</div>
        </div>
        <div class="field"><label>العقد المرتبط</label>
          <select name="contractId" id="v-contract"><option value="">بدون عقد</option></select>
          <div class="hint">عقود المقاول المختار فقط.</div>
        </div>
        <div class="field span-2"><label>أمر العمل المرتبط</label>
          <div class="wo-picker">
            <div id="v-wo-chip" class="mb-2"></div>
            <input type="text" id="v-wo-search" placeholder="ابحث برقم الأمر أو الوصف…" autocomplete="off">
            <input type="hidden" id="v-wo-id" value="${visit?.work_order_id || prefill.workOrderId || ''}">
            <div class="wo-picker-results hidden" id="v-wo-results"></div>
          </div>
          <div class="hint">اتركه فارغاً لتسجيل زيارة عامة غير مرتبطة بأمر عمل.</div>
        </div>
        <div class="field"><label>تاريخ الزيارة <span class="req">*</span></label>
          <input type="date" name="visitDate" value="${esc(visit?.visit_date || prefill.visitDate || todayKey())}" required>
        </div>
        <div class="field"><label>وقت الزيارة</label>
          <input type="time" name="visitTime" value="${esc(visit?.visit_time || prefill.visitTime || '')}">
        </div>
        <div class="field"><label>المنفّذون من المقاول</label>
          <input type="text" name="representatives" maxlength="500" value="${esc(visit?.representatives || '')}" placeholder="أسماء الفنيين أو أرقامهم">
        </div>
        <div class="field"><label>الموقع / التحويلة</label>
          <input type="text" name="location" maxlength="300" value="${esc(visit?.location || '')}" placeholder="المكان الذي تمت زيارته">
        </div>
        <div class="field span-2"><label>الأعمال المنفذة</label>
          <textarea name="workDone" rows="3" maxlength="5000" placeholder="وصف الأعمال التي تمت خلال الزيارة…">${esc(visit?.work_done || '')}</textarea>
        </div>
        <div class="field span-2"><label>ملاحظات وتوصيات</label>
          <textarea name="notes" rows="2" maxlength="5000" placeholder="ملاحظات، توصيات، قطع غيار مطلوبة…">${esc(visit?.notes || '')}</textarea>
        </div>
        <div class="field"><label>حالة الزيارة</label>
          <select name="status">
            ${(state.meta.visitStatuses || []).map((s) => `<option value="${s.key}" ${s.key === (visit?.status || 'pending') ? 'selected' : ''}>${esc(s.ar)}</option>`).join('')}
          </select>
        </div>
        <div class="field span-2"><label>تقرير الزيارة (PDF أو صور)</label>
          <input type="file" name="reportFiles" multiple accept=".pdf,application/pdf,image/*">
          <div class="hint">يُرفع بعد حفظ الزيارة ويظهر في تبويب «تقرير الزيارة والمرفقات» داخل تفاصيل الزيارة — منفصل عن مرفقات العقود وأوامر العمل.</div>
        </div>
      </div>
    </form>`,
    footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
      <button type="submit" form="v-form" class="btn btn-primary" id="v-submit">${icon('check')} ${visit ? 'حفظ التعديلات' : (isSchedule ? 'حفظ الموعد' : 'تسجيل الزيارة')}</button>`,
  });
  m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);

  const form = m.body.querySelector('#v-form');
  const errBox = m.body.querySelector('#v-form-error');
  const woHidden = m.body.querySelector('#v-wo-id');
  const woChip = m.body.querySelector('#v-wo-chip');
  const woSearch = m.body.querySelector('#v-wo-search');
  const woResults = m.body.querySelector('#v-wo-results');
  const siteChecks = [...m.body.querySelectorAll('input[name="siteIds"]')];
  const contractSel = m.body.querySelector('#v-contract');
  const contractorSel = form.querySelector('[name="contractorId"]');

  function renderContracts(contractorId, selected) {
    const list = (lookups.contracts || []).filter((c) => !contractorId || String(c.contractor_id) === String(contractorId));
    const opts = list.map((c) => `<option value="${c.id}">${esc(c.number)} — ${esc(c.title)}</option>`);
    if (selected && !list.some((c) => String(c.id) === String(selected))) {
      opts.unshift(`<option value="${selected}">${esc(visit?.contract_number || `عقد #${selected}`)}</option>`);
    }
    contractSel.innerHTML = '<option value="">بدون عقد</option>' + opts.join('');
    if (selected) contractSel.value = String(selected);
    else if (list.length === 1) contractSel.value = String(list[0].id);
  }
  renderContracts(visit?.contractor_id || prefill.contractorId || '', visit?.contract_id || prefill.contractId || '');
  contractorSel.addEventListener('change', () => renderContracts(contractorSel.value, ''));

  function setWo(wo) {
    woHidden.value = wo ? String(wo.id) : '';
    woChip.innerHTML = wo
      ? `<span class="picked-chip">${icon('orders', 'icon-sm')} #${esc(wo.wo_number)} — ${esc((dataText(wo.description, wo.description_en)).slice(0, 50))}
           <button type="button" id="v-wo-clear" title="إزالة">${icon('x')}</button></span>`
      : '';
    if (wo) {
      const box = siteChecks.find((c) => c.value === wo.site_id);
      if (box) box.checked = true;
    }
    const clear = woChip.querySelector('#v-wo-clear');
    if (clear) clear.addEventListener('click', () => { setWo(null); woSearch.value = ''; });
    woResults.classList.add('hidden');
    woSearch.value = '';
  }
  if (woInfo) setWo(woInfo);

  const searchWo = debounce(async () => {
    const q = woSearch.value.trim();
    if (!q) { woResults.classList.add('hidden'); woResults.innerHTML = ''; return; }
    try {
      const res = await api.get(`/api/work-orders${qstring({ q, status: 'active', size: 8 })}`);
      if (!res.items.length) {
        woResults.innerHTML = '<div style="padding:10px;color:var(--muted);font-size:12px">لا توجد أوامر مطابقة.</div>';
      } else {
        woResults.innerHTML = res.items.map((w) => `<button type="button" data-pick="${w.id}">
          <span class="mono" style="font-weight:700">#${esc(w.wo_number)}</span> — ${esc((dataText(w.description, w.description_en)).slice(0, 80))}
          <div class="fs-11 text-muted">${esc(deptLabel(w.department) || dataText(w.department, w.department_en))} · ${esc(siteShort(w.site_id))}</div>
        </button>`).join('');
        woResults.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
          const wo = res.items.find((x) => String(x.id) === b.dataset.pick);
          if (wo) setWo(wo);
        }));
      }
      woResults.classList.remove('hidden');
    } catch (err) { errorToast(err); }
  }, 320);
  woSearch.addEventListener('input', searchWo);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const btn = m.foot.querySelector('#v-submit');
    const fd = new FormData(form);
    if (!fd.get('contractorId')) { errBox.textContent = 'يجب اختيار المقاول.'; errBox.classList.remove('hidden'); return; }
    const siteIds = siteChecks.filter((c) => c.checked).map((c) => c.value);
    if (!siteIds.length) { errBox.textContent = 'يجب اختيار موقع واحد على الأقل.'; errBox.classList.remove('hidden'); return; }
    const body = {
      contractorId: Number(fd.get('contractorId')),
      contractId: fd.get('contractId') ? Number(fd.get('contractId')) : null,
      siteIds,
      workOrderId: woHidden.value ? Number(woHidden.value) : null,
      visitDate: fd.get('visitDate'),
      visitTime: fd.get('visitTime') || null,
      representatives: fd.get('representatives'),
      location: fd.get('location'),
      workDone: fd.get('workDone'),
      notes: fd.get('notes'),
      status: fd.get('status'),
    };
    setLoading(btn, true);
    try {
      const files = fd.getAll('reportFiles').filter((f) => f && f.size);
      const res = visit
        ? await api.patch(`/api/visits/${visit.id}`, body)
        : await api.post('/api/visits', body);
      if (files.length && res.visit?.id) {
        try {
          await uploadAttachments('visit', res.visit.id, files);
        } catch (upErr) {
          errorToast(new Error(`تم حفظ الزيارة، لكن تعذر رفع تقرير الزيارة: ${upErr.message}`));
        }
      }
      toast(res.message || 'تم حفظ الزيارة.', 'success');
      m.close();
      if (opts.onSaved) await opts.onSaved(res);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
      errorToast(err);
      setLoading(btn, false);
    }
  });
}

export async function render(el, ctx) {
  const lookups = await loadLookups().catch(() => ({ contractors: [], contracts: [] }));
  const sites = allowedSites();

  const F = {
    status: ctx.query.status || 'all',
    q: ctx.query.q || '',
    contractorId: ctx.query.contractorId || '',
    contractId: ctx.query.contractId || '',
    workOrderId: ctx.query.workOrderId || '',
    site: ctx.query.site || '',
    from: ctx.query.from || '',
    to: ctx.query.to || '',
    page: Math.max(1, Number(ctx.query.page) || 1),
    size: Number(ctx.query.size) || 25,
  };

  const canCreate = state.perms.canVisitCreate;
  const canEdit = state.perms.canVisitEdit;
  const canDelete = state.perms.canVisitDelete;

  el.innerHTML = `
    ${viewHeader({
      title: 'زيارات مقاولي الباطن',
      sub: 'تسجيل الزيارات وربطها بأوامر العمل والمقاولين مع حفظ التقارير والمرفقات.',
      actions: `<a class="btn" href="#/visits/schedule">${icon('calendar')} جدول الزيارات</a>`
        + (canCreate ? `<button type="button" class="btn btn-primary" id="visit-new">${icon('plus')} تسجيل زيارة</button>` : ''),
    })}
    <div class="toolbar">
      <div class="search-field">${icon('search')}
        <input type="search" id="v-search" placeholder="ابحث بالمقاول، الأعمال، المنفّذين، رقم الأمر…" value="${esc(F.q)}" autocomplete="off">
        <button type="button" class="row-icon-btn clear ${F.q ? '' : 'hidden'}" id="v-clear">${icon('x')}</button>
      </div>
      <div class="spacer"></div>
      <button type="button" class="btn btn-sm" id="v-toggle-filters">${icon('filter')} فلاتر</button>
    </div>

    <div class="segmented mb-3" id="v-tabs"></div>
    <div class="filters-panel hidden" id="v-filters">
      <div class="filters-bar">
        <div class="field"><label>المقاول</label>
          <select id="vf-contractor"><option value="">كل المقاولين</option>
            ${(lookups.contractors || []).map((c) => `<option value="${c.id}" ${String(c.id) === String(F.contractorId) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>الموقع</label>
          <select id="vf-site"><option value="">كل المواقع</option>
            ${sites.map((s) => `<option value="${s.id}" ${s.id === F.site ? 'selected' : ''}>${esc(s.nameAr)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>العقد</label>
          <select id="vf-contract"><option value="">كل العقود</option>
            ${(lookups.contracts || []).map((c) => `<option value="${c.id}" ${String(c.id) === String(F.contractId) ? 'selected' : ''}>${esc(c.number)} — ${esc(c.title)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>من تاريخ</label><input type="date" id="vf-from" value="${esc(F.from)}"></div>
        <div class="field"><label>إلى تاريخ</label><input type="date" id="vf-to" value="${esc(F.to)}"></div>
        <button type="button" class="btn btn-sm" id="v-reset">${icon('refresh')} إعادة ضبط</button>
      </div>
    </div>

    <div class="chips mb-2" id="v-chips"></div>
    <div class="loading-line hidden mb-2" id="v-loading" style="border-radius:8px"></div>

    <section class="panel">
      <div class="table-wrap" id="v-table">
        <table class="data">
          <thead><tr><th>التاريخ</th><th>المقاول</th><th>العقد</th><th>أمر العمل</th><th>الأعمال المنفذة</th><th>الموقع</th><th>الحالة</th><th>المرفقات</th><th></th></tr></thead>
          <tbody>${skeletonRows(8, 9)}</tbody>
        </table>
      </div>
      <div id="v-pager"></div>
    </section>`;

  const tabsEl = el.querySelector('#v-tabs');
  const tableEl = el.querySelector('#v-table');
  const pagerEl = el.querySelector('#v-pager');
  const chipsEl = el.querySelector('#v-chips');
  const loadingEl = el.querySelector('#v-loading');
  const searchEl = el.querySelector('#v-search');
  const clearBtn = el.querySelector('#v-clear');
  const filtersEl = el.querySelector('#v-filters');

  function hashFor() {
    const p = {};
    if (F.status !== 'all') p.status = F.status;
    if (F.q) p.q = F.q;
    if (F.contractorId) p.contractorId = F.contractorId;
    if (F.contractId) p.contractId = F.contractId;
    if (F.workOrderId) p.workOrderId = F.workOrderId;
    if (F.site) p.site = F.site;
    if (F.from) p.from = F.from;
    if (F.to) p.to = F.to;
    if (F.page > 1) p.page = F.page;
    if (F.size !== 25) p.size = F.size;
    return `#/visits${qstring(p)}`;
  }

  function renderTabs(counts = {}) {
    const tabs = [
      { key: 'all', label: 'الكل', n: counts.all },
      ...(state.meta.visitStatuses || []).map((s) => ({ key: s.key, label: s.ar, n: counts[s.key] })),
    ];
    tabsEl.innerHTML = tabs.map((t) => `<button type="button" class="seg-btn ${F.status === t.key ? 'active' : ''}" data-tab="${t.key}">
      ${esc(t.label)}${t.n !== undefined ? ` <span class="n">${fmtNum(t.n)}</span>` : ''}</button>`).join('');
    tabsEl.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      F.status = b.dataset.tab; F.page = 1; load();
    }));
  }

  function renderChips() {
    const chips = [];
    const c = (lookups.contractors || []).find((x) => String(x.id) === String(F.contractorId));
    if (c) chips.push({ label: `المقاول: ${c.name}`, clear: () => { F.contractorId = ''; el.querySelector('#vf-contractor').value = ''; } });
    if (F.contractId) {
      const k = (lookups.contracts || []).find((x) => String(x.id) === String(F.contractId));
      chips.push({ label: `العقد: ${k ? k.number : F.contractId}`, clear: () => { F.contractId = ''; el.querySelector('#vf-contract').value = ''; } });
    }
    if (F.workOrderId) chips.push({ label: `أمر عمل #${F.workOrderId}`, clear: () => { F.workOrderId = ''; } });
    if (F.site) chips.push({ label: `الموقع: ${siteName(F.site)}`, clear: () => { F.site = ''; el.querySelector('#vf-site').value = ''; } });
    if (F.from) chips.push({ label: `من: ${fmtDayKey(F.from)}`, clear: () => { F.from = ''; el.querySelector('#vf-from').value = ''; } });
    if (F.to) chips.push({ label: `إلى: ${fmtDayKey(F.to)}`, clear: () => { F.to = ''; el.querySelector('#vf-to').value = ''; } });

    chipsEl.innerHTML = chips.length
      ? chips.map((chip, i) => `<span class="chip">${esc(chip.label)}<button type="button" data-chip="${i}">${icon('x')}</button></span>`).join('')
        + '<button type="button" class="btn btn-sm btn-ghost" id="v-chips-clear">مسح الكل</button>'
      : '';
    chipsEl.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => {
      chips[Number(b.dataset.chip)].clear(); F.page = 1; load();
    }));
    const all = chipsEl.querySelector('#v-chips-clear');
    if (all) all.addEventListener('click', () => {
      F.contractorId = ''; F.contractId = ''; F.workOrderId = ''; F.site = ''; F.from = ''; F.to = ''; F.page = 1;
      el.querySelector('#vf-contractor').value = ''; el.querySelector('#vf-contract').value = ''; el.querySelector('#vf-site').value = '';
      el.querySelector('#vf-from').value = ''; el.querySelector('#vf-to').value = '';
      load();
    });
  }

  function renderRows(res) {
    if (!res.items.length) {
      tableEl.innerHTML = `<table class="data"><thead><tr><th>الزيارات</th></tr></thead><tbody><tr><td>
        ${emptyState({ iconName: 'visits', title: 'لا توجد زيارات', sub: 'لم يتم العثور على زيارات مطابقة للفلاتر.' })}</td></tr></tbody></table>`;
      return;
    }
    tableEl.innerHTML = `<table class="data">
      <thead><tr><th>التاريخ</th><th>المقاول</th><th>العقد</th><th>أمر العمل</th><th>الأعمال المنفذة</th><th>الموقع</th><th>الحالة</th><th>المرفقات</th><th></th></tr></thead>
      <tbody>${res.items.map((v) => `<tr class="clickable" data-id="${v.id}">
        <td class="cell-nowrap"><div class="cell-main" style="font-size:12.5px">${esc(fmtDayKey(v.visit_date))}</div>
          ${v.visit_time ? `<div class="cell-sub">${esc(fmtTime(v.visit_time))}</div>` : ''}</td>
        <td><div class="cell-main" style="font-size:12.5px">${esc(v.contractor_name)}</div>
          <div class="cell-sub">${esc(v.contractor_company || '')}</div></td>
        <td class="cell-nowrap">${v.contract_number ? `<span class="badge badge-soft mono" title="العقد المرتبط">${esc(v.contract_number)}</span>` : '<span class="text-muted fs-11">—</span>'}</td>
        <td>${v.wo_number ? `<span class="badge badge-soft mono">#${esc(v.wo_number)}</span>` : '<span class="text-muted fs-11">زيارة عامة</span>'}</td>
        <td><div class="cell-desc">${esc(v.work_done || '—')}</div>
          ${v.representatives ? `<div class="cell-sub">${esc(v.representatives)}</div>` : ''}</td>
        <td class="cell-nowrap">${esc(visitSitesShort(v))}</td>
        <td>${visitStatusBadge(v.status)}</td>
        <td><button type="button" class="att-quick" data-att="${v.id}" title="مرفقات الزيارة — عرض أو رفع">${icon('paperclip')}<span>${fmtNum(v.attachments_count)}</span></button></td>
        <td class="cell-actions">
          <button type="button" class="row-icon-btn" data-open="${v.id}" title="عرض">${icon('chevron-left')}</button>
          ${canEdit ? `<button type="button" class="row-icon-btn" data-edit="${v.id}" title="تعديل">${icon('edit')}</button>` : ''}
          ${canDelete ? `<button type="button" class="row-icon-btn danger" data-del="${v.id}" title="حذف">${icon('trash')}</button>` : ''}
        </td>
      </tr>`).join('')}</tbody></table>`;

    tableEl.querySelectorAll('tr[data-id]').forEach((tr) => {
      tr.addEventListener('click', (e) => { if (e.target.closest('button')) return; openDetail(Number(tr.dataset.id)); });
    });
    tableEl.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation(); openDetail(Number(b.dataset.open));
    }));
    tableEl.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      try { const d = await api.get(`/api/visits/${b.dataset.edit}`); openForm(d.visit); } catch (err) { errorToast(err); }
    }));
    tableEl.querySelectorAll('[data-att]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation(); openAttachments(Number(b.dataset.att));
    }));
    tableEl.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await confirmDialog({
        title: 'حذف الزيارة', message: 'سيتم حذف الزيارة ومرفقاتها نهائياً. هل تريد المتابعة؟',
        confirmText: 'حذف', danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/api/visits/${b.dataset.del}`);
        toast('تم حذف الزيارة.', 'success');
        load();
      } catch (err) { errorToast(err); }
    }));
  }

  async function load() {
    loadingEl.classList.remove('hidden');
    try {
      const res = await api.get(`/api/visits${qstring({
        status: F.status, q: F.q, contractorId: F.contractorId, contractId: F.contractId, workOrderId: F.workOrderId,
        site: F.site, from: F.from, to: F.to, page: F.page, size: F.size,
      })}`);
      renderTabs(res.counts);
      renderRows(res);
      pagerEl.innerHTML = pagerHtml(res);
      bindPager(pagerEl, res, {
        onPage: (p) => { F.page = p; load(); },
        onSize: (s) => { F.size = s; F.page = 1; load(); },
      });
      renderChips();
      history.replaceState(null, '', hashFor());
    } catch (err) {
      errorToast(err);
      if (err?.status !== 401) tableEl.innerHTML = emptyState({ iconName: 'alert', title: 'تعذر تحميل الزيارات', sub: err.message });
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  function resetFilters() {
    F.status = 'all'; F.q = ''; F.contractorId = ''; F.contractId = ''; F.workOrderId = ''; F.site = ''; F.from = ''; F.to = ''; F.page = 1;
    searchEl.value = ''; clearBtn.classList.add('hidden');
    el.querySelector('#vf-contractor').value = '';
    el.querySelector('#vf-contract').value = '';
    el.querySelector('#vf-site').value = '';
    el.querySelector('#vf-from').value = '';
    el.querySelector('#vf-to').value = '';
    load();
  }

  const runSearch = debounce(() => { F.page = 1; load(); }, 420);
  searchEl.addEventListener('input', () => {
    F.q = searchEl.value.trim();
    clearBtn.classList.toggle('hidden', !F.q);
    runSearch();
  });
  clearBtn.addEventListener('click', () => {
    searchEl.value = ''; F.q = ''; F.page = 1; clearBtn.classList.add('hidden'); load(); searchEl.focus();
  });

  el.querySelector('#v-toggle-filters').addEventListener('click', () => filtersEl.classList.toggle('hidden'));
  el.querySelector('#vf-contractor').addEventListener('change', (e) => { F.contractorId = e.target.value; F.page = 1; load(); });
  el.querySelector('#vf-contract').addEventListener('change', (e) => { F.contractId = e.target.value; F.page = 1; load(); });
  el.querySelector('#vf-site').addEventListener('change', (e) => { F.site = e.target.value; F.page = 1; load(); });
  el.querySelector('#vf-from').addEventListener('change', (e) => { F.from = e.target.value; F.page = 1; load(); });
  el.querySelector('#vf-to').addEventListener('change', (e) => { F.to = e.target.value; F.page = 1; load(); });
  el.querySelector('#v-reset').addEventListener('click', resetFilters);

  const newBtn = el.querySelector('#visit-new');
  if (newBtn) newBtn.addEventListener('click', () => openForm(null, {}));

  /* ---------- مرفقات الزيارة السريعة ---------- */
  async function openAttachments(id) {
    let onLive = null;
    const m = modal({
      title: 'مرفقات الزيارة', size: 'normal',
      body: '<div class="skeleton" style="height:160px"></div>',
      footer: '<button class="btn" data-close>إغلاق</button>',
      onClose: () => { if (onLive) window.removeEventListener('mithaq:live', onLive); },
    });
    m.foot.querySelector('[data-close]').addEventListener('click', m.close);

    async function paint() {
      try {
        const d = await api.get(`/api/visits/${id}`);
        if (!m.overlay.isConnected) return;
        m.body.innerHTML = `
          <div class="fs-12 text-muted mb-3">${esc(fmtDayKey(d.visit.visit_date))} · ${esc(d.visit.contractor_name)}</div>
          <div id="va-att"></div>`;
        attachmentsSection(m.body.querySelector('#va-att'), {
          entityType: 'visit',
          entityId: id,
          items: d.attachments,
          reload: async () => { await paint(); await load(); },
        });
      } catch (err) { errorToast(err); m.close(); }
    }
    onLive = () => { if (m.overlay.isConnected) paint(); };
    window.addEventListener('mithaq:live', onLive);
    await paint();
  }

  /* ---------- تفاصيل الزيارة ---------- */
  async function openDetail(id) {
    let onLive = null;
    const m = modal({
      title: 'تفاصيل زيارة مقاول', size: 'wide', body: '<div class="skeleton" style="height:240px"></div>',
      footer: `<button class="btn" data-close>إغلاق</button>`,
      onClose: () => { if (onLive) window.removeEventListener('mithaq:live', onLive); },
    });
    m.foot.querySelector('[data-close]').addEventListener('click', m.close);

    async function paint() {
      try {
        const d = await api.get(`/api/visits/${id}`);
        if (!m.overlay.isConnected) return;
        const v = d.visit;
        m.body.innerHTML = `
          <div class="flex-center gap-2 mb-3" style="flex-wrap:wrap">
            ${visitStatusBadge(v.status)}
            ${d.order ? `<a class="badge badge-soft mono" href="#/work-orders/${d.order.id}" data-nav>#${esc(d.order.wo_number)}</a>` : '<span class="badge badge-soft">زيارة عامة</span>'}
            <span class="fs-11 text-muted">${esc(fmtDateTime(v.created_at))}</span>
            <div class="spacer" style="flex:1"></div>
            <a class="btn btn-sm" href="#/contractors/${d.contractor.id}" data-nav>${icon('contractors')} ملف المقاول</a>
            ${canEdit ? `<button type="button" class="btn btn-sm" id="vd-edit">${icon('edit')} تعديل</button>` : ''}
            ${canDelete ? `<button type="button" class="btn btn-sm btn-danger" id="vd-del">${icon('trash')} حذف</button>` : ''}
          </div>
          <div class="info-grid">
            <div class="info-item"><div class="k">المقاول</div><div class="v">${esc(v.contractor_name)}</div>
              <div class="cell-sub">${esc(v.contractor_company || '')}</div></div>
            <div class="info-item"><div class="k">التاريخ والوقت</div><div class="v">${esc(fmtDayKey(v.visit_date))}${v.visit_time ? ' — ' + esc(fmtTime(v.visit_time)) : ''}</div></div>
            <div class="info-item"><div class="k">الموقع</div><div class="v">${esc(visitSitesName(v))}</div></div>
            <div class="info-item"><div class="k">العقد المرتبط</div><div class="v">${v.contract_number ? `<a class="mono" href="#/contracts/${v.contract_id}" data-nav style="font-weight:700">${esc(v.contract_number)}</a>` : '—'}</div></div>
            <div class="info-item"><div class="k">أمر العمل المرتبط</div><div class="v">${d.order ? '#' + esc(d.order.wo_number) : '—'}</div></div>
            <div class="info-item"><div class="k">المنفّذون</div><div class="v" style="font-weight:500">${esc(v.representatives || '—')}</div></div>
            <div class="info-item"><div class="k">الموقع / التحويلة</div><div class="v" style="font-weight:500">${esc(v.location || '—')}</div></div>
            <div class="info-item span-2"><div class="k">الأعمال المنفذة</div><div class="v light">${esc(v.work_done || '—')}</div></div>
            <div class="info-item span-2"><div class="k">ملاحظات وتوصيات</div><div class="v light">${esc(v.notes || '—')}</div></div>
            <div class="info-item"><div class="k">سُجلت بواسطة</div><div class="v" style="font-weight:500">${esc(v.created_by || '—')}</div></div>
            <div class="info-item"><div class="k">آخر تحديث</div><div class="v" style="font-weight:500">${esc(v.updated_by || '—')} · ${esc(fmtDateTime(v.updated_at))}</div></div>
            <div class="info-item span-2"><div class="k">تقرير الزيارة والمرفقات</div><div id="vd-att"></div></div>
          </div>`;

        m.body.querySelectorAll('[data-nav]').forEach((a) => a.addEventListener('click', () => m.close()));
        const editBtn = m.body.querySelector('#vd-edit');
        if (editBtn) editBtn.addEventListener('click', () => { m.close(); openForm(v); });
        const delBtn = m.body.querySelector('#vd-del');
        if (delBtn) delBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: 'حذف الزيارة', message: 'سيتم حذف الزيارة ومرفقاتها نهائياً.', confirmText: 'حذف', danger: true,
          });
          if (!ok) return;
          try {
            await api.del(`/api/visits/${id}`);
            toast('تم حذف الزيارة.', 'success');
            m.close();
            load();
          } catch (err) { errorToast(err); }
        });

        attachmentsSection(m.body.querySelector('#vd-att'), {
          entityType: 'visit',
          entityId: id,
          items: d.attachments,
          reload: paint,
        });
      } catch (err) {
        errorToast(err);
        m.close();
      }
    }
    onLive = () => { if (m.overlay.isConnected) paint(); };
    window.addEventListener('mithaq:live', onLive);
    await paint();
  }

  /* ---------- نموذج الزيارة ---------- */
  async function openForm(visit, prefill = {}) {
    return openVisitForm(visit, prefill, {
      lookups,
      sites,
      onSaved: async (res) => {
        await load();
        if (res.visit?.id) openDetail(res.visit.id);
      },
    });
  }

  await load();

  if (ctx.query.open) {
    const openId = Number(ctx.query.open);
    history.replaceState(null, '', hashFor());
    if (openId) await openDetail(openId);
  } else if (ctx.query.new === '1') {
    history.replaceState(null, '', hashFor());
    if (canCreate) await openForm(null, { workOrderId: ctx.query.workOrderId, contractorId: ctx.query.contractorId });
    else toast('ليست لديك صلاحية تسجيل الزيارات.', 'error');
  }
}
