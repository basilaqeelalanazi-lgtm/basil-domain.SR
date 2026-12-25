import { api, loadLookups, uploadAttachments } from '../api.js';
import { dataText, L, deptLabel, canonicalDepartment, buildDepartmentOptions } from '../i18n.js';
import { state, siteName, siteShort, metaLabel } from '../state.js';
import {
  esc, icon, fmtDate, fmtDateTime, fmtDayKey, fmtTime, fmtNum, fmtBytes, timeAgo,
} from '../utils.js';
import {
  viewHeader, statusBadge, priorityBadge, visitStatusBadge, emptyState, modal, confirmDialog,
  toast, errorToast, setLoading, attachmentsSection, printHtml, openImageViewer, compressImage,
} from '../ui.js';

const WO_DOC_SLOTS = [
  { key: 'wo_sheet', label: 'ورقة أمر العمل موقعة', hint: 'صورة أو PDF لورقة أمر العمل بعد التوقيع', icon: 'file' },
  { key: 'before', label: 'قبل', hint: 'صورة الحالة قبل بدء العمل', icon: 'camera' },
  { key: 'after', label: 'بعد', hint: 'صورة الحالة بعد إنجاز العمل', icon: 'check-circle' },
];

const CHANGE_LABELS = {
  wo_number: 'رقم أمر العمل', site_id: 'الموقع', department: 'القسم', location: 'الموقع/التحويلة',
  office: 'المكتب/الوحدة', description: 'وصف المشكلة', description_en: 'الوصف الإنجليزي',
  priority: 'الأولوية', contractor_id: 'المقاول', contract_id: 'العقد', due_date: 'تاريخ الاستحقاق', status: 'الحالة',
};

const ACTION_META = {
  created: { icon: 'plus', label: 'إنشاء الأمر' },
  updated: { icon: 'edit', label: 'تحديث البيانات' },
  status: { icon: 'refresh', label: 'تغيير الحالة' },
  delivered: { icon: 'check-circle', label: 'تسليم الأمر' },
  note: { icon: 'note', label: 'ملاحظة' },
  archived: { icon: 'archive', label: 'أرشفة' },
  restored: { icon: 'refresh', label: 'استعادة' },
};

function allowedSites() {
  return state.user.role === 'admin'
    ? state.meta.sites
    : state.meta.sites.filter((s) => (state.user.allowedSites || []).includes(s.id));
}

function fmtChangeValue(field, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (field === 'status') return metaLabel(state.meta.statuses, v);
  if (field === 'priority') return metaLabel(state.meta.priorities, v);
  if (field === 'site_id') return siteName(v);
  if (field === 'department') return deptLabel(String(v));
  if (field === 'due_date') return fmtDayKey(v);
  return String(v);
}

/* ========================================================================
   نموذج إنشاء / تعديل أمر عمل
   ======================================================================== */
export async function renderForm(el, ctx) {
  const id = ctx.params?.id ? Number(ctx.params.id) : null;
  if (!id && !state.perms.canCreateWo) { toast('ليست لديك صلاحية إضافة أوامر عمل.', 'error'); location.hash = '#/work-orders'; return; }
  if (id && !state.perms.canEditWo) { toast('ليست لديك صلاحية تعديل أوامر العمل.', 'error'); location.hash = `#/work-orders/${id}`; return; }

  const lookups = await loadLookups().catch(() => ({ contractors: [], contracts: [], departments: [] }));
  const departments = buildDepartmentOptions([...(state.meta.departments || []), ...(lookups.departments || [])]);

  let order = null;
  let nextNumber = '';
  if (id) {
    order = (await api.get(`/api/work-orders/${id}`)).order;
  } else {
    const site = ctx.query?.site && allowedSites().some((s) => s.id === ctx.query.site)
      ? ctx.query.site
      : (allowedSites()[0]?.id || 'Eye');
    nextNumber = (await api.get(`/api/work-orders/next-number?site=${encodeURIComponent(site)}`)).next;
  }
  const selectedDept = canonicalDepartment(order?.department || '');
  if (selectedDept && !departments.includes(selectedDept)) departments.unshift(selectedDept);

  const sites = allowedSites();
  const currentSite = order?.site_id || (ctx.query?.site && sites.some((s) => s.id === ctx.query.site) ? ctx.query.site : sites[0]?.id || 'Eye');
  const canClose = !!state.perms.canCloseWo;
  const canReopen = !!state.perms.canReopenWo;
  const canStatus = state.perms.canStatus && (order?.status !== 'closed' || canReopen);

  el.innerHTML = `
    <div class="view-header">
      <div class="titles">
        <div class="flex-center gap-2">
          <a class="btn btn-sm btn-ghost" href="${id ? `#/work-orders/${id}` : '#/work-orders'}">${icon('arrow')} رجوع</a>
          <h2>${id ? 'تعديل أمر العمل' : 'أمر عمل جديد'}</h2>
        </div>
        <div class="sub">${id ? `تحديث بيانات الأمر رقم ${esc(order.wo_number)}` : 'أدخل بيانات المشكلة واربطها بالمقاول أو العقد إن وجد.'}</div>
      </div>
    </div>

    <form id="wo-form" class="panel" novalidate>
      <div class="panel-body">
        <div id="wo-form-error" class="alert alert-error hidden mb-3"></div>
        <div class="form-grid">
          <div class="field">
            <label>الموقع <span class="req">*</span></label>
            <select name="siteId" id="ff-site" ${sites.length <= 1 ? 'disabled' : ''}>
              ${sites.map((s) => `<option value="${s.id}" ${s.id === currentSite ? 'selected' : ''}>${esc(s.nameAr)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>رقم أمر العمل <span class="req">*</span></label>
            <input type="text" name="woNumber" id="ff-number" value="${esc(order?.wo_number || nextNumber)}" maxlength="100" required>
            <div class="hint">أرقام مقترحة حسب الموقع.</div>
          </div>
          <div class="field">
            <label>القسم <span class="req">*</span></label>
            <select name="department" id="ff-dept" required>
              <option value="">اختر القسم…</option>
              ${departments.map((d) => `<option value="${esc(d)}" ${d === selectedDept ? 'selected' : ''}>${esc(deptLabel(d))}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>الأولوية</label>
            <select name="priority">
              ${(state.meta.priorities || []).map((p) => `<option value="${p.key}" ${p.key === (order?.priority || 'normal') ? 'selected' : ''}>${esc(p.ar)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>الحالة</label>
            <select name="status" ${canStatus ? '' : 'disabled'}>
              ${(state.meta.statuses || []).filter((s) => s.key !== 'closed' || canClose || s.key === order?.status).map((s) => `<option value="${s.key}" ${s.key === (order?.status || 'in_progress') ? 'selected' : ''}>${esc(s.ar)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>تاريخ الاستحقاق</label>
            <input type="date" name="dueDate" value="${esc(order?.due_date || '')}">
          </div>
          <div class="field">
            <label>الموقع / التحويلة</label>
            <input type="text" name="location" value="${esc(order?.location || '')}" maxlength="300" placeholder="مثال: مبنى العيادات - الدور الثاني">
          </div>
          <div class="field">
            <label>المكتب / الوحدة</label>
            <input type="text" name="office" value="${esc(order?.office || '')}" maxlength="300" placeholder="مثال: مكتب 204">
          </div>
          <div class="field">
            <label>المقاول المرتبط</label>
            <select name="contractorId" id="ff-contractor">
              <option value="">بدون مقاول</option>
              ${(lookups.contractors || []).map((c) => `<option value="${c.id}" ${String(c.id) === String(order?.contractor_id) ? 'selected' : ''}>${esc(c.name)}${c.company ? ' — ' + esc(c.company) : ''}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>العقد المرتبط</label>
            <select name="contractId" id="ff-contract">
              <option value="">بدون عقد</option>
            </select>
            <div class="hint">تُعرض عقود المقاول المحدد فقط.</div>
          </div>
          <div class="field span-2">
            <label>وصف المشكلة <span class="req">*</span></label>
            <textarea name="description" rows="4" maxlength="5000" required placeholder="وصف دقيق للمشكلة والموقع…">${esc(order?.description || '')}</textarea>
          </div>
        </div>
      </div>
      <div class="modal-foot" style="border-radius:0 0 var(--radius) var(--radius)">
        <a class="btn" href="${id ? `#/work-orders/${id}` : '#/work-orders'}">إلغاء</a>
        <button type="submit" class="btn btn-primary" id="ff-submit">${icon('check')} ${id ? 'حفظ التعديلات' : 'إنشاء أمر العمل'}</button>
      </div>
    </form>`;

  const form = el.querySelector('#wo-form');
  const contractorSel = el.querySelector('#ff-contractor');
  const contractSel = el.querySelector('#ff-contract');
  const errBox = el.querySelector('#wo-form-error');

  function refreshContracts(selected) {
    const cid = contractorSel.value;
    const list = (lookups.contracts || []).filter((c) => !cid || String(c.contractor_id) === String(cid));
    contractSel.innerHTML = '<option value="">بدون عقد</option>' + list.map((c) => (
      `<option value="${c.id}" ${String(c.id) === String(selected || '') ? 'selected' : ''}>${esc(c.number)} — ${esc(c.title)}</option>`
    )).join('');
  }
  refreshContracts(order?.contract_id);

  contractorSel.addEventListener('change', () => { refreshContracts(''); });
  contractSel.addEventListener('change', () => {
    const chosen = (lookups.contracts || []).find((c) => String(c.id) === contractSel.value);
    if (chosen) contractorSel.value = String(chosen.contractor_id);
  });

  if (!id) {
    el.querySelector('#ff-site').addEventListener('change', async (e) => {
      try {
        const res = await api.get(`/api/work-orders/next-number?site=${encodeURIComponent(e.target.value)}`);
        el.querySelector('#ff-number').value = res.next;
      } catch (_) { /* keep current */ }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const btn = el.querySelector('#ff-submit');
    const fd = new FormData(form);
    const body = {
      siteId: fd.get('siteId') || currentSite,
      woNumber: String(fd.get('woNumber') || '').trim(),
      department: fd.get('department'),
      priority: fd.get('priority'),
      dueDate: fd.get('dueDate') || null,
      location: fd.get('location'),
      office: fd.get('office'),
      contractorId: contractorSel.value ? Number(contractorSel.value) : null,
      contractId: contractSel.value ? Number(contractSel.value) : null,
      description: fd.get('description'),
    };
    if (canStatus) body.status = fd.get('status');

    setLoading(btn, true);
    try {
      const res = id
        ? await api.patch(`/api/work-orders/${id}`, body)
        : await api.post('/api/work-orders', body);
      toast(res.message || 'تم الحفظ.', 'success');
      const from = history.state && history.state.from;
      if (id && typeof from === 'string' && from.startsWith('#/work-orders')) {
        history.back();
        return;
      }
      location.hash = `#/work-orders/${res.order.id}`;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
      errorToast(err);
      setLoading(btn, false);
    }
  });
}

/* ========================================================================
   تفاصيل أمر العمل
   ======================================================================== */
export async function renderDetail(el, ctx) {
  const id = Number(ctx.params.id);
  let data = null;
  let activeTab = 'history';

  async function load() {
    data = await api.get(`/api/work-orders/${id}`);
    paint();
  }

  function statusOptions(current) {
    return (state.meta.statuses || []).filter((s) => state.perms.canCloseWo || s.key !== 'closed' || s.key === current).map((s) => (
      `<option value="${s.key}" ${s.key === current ? 'selected' : ''}>${esc(s.ar)}</option>`
    )).join('');
  }

  function historyHtml() {
    if (!data.history.length) return emptyState({ iconName: 'activity', title: 'لا يوجد سجل بعد' });
    return `<div class="timeline">${data.history.map((h) => {
      const meta = ACTION_META[h.action] || { icon: 'activity', label: h.action };
      let changes = [];
      if (h.changes) {
        try { changes = JSON.parse(h.changes) || []; } catch (_) { changes = []; }
      }
      return `<div class="tl-item">
        <div class="tl-dot">${icon(meta.icon)}</div>
        <div class="tl-main">
          <div class="tl-title">${esc(h.details || meta.label)}</div>
          <div class="tl-sub">${esc(h.name || h.username || '')} · ${esc(fmtDateTime(h.created_at))}</div>
          ${changes.length ? `<div class="tl-changes">${changes.map((c) => (
            `<div class="tl-change"><b>${esc(CHANGE_LABELS[c.field] || c.field)}:</b> ${esc(fmtChangeValue(c.field, c.from))} ← ${esc(fmtChangeValue(c.field, c.to))}</div>`
          )).join('')}</div>` : ''}
        </div>
      </div>`;
    }).join('')}</div>`;
  }

  function notesHtml() {
    const composer = state.perms.canNote
      ? `<div class="mb-3">
          <textarea id="note-text" rows="3" maxlength="3000" placeholder="أضف ملاحظة متابعة…"></textarea>
          <div class="flex" style="justify-content:flex-end;margin-top:8px">
            <button type="button" class="btn btn-sm btn-primary" id="note-add">${icon('send')} إضافة ملاحظة</button>
          </div>
        </div>`
      : '';
    const list = data.notes.length
      ? `<div style="display:grid;gap:8px">${data.notes.map((n) => `<div class="note-item">
          <div class="n-head"><b>${esc(n.name || n.username)}</b> · ${esc(fmtDateTime(n.created_at))}</div>
          <div class="n-body">${esc(n.text)}</div>
        </div>`).join('')}</div>`
      : emptyState({ iconName: 'note', title: 'لا توجد ملاحظات' });
    return composer + list;
  }

  function visitsHtml() {
    const addBtn = state.perms.canVisitCreate
      ? `<a class="btn btn-sm mb-3" href="#/visits?new=1&workOrderId=${data.order.id}${data.order.contractor_id ? `&contractorId=${data.order.contractor_id}` : ''}">${icon('plus')} تسجيل زيارة على هذا الأمر</a>`
      : '';
    if (!data.visits.length) return addBtn + emptyState({ iconName: 'visits', title: 'لا توجد زيارات مرتبطة' });
    return addBtn + `<div class="table-wrap"><table class="data">
      <thead><tr><th>التاريخ</th><th>المقاول</th><th>المنفّذون</th><th>الأعمال</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${data.visits.map((v) => `<tr>
        <td class="cell-nowrap">${esc(fmtDayKey(v.visit_date))}${v.visit_time ? `<div class="cell-sub">${esc(fmtTime(v.visit_time))}</div>` : ''}</td>
        <td>${esc(v.contractor_name || '')}</td>
        <td>${esc(v.representatives || '—')}</td>
        <td><div class="cell-desc">${esc(v.work_done || '—')}</div></td>
        <td>${visitStatusBadge(v.status)}</td>
        <td class="cell-actions"><a class="row-icon-btn" href="#/visits?open=${v.id}" title="عرض الزيارة">${icon('chevron-left')}</a></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function materialsHtml() {
    const list = data.materials || [];
    const addBtn = state.perms.canWarehouseIssue
      ? `<button type="button" class="btn btn-sm btn-primary mb-3" id="wo-mat-add">${icon('plus')} صرف مادة من المستودع</button>`
      : '';
    if (!list.length) return addBtn + emptyState({ iconName: 'warehouse', title: 'لا توجد مواد مصروفة على هذا الأمر' });
    return addBtn + `<div class="table-wrap"><table class="data">
      <thead><tr><th>التاريخ</th><th>النوع</th><th>رقم الصنف</th><th>المادة</th><th>الكمية</th><th>ملاحظات</th><th>بواسطة</th><th></th></tr></thead>
      <tbody>${list.map((m) => `<tr>
        <td class="cell-nowrap mono fs-11">${esc(fmtDayKey(m.tx_date))}</td>
        <td><span class="badge ${m.tx_type === 'return' ? 'badge-sky' : 'badge-rose'}">${m.tx_type === 'return' ? 'مرتجع' : 'منصرف'}</span></td>
        <td class="mono fs-11">${esc(m.item_code || '—')}</td>
        <td>${esc(m.description)}</td>
        <td class="mono" style="font-weight:700">${fmtNum(m.qty)} <span class="fs-11 text-muted">${esc(m.unit || '')}</span></td>
        <td class="fs-11">${esc(m.notes || '—')}</td>
        <td class="fs-11">${esc(m.created_by || '—')}</td>
        <td class="cell-actions">${state.perms.canWarehouseIssue ? `<button type="button" class="row-icon-btn danger" data-del-mat="${m.id}" title="إلغاء وإرجاع الكمية للمستودع">${icon('trash')}</button>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function paint() {
    const o = data.order;
    const perms = state.perms;
    const allowedSet = new Set(Array.isArray(perms.allowedSections)
      ? perms.allowedSections
      : [
        ...(perms.showDashboard ? ['dashboard'] : []),
        'work-orders',
        ...(!perms.woOnly && perms.showContractors ? ['contractors', 'contracts', 'visits'] : []),
      ]);
    const canContractors = allowedSet.has('contractors');
    const canContracts = allowedSet.has('contracts');
    const canVisits = allowedSet.has('visits');

    const sideContractor = data.contractor ? `
      <div class="mini-card${canContractors ? ' clickable' : ''}"${canContractors ? ` data-goto="#/contractors/${data.contractor.id}"` : ''}>
        <div class="mc-head">${icon('contractors')} مقاول الباطن</div>
        <div class="mc-main">${esc(data.contractor.name)}</div>
        <div class="mc-sub">${esc(data.contractor.company || '')}</div>
        <div class="mc-sub">${data.contractor.phone ? esc(data.contractor.phone) : ''}${data.contractor.specialty ? ' · ' + esc(data.contractor.specialty) : ''}</div>
      </div>` : `<div class="mini-card"><div class="mc-head">${icon('contractors')} مقاول الباطن</div><div class="mc-sub">لم يُربط مقاول بهذا الأمر.</div></div>`;

    const sideContract = data.contract ? `
      <div class="mini-card${canContracts ? ' clickable' : ''}"${canContracts ? ` data-goto="#/contracts/${data.contract.id}"` : ''}>
        <div class="mc-head">${icon('contracts')} العقد المرتبط</div>
        <div class="mc-main">${esc(data.contract.number)}</div>
        <div class="mc-sub">${esc(data.contract.title)}</div>
        <div class="mc-sub">${data.contract.end_date ? 'ينتهي: ' + esc(fmtDayKey(data.contract.end_date)) : ''}</div>
      </div>` : `<div class="mini-card"><div class="mc-head">${icon('contracts')} العقد المرتبط</div><div class="mc-sub">لا يوجد عقد مرتبط.</div></div>`;

    const related = data.relatedOrders.length ? `<div class="mini-card">
      <div class="mc-head">${icon('orders')} أوامر أخرى لنفس المقاول</div>
      <div style="display:grid;gap:6px">${data.relatedOrders.map((r) => `<a href="#/work-orders/${r.id}" class="flex-center" style="gap:6px;font-size:12px;justify-content:space-between">
        <span class="mono">#${esc(r.wo_number)}</span>${statusBadge(r.status)}
      </a>`).join('')}</div>
    </div>` : '';

    el.innerHTML = `
      <div class="flex-center gap-2 mb-3" style="flex-wrap:wrap">
        <a class="btn btn-sm btn-ghost" href="#/work-orders">${icon('arrow')} أوامر العمل</a>
        <span class="fs-11 text-muted">${esc(siteName(o.site_id))} · ${esc(deptLabel(o.department) || dataText(o.department, o.department_en))}</span>
      </div>

      <section class="panel">
        <div class="detail-head">
          <div class="detail-title" style="min-width:0">
            <span class="badge badge-soft mono" style="font-size:13px">#${esc(o.wo_number)}</span>
            <h2 style="font-size:19px;max-width:720px">${esc(dataText(o.description, o.description_en) || L('بدون وصف', 'No description', 'کوئی تفصیل نہیں', 'कोई विवरण नहीं'))}</h2>
            <div class="flex-center gap-2" style="flex-wrap:wrap">
              ${statusBadge(o.status)}
              ${priorityBadge(o.priority)}
              ${o.is_overdue ? '<span class="badge badge-rose">متأخر</span>' : ''}
              ${o.archived ? '<span class="badge badge-slate">مؤرشف</span>' : ''}
            </div>
          </div>
          <div class="detail-actions">
            ${perms.canStatus && (o.status !== 'closed' || perms.canReopenWo) ? `<button type="button" class="btn" id="btn-status">${icon('refresh')} تغيير الحالة</button>` : ''}
            ${perms.canDeliver && o.status !== 'closed' ? `<button type="button" class="btn" id="btn-deliver">${icon('send')} تسليم</button>` : ''}
            ${perms.canEditWo ? `<a class="btn" href="#/work-orders/${o.id}/edit">${icon('edit')} تعديل</a>` : ''}
            ${perms.canUploadAttachments ? `<button type="button" class="btn" id="btn-attach">${icon('paperclip')} تقرير الإنجاز</button>` : ''}
            <button type="button" class="btn" id="btn-print">${icon('printer')} طباعة</button>
            ${perms.canArchiveWo ? `<button type="button" class="btn" id="btn-archive">${icon('archive')} ${o.archived ? 'استعادة' : 'أرشفة'}</button>` : ''}
            ${perms.canDeleteWo ? `<button type="button" class="btn btn-danger" id="btn-delete">${icon('trash')} حذف</button>` : ''}
          </div>
        </div>
      </section>

      <div class="detail-grid">
        <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
          <section class="info-grid">
            <div class="info-item"><div class="k">الموقع</div><div class="v">${esc(o.site_name || siteName(o.site_id))}</div></div>
            <div class="info-item"><div class="k">القسم</div><div class="v" id="wo-dept">${esc(deptLabel(o.department) || dataText(o.department, o.department_en) || '—')}</div></div>
            <div class="info-item"><div class="k">الموقع / التحويلة</div><div class="v" id="wo-loc">${esc(dataText(o.location, o.location_en) || '—')}</div></div>
            <div class="info-item"><div class="k">المكتب / الوحدة</div><div class="v" id="wo-office">${esc(dataText(o.office, o.office_en) || '—')}</div></div>
            <div class="info-item"><div class="k">تاريخ الإنشاء</div><div class="v">${esc(fmtDateTime(o.created_at))}</div></div>
            <div class="info-item"><div class="k">تاريخ الاستحقاق</div><div class="v">${o.due_date ? esc(fmtDayKey(o.due_date)) : '—'}</div></div>
            <div class="info-item"><div class="k">تاريخ التسليم</div><div class="v">${o.delivered_at ? `${esc(fmtDateTime(o.delivered_at))}` : '—'}</div>
              ${o.delivered_to ? `<div class="cell-sub">إلى: ${esc(o.delivered_to)}</div>` : ''}</div>
            <div class="info-item"><div class="k">تاريخ الإغلاق</div><div class="v">${o.closed_at ? esc(fmtDateTime(o.closed_at)) : '—'}</div></div>
            <div class="info-item"><div class="k">أُنشئ بواسطة</div><div class="v" style="font-weight:500">${esc(o.created_by || '—')}</div></div>
            <div class="info-item"><div class="k">آخر تحديث</div><div class="v" style="font-weight:500">${esc(o.updated_by || '—')} · ${esc(timeAgo(o.updated_at))}</div></div>
            <div class="info-item span-2"><div class="k">وصف المشكلة</div><div class="v light" id="wo-desc">${esc(dataText(o.description, o.description_en) || '—')}</div></div>
          </section>

          <section class="panel" style="overflow:hidden">
            <div class="tabs" id="detail-tabs">
              <button type="button" class="tab ${activeTab === 'history' ? 'active' : ''}" data-tab="history">${icon('activity')} السجل <span class="n">${fmtNum(data.history.length)}</span></button>
              <button type="button" class="tab ${activeTab === 'notes' ? 'active' : ''}" data-tab="notes">${icon('note')} الملاحظات <span class="n">${fmtNum(data.notes.length)}</span></button>
              <button type="button" class="tab ${activeTab === 'visits' ? 'active' : ''}${canVisits ? '' : ' hidden'}" data-tab="visits">${icon('visits')} الزيارات <span class="n">${fmtNum(data.visits.length)}</span></button>
              <button type="button" class="tab ${activeTab === 'materials' ? 'active' : ''}" data-tab="materials">${icon('warehouse')} المواد المصروفة <span class="n">${fmtNum((data.materials || []).length)}</span></button>
              <button type="button" class="tab ${activeTab === 'files' ? 'active' : ''}" data-tab="files">${icon('paperclip')} الملفات (3 خانات) <span class="n">${countSlots(data.attachments)}/3</span></button>
            </div>
            <div class="tab-panel ${activeTab === 'history' ? '' : 'hidden'}" data-panel="history">${historyHtml()}</div>
            <div class="tab-panel ${activeTab === 'notes' ? '' : 'hidden'}" data-panel="notes">${notesHtml()}</div>
            <div class="tab-panel ${activeTab === 'visits' ? '' : 'hidden'}" data-panel="visits">${visitsHtml()}</div>
            <div class="tab-panel ${activeTab === 'materials' ? '' : 'hidden'}" data-panel="materials">${materialsHtml()}</div>
            <div class="tab-panel ${activeTab === 'files' ? '' : 'hidden'}" data-panel="files">
              <div id="wo-slots-holder"></div>
              <details id="wo-other-files-wrap" class="mt-3"${otherAttachments(data.attachments).length ? ' open' : ''}>
                <summary class="fs-12 text-muted" style="cursor:pointer;font-weight:600;margin-bottom:8px">مرفقات إضافية / قديمة (${fmtNum(otherAttachments(data.attachments).length)})</summary>
                <div id="att-holder"></div>
              </details>
            </div>
          </section>
        </div>

        <aside class="side-card">
          ${sideContractor}
          ${sideContract}
          ${related}
          <div class="mini-card">
            <div class="mc-head">${icon('link')} ارتباطات سريعة</div>
            <div style="display:grid;gap:6px">
              ${canVisits ? `<a class="fs-12" href="#/visits?workOrderId=${o.id}">${icon('visits', 'icon-sm')} كل زيارات هذا الأمر</a>` : ''}
              <a class="fs-12" href="#/work-orders?status=all&contractorId=${o.contractor_id || ''}">${icon('orders', 'icon-sm')} أوامر المقاول</a>
              ${canContracts && data.contract ? `<a class="fs-12" href="#/contracts/${data.contract.id}">${icon('contracts', 'icon-sm')} تفاصيل العقد</a>` : ''}
            </div>
          </div>
        </aside>
      </div>`;

    bind();
  }

  function slotMap(items) {
    const map = { wo_sheet: null, before: null, after: null };
    for (const a of (items || [])) {
      if (a.category === 'wo_sheet' && !map.wo_sheet) map.wo_sheet = a;
      else if (a.category === 'before' && !map.before) map.before = a;
      else if (a.category === 'after' && !map.after) map.after = a;
    }
    return map;
  }

  function countSlots(items) {
    const m = slotMap(items);
    return (m.wo_sheet ? 1 : 0) + (m.before ? 1 : 0) + (m.after ? 1 : 0);
  }

  function otherAttachments(items) {
    const m = slotMap(items);
    const usedIds = new Set([m.wo_sheet?.id, m.before?.id, m.after?.id].filter(Boolean));
    return (items || []).filter((a) => !usedIds.has(a.id));
  }

  function renderWoSlots(container) {
    if (!container) return;
    const m = slotMap(data.attachments);
    const canUpload = Boolean(state.perms.canUploadAttachments);
    const isAdmin = state.user?.role === 'admin';
    const done = countSlots(data.attachments);

    container.innerHTML = `
      <div class="flex-center" style="justify-content:space-between;gap:10px;margin-bottom:12px">
        <div style="font-weight:700;font-size:13.5px">ملفات أمر العمل الثلاثة</div>
        <span class="badge ${done === 3 ? 'badge-emerald' : 'badge-amber'}">${done}/3 مكتمل</span>
      </div>
      <div class="wo-slots-grid">
        ${WO_DOC_SLOTS.map((slot) => {
          const f = m[slot.key];
          const isImg = f && (f.mime || '').startsWith('image/');
          const mayDelete = f && (isAdmin || (canUpload && f.uploaded_by === state.user?.username && state.perms.canDeleteAttachments));
          return `<div class="wo-slot-card ${f ? 'has-file' : 'is-empty'}" data-slot="${slot.key}">
            <div class="wo-slot-head">
              <div class="flex-center" style="gap:6px">
                ${icon(slot.icon, 'icon-sm')}
                <strong>${esc(slot.label)}</strong>
              </div>
              <span class="badge ${f ? 'badge-emerald' : 'badge-slate'}">${f ? 'مرفق' : 'ناقص'}</span>
            </div>
            <div class="wo-slot-body">
              ${f ? (isImg
                ? `<img class="wo-slot-thumb" src="/api/attachments/${f.id}?inline=1" alt="${esc(slot.label)}" loading="lazy" data-slot-view="${f.id}">`
                : `<a class="wo-slot-doc" href="/api/attachments/${f.id}?inline=1" target="_blank" rel="noopener">${icon('file')}<span>${esc(f.original_name)}</span></a>`)
                : `<div class="wo-slot-placeholder">${icon(slot.icon)}<span>${esc(slot.hint)}</span></div>`}
            </div>
            ${f ? `<div class="wo-slot-meta">${esc(f.original_name)} · ${esc(fmtBytes(f.size))}</div>` : ''}
            <div class="wo-slot-actions">
              ${f && isImg ? `<button type="button" class="btn btn-sm" data-slot-view="${f.id}" title="عرض">${icon('eye')} عرض</button>` : ''}
              ${f ? `<a class="btn btn-sm" href="/api/attachments/${f.id}" title="تنزيل">${icon('download')}</a>` : ''}
              ${canUpload ? `
                <button type="button" class="btn btn-sm" data-slot-cam="${slot.key}" title="تصوير">${icon('camera')}</button>
                <button type="button" class="btn btn-sm" data-slot-drive="${slot.key}" title="اختيار من Google Drive">${icon('link')} من Drive</button>
                <button type="button" class="btn btn-sm ${f ? '' : 'btn-primary'}" data-slot-pick="${slot.key}">${icon('plus')} ${f ? 'استبدال' : 'رفع'}</button>
              ` : ''}
              ${mayDelete ? `<button type="button" class="btn btn-sm btn-danger" data-slot-del="${f.id}" data-name="${esc(f.original_name)}" title="حذف">${icon('trash')}</button>` : ''}
            </div>
            ${canUpload ? `
              <input type="file" accept="image/*,application/pdf" hidden data-slot-input="${slot.key}">
              <input type="file" accept="image/*" capture="environment" hidden data-slot-cam-input="${slot.key}">
            ` : ''}
          </div>`;
        }).join('')}
      </div>
      <div class="fs-11 text-muted mt-2 hidden" data-slot-status></div>`;

    const byId = new Map((data.attachments || []).map((a) => [String(a.id), a]));
    const statusEl = container.querySelector('[data-slot-status]');

    container.querySelectorAll('[data-slot-view]').forEach((node) => {
      node.addEventListener('click', (e) => {
        e.preventDefault();
        const att = byId.get(node.dataset.slotView);
        if (att) openImageViewer(att);
      });
    });

    async function handleSlotUpload(slotKey, fileList) {
      let files = Array.from(fileList || []);
      if (!files.length) return;
      let file = files[0];
      if (statusEl) {
        statusEl.classList.remove('hidden');
        statusEl.textContent = 'جارٍ تجهيز ورفع الملف…';
      }
      if ((file.type || '').startsWith('image/') && file.type !== 'image/gif') {
        file = await compressImage(file);
      }
      try {
        const res = await uploadAttachments('work_order', data.order.id, [file], { category: slotKey, replace: true });
        toast(res.message || 'تم رفع الملف.', 'success');
        await load();
      } catch (err) {
        errorToast(err);
        if (statusEl) statusEl.classList.add('hidden');
      }
    }

    async function openDrivePicker(slotKey) {
      const slotMeta = WO_DOC_SLOTS.find((s) => s.key === slotKey);
      const slotLabel = slotMeta ? slotMeta.label : slotKey;
      const bodyHtml = `
        <div style="display:flex;flex-direction:column;gap:10px">
          <div class="flex-center" style="gap:8px">
            <input type="search" class="input" id="drv-pick-q" placeholder="ابحث باسم الملف أو المجلد..." style="flex:1">
            <button type="button" class="btn btn-sm" id="drv-pick-search">${icon('search')} بحث</button>
          </div>
          <div id="drv-pick-list" style="max-height:340px;overflow:auto;display:grid;gap:6px">
            <div class="fs-12 text-muted" style="padding:16px;text-align:center">جارٍ تحميل ملفات Google Drive…</div>
          </div>
        </div>`;
      const m = modal({
        title: `اختيار من Google Drive — ${slotLabel}`,
        body: bodyHtml,
        footer: `<button type="button" class="btn" data-close>إغلاق</button>`,
      });
      const listEl = m.el.querySelector('#drv-pick-list');
      const qInput = m.el.querySelector('#drv-pick-q');

      async function loadDriveList() {
        listEl.innerHTML = `<div class="fs-12 text-muted" style="padding:16px;text-align:center">جارٍ التحميل…</div>`;
        try {
          const q = qInput.value.trim();
          const res = await api.get(`/api/drive/files${q ? `?q=${encodeURIComponent(q)}` : ''}`);
          const files = (res.items || []).filter((f) => {
            const mt = f.mime || '';
            return mt.startsWith('image/') || mt === 'application/pdf';
          });
          if (!files.length) {
            listEl.innerHTML = `<div class="fs-12 text-muted" style="padding:18px;text-align:center">لا توجد صور أو ملفات PDF مطابقة. تأكد من مزامنة Google Drive من صفحة الملفات.</div>`;
            return;
          }
          listEl.innerHTML = files.slice(0, 80).map((f) => `
            <div class="flex-center" style="justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--border, #e2e8f0);border-radius:8px">
              <div style="min-width:0;flex:1">
                <div style="font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.name)}</div>
                <div class="fs-11 text-muted">${esc(f.folder_name || 'المجلد الجذر')}${f.size ? ` · ${esc(fmtBytes(f.size))}` : ''}</div>
              </div>
              <button type="button" class="btn btn-sm btn-primary" data-pick-drive-id="${esc(f.id)}">اختيار</button>
            </div>`).join('');
          listEl.querySelectorAll('[data-pick-drive-id]').forEach((b) => {
            b.addEventListener('click', async () => {
              setLoading(b, true);
              try {
                const linked = await api.post('/api/attachments/link-drive', {
                  entityType: 'work_order',
                  entityId: data.order.id,
                  driveFileId: b.dataset.pickDriveId,
                  category: slotKey,
                  replace: true,
                });
                toast(linked.message || 'تم ربط الملف.', 'success');
                m.close();
                await load();
              } catch (err) {
                errorToast(err);
                setLoading(b, false);
              }
            });
          });
        } catch (err) {
          listEl.innerHTML = `<div class="fs-12 text-muted" style="padding:16px;text-align:center">تعذر جلب الملفات.</div>`;
          errorToast(err);
        }
      }

      m.el.querySelector('#drv-pick-search').addEventListener('click', loadDriveList);
      qInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') loadDriveList(); });
      loadDriveList();
    }

    container.querySelectorAll('[data-slot-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = container.querySelector(`[data-slot-input="${btn.dataset.slotPick}"]`);
        if (inp) inp.click();
      });
    });
    container.querySelectorAll('[data-slot-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = container.querySelector(`[data-slot-cam-input="${btn.dataset.slotCam}"]`);
        if (inp) inp.click();
      });
    });
    container.querySelectorAll('[data-slot-drive]').forEach((btn) => {
      btn.addEventListener('click', () => openDrivePicker(btn.dataset.slotDrive));
    });
    container.querySelectorAll('[data-slot-input]').forEach((inp) => {
      inp.addEventListener('change', () => { handleSlotUpload(inp.dataset.slotInput, inp.files); inp.value = ''; });
    });
    container.querySelectorAll('[data-slot-cam-input]').forEach((inp) => {
      inp.addEventListener('change', () => { handleSlotUpload(inp.dataset.slotCamInput, inp.files); inp.value = ''; });
    });
    container.querySelectorAll('[data-slot-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'حذف المرفق',
          message: `سيتم حذف الملف «${btn.dataset.name}» نهائياً. هل تريد المتابعة؟`,
          confirmText: 'حذف',
          danger: true,
        });
        if (!ok) return;
        try {
          await api.del(`/api/attachments/${btn.dataset.slotDel}`);
          toast('تم حذف الملف.', 'success');
          await load();
        } catch (err) { errorToast(err); }
      });
    });
  }

  function bind() {
    el.querySelectorAll('#detail-tabs .tab').forEach((t) => {
      t.addEventListener('click', () => {
        activeTab = t.dataset.tab;
        el.querySelectorAll('#detail-tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
        el.querySelectorAll('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== activeTab));
      });
    });

    el.querySelectorAll('[data-goto]').forEach((c) => c.addEventListener('click', () => { location.hash = c.dataset.goto; }));

    renderWoSlots(el.querySelector('#wo-slots-holder'));

    attachmentsSection(el.querySelector('#att-holder'), {
      entityType: 'work_order',
      entityId: data.order.id,
      items: otherAttachments(data.attachments),
      reload: load,
    });

    const attachBtn = el.querySelector('#btn-attach');
    if (attachBtn) attachBtn.addEventListener('click', () => {
      const tab = el.querySelector('#detail-tabs [data-tab="files"]');
      if (tab) tab.click();
      const holder = el.querySelector('#wo-slots-holder');
      if (holder) holder.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });

    const noteAdd = el.querySelector('#note-add');
    if (noteAdd) {
      noteAdd.addEventListener('click', async () => {
        const ta = el.querySelector('#note-text');
        const text = ta.value.trim();
        if (!text) { toast('اكتب نص الملاحظة أولاً.', 'error'); ta.focus(); return; }
        setLoading(noteAdd, true);
        try {
          await api.post(`/api/work-orders/${data.order.id}/notes`, { text });
          toast('تمت إضافة الملاحظة.', 'success');
          await load();
        } catch (err) { errorToast(err); setLoading(noteAdd, false); }
      });
    }

    const matAddBtn = el.querySelector('#wo-mat-add');
    if (matAddBtn) {
      matAddBtn.addEventListener('click', () => {
        let selectedItem = null;
        let searchTimer = null;
        const m = modal({
          title: 'صرف مادة من المستودع',
          sub: `ربط بأمر العمل #${data.order.wo_number} (تُخصم الكمية تلقائياً من رصيد المستودع)`,
          size: 'wide',
          body: `<div id="wm-err" class="alert alert-error hidden mb-3"></div>
            <div class="field mb-3">
              <label>ابحث عن المادة (رقم الصنف / الوصف / الرف)</label>
              <input class="input" id="wm-search" type="search" placeholder="مثال: 40004631 أو DRILL أو LED…" autocomplete="off">
            </div>
            <div id="wm-results" class="panel" style="max-height:220px;overflow:auto;margin-bottom:12px">
              <div class="p-3 fs-12 text-muted">اكتب للبحث في مواد المستودع…</div>
            </div>
            <div id="wm-picked" class="hidden" style="padding:10px 12px;border-radius:8px;background:var(--surface-2, #f1f5f9);margin-bottom:12px"></div>
            <div class="form-grid">
              <div class="field">
                <label>الكمية المصروفة <span class="req">*</span></label>
                <input class="input mono" id="wm-qty" type="number" step="any" min="0.01" placeholder="1">
              </div>
              <div class="field">
                <label>ملاحظات</label>
                <input class="input" id="wm-notes" type="text" maxlength="300" placeholder="اختياري">
              </div>
            </div>`,
          footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
            <button type="button" class="btn btn-primary" data-ok>${icon('check')} صرف وخصم من المستودع</button>`,
        });
        const errBox = m.body.querySelector('#wm-err');
        const resultsBox = m.body.querySelector('#wm-results');
        const pickedBox = m.body.querySelector('#wm-picked');

        async function runSearch(term) {
          try {
            const res = await api.get(`/api/warehouse/items?size=20&stock=in&q=${encodeURIComponent(term || '')}`);
            if (!res.items.length) {
              resultsBox.innerHTML = `<div class="p-3 fs-12 text-muted">لا توجد مواد متوفرة مطابقة.</div>`;
              return;
            }
            resultsBox.innerHTML = res.items.map((it) => `
              <button type="button" class="btn btn-ghost" data-pick="${it.id}" style="width:100%;justify-content:space-between;border-radius:0;border-bottom:1px solid var(--border);text-align:right;padding:8px 12px">
                <span><b class="mono">${esc(it.item_code || '—')}</b> — ${esc(it.description)}</span>
                <span class="badge badge-emerald mono">${fmtNum(it.on_hand)} ${esc(it.unit || 'PC')}</span>
              </button>
            `).join('');
            const byId = new Map(res.items.map((x) => [x.id, x]));
            resultsBox.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
              selectedItem = byId.get(Number(b.dataset.pick));
              pickedBox.classList.remove('hidden');
              pickedBox.innerHTML = `المادة المختارة: <b>${esc(selectedItem.description)}</b> <span class="mono">(${esc(selectedItem.item_code || '—')})</span> — المتاح بالمستودع: <b class="mono">${fmtNum(selectedItem.on_hand)} ${esc(selectedItem.unit || 'PC')}</b>`;
              m.body.querySelector('#wm-qty').max = String(selectedItem.on_hand);
              m.body.querySelector('#wm-qty').focus();
            }));
          } catch (err) {
            resultsBox.innerHTML = `<div class="p-3 fs-12 text-muted">${esc(err.message || 'تعذر البحث')}</div>`;
          }
        }

        m.body.querySelector('#wm-search').addEventListener('input', (e) => {
          clearTimeout(searchTimer);
          searchTimer = setTimeout(() => runSearch(e.target.value.trim()), 200);
        });
        runSearch('');

        m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
        m.foot.querySelector('[data-ok]').addEventListener('click', async (e) => {
          errBox.classList.add('hidden');
          if (!selectedItem) {
            errBox.textContent = 'اختر مادة من قائمة المستودع أولاً.';
            errBox.classList.remove('hidden');
            return;
          }
          const qty = Number(m.body.querySelector('#wm-qty').value);
          if (!Number.isFinite(qty) || qty <= 0) {
            errBox.textContent = 'أدخل كمية صحيحة أكبر من صفر.';
            errBox.classList.remove('hidden');
            return;
          }
          const btn = e.currentTarget;
          setLoading(btn, true);
          try {
            await api.post(`/api/work-orders/${data.order.id}/materials`, {
              itemId: selectedItem.id,
              txType: 'issue',
              qty,
              notes: m.body.querySelector('#wm-notes').value.trim(),
            });
            toast('تم صرف المادة وخصمها من المستودع.', 'success');
            m.close();
            activeTab = 'materials';
            await load();
          } catch (err) {
            errBox.textContent = err.message || 'تعذر صرف المادة.';
            errBox.classList.remove('hidden');
            setLoading(btn, false);
          }
        });
      });
    }

    el.querySelectorAll('[data-del-mat]').forEach((b) => {
      b.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'إلغاء صرف المادة',
          message: 'سيتم حذف المادة من أمر العمل وإرجاع الكمية إلى رصيد المستودع.',
          confirmText: 'حذف وإرجاع للمستودع',
          danger: true,
        });
        if (!ok) return;
        try {
          await api.del(`/api/warehouse/transactions/${b.dataset.delMat}`);
          toast('تم إلغاء الصرف وإرجاع الكمية للمستودع.', 'success');
          activeTab = 'materials';
          await load();
        } catch (err) { errorToast(err); }
      });
    });

    const statusBtn = el.querySelector('#btn-status');
    if (statusBtn) {
      statusBtn.addEventListener('click', () => {
        const m = modal({
          title: 'تغيير حالة أمر العمل',
          sub: `الحالة الحالية: ${metaLabel(state.meta.statuses, data.order.status)}`,
          size: 'narrow',
          body: `<div class="field"><label>الحالة الجديدة</label><select id="st-select">${statusOptions(data.order.status)}</select></div>`,
          footer: `<button class="btn" data-cancel>إلغاء</button><button class="btn btn-primary" data-ok>${icon('check')} تحديث الحالة</button>`,
        });
        m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
        m.foot.querySelector('[data-ok]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const status = m.body.querySelector('#st-select').value;
          if (status === data.order.status) { m.close(); return; }
          setLoading(btn, true);
          try {
            const res = await api.post(`/api/work-orders/${data.order.id}/status`, { status });
            toast(res.message || 'تم تحديث الحالة.', 'success');
            m.close();
            await load();
          } catch (err) { errorToast(err); setLoading(btn, false); }
        });
      });
    }

    const deliverBtn = el.querySelector('#btn-deliver');
    if (deliverBtn) {
      deliverBtn.addEventListener('click', () => {
        const m = modal({
          title: 'تسليم أمر العمل',
          sub: 'سيُسجَّل اسم المستلم ووقت التسليم في السجل.',
          size: 'narrow',
          body: `<div class="field"><label>الشخص المستلم <span class="req">*</span></label>
            <input type="text" id="deliver-to" maxlength="120" placeholder="اسم المستلم"></div>`,
          footer: `<button class="btn" data-cancel>إلغاء</button><button class="btn btn-primary" data-ok>${icon('send')} تأكيد التسليم</button>`,
        });
        m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
        m.foot.querySelector('[data-ok]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const val = m.body.querySelector('#deliver-to').value.trim();
          if (!val) { toast('أدخل اسم الشخص المستلم.', 'error'); return; }
          setLoading(btn, true);
          try {
            const res = await api.post(`/api/work-orders/${data.order.id}/deliver`, { deliveredTo: val });
            toast(res.message || 'تم التسليم.', 'success');
            m.close();
            await load();
          } catch (err) { errorToast(err); setLoading(btn, false); }
        });
      });
    }

    const archiveBtn = el.querySelector('#btn-archive');
    if (archiveBtn) {
      archiveBtn.addEventListener('click', async () => {
        const archiving = !data.order.archived;
        const ok = await confirmDialog({
          title: archiving ? 'أرشفة أمر العمل' : 'استعادة أمر العمل',
          message: archiving
            ? 'سيتم إخفاء الأمر من القوائم النشطة مع الاحتفاظ بكل بياناته وسجله.'
            : 'ستتم إعادة الأمر إلى القوائم النشطة.',
          confirmText: archiving ? 'أرشفة' : 'استعادة',
        });
        if (!ok) return;
        try {
          const res = await api.post(`/api/work-orders/${data.order.id}/archive`, { archived: archiving });
          toast(res.message, 'success');
          await load();
        } catch (err) { errorToast(err); }
      });
    }

    const deleteBtn = el.querySelector('#btn-delete');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'حذف أمر العمل',
          message: `سيتم حذف الأمر رقم ${data.order.wo_number} وجميع سجله ومرفقاته نهائياً. لا يمكن التراجع.`,
          confirmText: 'حذف نهائي',
          danger: true,
        });
        if (!ok) return;
        try {
          const res = await api.del(`/api/work-orders/${data.order.id}`);
          toast(res.message, 'success');
          location.hash = '#/work-orders';
        } catch (err) { errorToast(err); }
      });
    }

    el.querySelector('#btn-print').addEventListener('click', () => printDoc(data));
  }

  await load();
}

/* ---------------- print ---------------- */
function printDoc(data) {
  const o = data.order;
  const rows = (label, val) => `<div><b>${esc(label)}</b>${esc(val || '—')}</div>`;
  const visitsRows = data.visits.length ? `<table><thead><tr><th>التاريخ</th><th>المقاول</th><th>المنفّذون</th><th>الأعمال المنفذة</th><th>الحالة</th></tr></thead>
    <tbody>${data.visits.map((v) => `<tr><td>${esc(fmtDayKey(v.visit_date))}${v.visit_time ? ' ' + esc(fmtTime(v.visit_time)) : ''}</td>
      <td>${esc(v.contractor_name || '')}</td><td>${esc(v.representatives || '—')}</td><td>${esc(v.work_done || '—')}</td>
      <td>${esc(metaLabel(state.meta.visitStatuses, v.status))}</td></tr>`).join('')}</tbody></table>` : '<div style="font-size:11px;color:#666">لا توجد زيارات مرتبطة.</div>';

  const html = `<div class="print-doc">
    <div class="p-head">
      <div><div class="p-brand">MITHAQ</div><div class="p-sub">نظام إدارة الصيانة وأوامر العمل</div></div>
      <div style="text-align:end"><h1>أمر عمل رقم ${esc(o.wo_number)}</h1>
        <div class="p-sub">تاريخ الطباعة: ${esc(fmtDateTime(Date.now()))}</div></div>
    </div>
    <div class="p-grid">
      ${rows('الموقع', o.site_name || siteName(o.site_id))}
      ${rows('القسم', deptLabel(o.department) || dataText(o.department, o.department_en))}
      ${rows('الحالة', metaLabel(state.meta.statuses, o.status))}
      ${rows('الأولوية', metaLabel(state.meta.priorities, o.priority))}
      ${rows('الموقع / التحويلة', dataText(o.location, o.location_en))}
      ${rows('المكتب / الوحدة', dataText(o.office, o.office_en))}
      ${rows('تاريخ الإنشاء', fmtDateTime(o.created_at))}
      ${rows('تاريخ الاستحقاق', o.due_date ? fmtDayKey(o.due_date) : '—')}
      ${rows('المقاول', data.contractor?.name)}
      ${rows('العقد', data.contract ? `${data.contract.number} — ${data.contract.title}` : '')}
      ${rows('تاريخ التسليم', o.delivered_at ? fmtDateTime(o.delivered_at) : '')}
      ${rows('المستلم', o.delivered_to)}
    </div>
    <div class="p-section"><h2>وصف المشكلة</h2>
      <div style="border:1px solid #ccc;padding:10px;font-size:12px;line-height:1.8;min-height:70px;white-space:pre-wrap">${esc(dataText(o.description, o.description_en))}</div>
    </div>
    <div class="p-section"><h2>الزيارات المرتبطة</h2>${visitsRows}</div>
    <div class="p-section"><h2>المرفقات</h2>
      <div style="font-size:11px">${data.attachments.length ? data.attachments.map((a) => esc(a.original_name)).join('، ') : 'لا توجد مرفقات.'}</div>
    </div>
    <div class="p-section" style="display:flex;justify-content:space-between;gap:20px;margin-top:40px">
      <div style="flex:1;border-top:1px solid #777;padding-top:6px;font-size:11px;text-align:center">توقيع فني الصيانة</div>
      <div style="flex:1;border-top:1px solid #777;padding-top:6px;font-size:11px;text-align:center">توقيع المستلم</div>
      <div style="flex:1;border-top:1px solid #777;padding-top:6px;font-size:11px;text-align:center">اعتماد الإدارة</div>
    </div>
    <div class="p-foot"><span>Mithaq Platform — نسخة إلكترونية</span><span>${esc(fmtDateTime(Date.now()))}</span></div>
  </div>`;
  printHtml(html);
}
