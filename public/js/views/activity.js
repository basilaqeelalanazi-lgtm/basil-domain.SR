import { api, qstring } from '../api.js';
import { state, can } from '../state.js';
import { esc, icon, fmtDateTime, fmtNum, debounce } from '../utils.js';
import {
  viewHeader, skeletonRows, pagerHtml, bindPager, emptyState, errorToast,
  confirmDialog, toast,
} from '../ui.js';

const ENTITY_LABELS = {
  work_order: 'أمر عمل', visit: 'زيارة', contract: 'عقد', contractor: 'مقاول',
  user: 'مستخدم', report: 'تقرير', attachment: 'مرفق', settings: 'إعدادات',
  activity: 'سجل النشاط', visit_plan: 'زيارة دورية',
};

export async function render(el, ctx) {
  const F = {
    q: ctx.query.q || '',
    username: ctx.query.username || '',
    entityType: ctx.query.entityType || '',
    from: ctx.query.from || '',
    to: ctx.query.to || '',
    page: Number(ctx.query.page) || 1,
    size: Number(ctx.query.size) || 50,
  };
  let data = null;
  const canDelete = state.perms.canDeleteActivity || can('activity.delete');

  el.innerHTML = `
    ${viewHeader({ title: 'سجل النشاط', sub: 'تتبع كل إضافة وتعديل وحذف في النظام مع المستخدم والوقت' })}
    <div class="toolbar">
      <div class="search-field">
        ${icon('search')}
        <input type="search" id="ac-q" placeholder="بحث في الإجراءات والتفاصيل…" value="${esc(F.q)}" autocomplete="off">
      </div>
      <div class="spacer"></div>
      <button type="button" class="btn" id="ac-filter-btn">${icon('filter')} فلاتر</button>
      ${canDelete ? `<button type="button" class="btn btn-danger hidden" id="ac-del-selected">${icon('trash')} حذف المحدد (<span id="ac-sel-count">0</span>)</button>
      <button type="button" class="btn btn-danger" id="ac-clear">${icon('trash')} مسح السجل</button>` : ''}
    </div>

    <div class="filters-panel ${F.username || F.entityType || F.from || F.to ? '' : 'hidden'}" id="ac-filters">
      <div class="form-grid">
        <div class="field"><label>المستخدم</label><select id="ac-user"><option value="">كل المستخدمين</option></select></div>
        <div class="field"><label>نوع الكيان</label><select id="ac-entity"><option value="">الكل</option>
          ${Object.entries(ENTITY_LABELS).map(([k, v]) => `<option value="${k}" ${F.entityType === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select></div>
        <div class="field"><label>من تاريخ</label><input type="date" id="ac-from" value="${esc(F.from)}"></div>
        <div class="field"><label>إلى تاريخ</label><input type="date" id="ac-to" value="${esc(F.to)}"></div>
      </div>
      <div class="flex-center gap-2 mt-2">
        <button type="button" class="btn btn-sm" id="ac-reset">${icon('refresh')} إعادة ضبط</button>
      </div>
    </div>

    <div class="chips" id="ac-chips" style="margin-top:12px"></div>

    <section class="panel mt-3" style="overflow:hidden">
      <div class="table-wrap"><table class="data">
        <thead><tr>${canDelete ? '<th class="cell-check"><input type="checkbox" id="ac-check-all" title="تحديد الكل"></th>' : ''}<th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>التفاصيل</th><th>الكيان</th>${canDelete ? '<th></th>' : ''}</tr></thead>
        <tbody id="ac-body">${skeletonRows(6)}</tbody>
      </table></div>
      <div id="ac-pager"></div>
    </section>`;

  function refreshUrl() {
    history.replaceState(null, '', `#/activity${qstring(F)}`);
  }

  function chips() {
    const items = [];
    if (F.username) items.push(`المستخدم: ${F.username}`);
    if (F.entityType) items.push(`النوع: ${ENTITY_LABELS[F.entityType] || F.entityType}`);
    if (F.from) items.push(`من ${F.from}`);
    if (F.to) items.push(`إلى ${F.to}`);
    if (F.q) items.push(`بحث: ${F.q}`);
    el.querySelector('#ac-chips').innerHTML = items.length
      ? items.map((t) => `<span class="chip">${esc(t)}<button type="button" data-chipclear>${icon('x')}</button></span>`).join('') + '<button type="button" class="chip" data-clear-all>مسح الكل</button>'
      : '';
    el.querySelectorAll('[data-chipclear]').forEach((b) => b.addEventListener('click', () => {
      F.q = F.username = F.entityType = F.from = F.to = '';
      F.page = 1;
      syncInputs();
      load();
    }));
    const all = el.querySelector('[data-clear-all]');
    if (all) all.addEventListener('click', () => {
      F.q = F.username = F.entityType = F.from = F.to = '';
      F.page = 1;
      syncInputs();
      load();
    });
  }

  function syncInputs() {
    el.querySelector('#ac-q').value = F.q;
    el.querySelector('#ac-user').value = F.username;
    el.querySelector('#ac-entity').value = F.entityType;
    el.querySelector('#ac-from').value = F.from;
    el.querySelector('#ac-to').value = F.to;
  }

  function paint() {
    const sel = el.querySelector('#ac-user');
    const cur = sel.value;
    sel.innerHTML = '<option value="">كل المستخدمين</option>' + data.users.map((u) => `<option value="${esc(u)}">${esc(u)}</option>`).join('');
    sel.value = F.username || cur;

    const body = el.querySelector('#ac-body');
    const cols = canDelete ? 7 : 5;
    if (!data.items.length) {
      body.innerHTML = `<tr><td colspan="${cols}">${emptyState({ iconName: 'activity', title: 'لا توجد نتائج مطابقة' })}</td></tr>`;
    } else {
      body.innerHTML = data.items.map((r) => `<tr>
        ${canDelete ? `<td class="cell-check"><input type="checkbox" data-check="${r.id}" title="تحديد السجل"></td>` : ''}
        <td class="cell-nowrap fs-11">${esc(fmtDateTime(r.at))}</td>
        <td class="cell-nowrap">
          <div class="cell-main" style="font-size:12px">${esc(r.name || r.username || '—')}</div>
          ${r.name && r.username ? `<div class="cell-sub mono">${esc(r.username)}</div>` : ''}
        </td>
        <td class="cell-nowrap">${esc(r.action)}</td>
        <td><div class="cell-desc">${esc(r.details || '—')}</div></td>
        <td class="cell-nowrap fs-11">${esc(ENTITY_LABELS[r.entity_type] || r.entity_type || '—')}${r.entity_id ? ` <span class="text-muted">#${esc(r.entity_id)}</span>` : ''}</td>
        ${canDelete ? `<td class="cell-actions"><button type="button" class="row-icon-btn danger" data-del-log="${r.id}" title="حذف السجل">${icon('trash')}</button></td>` : ''}
      </tr>`).join('');
      bindRowDeletes();
      bindSelection();
    }

    el.querySelector('#ac-pager').innerHTML = pagerHtml(data);
    bindPager(el.querySelector('#ac-pager'), data, {
      onPage: (p) => { F.page = p; refreshUrl(); load(); },
      onSize: (s) => { F.size = s; F.page = 1; refreshUrl(); load(); },
    });
    chips();
  }

  function bindRowDeletes() {
    el.querySelectorAll('[data-del-log]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'حذف سجل النشاط',
        message: 'سيتم حذف هذا السجل نهائياً من سجل النشاط. هل تريد المتابعة؟',
        confirmText: 'حذف',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/api/activity/${b.dataset.delLog}`);
        toast('تم حذف السجل.', 'success');
        await load();
      } catch (err) { errorToast(err); }
    }));
  }

  function selectedIds() {
    return Array.from(el.querySelectorAll('#ac-body [data-check]:checked'))
      .map((c) => Number(c.dataset.check));
  }

  function updateSelection() {
    const boxes = el.querySelectorAll('#ac-body [data-check]');
    const n = selectedIds().length;
    const btn = el.querySelector('#ac-del-selected');
    if (btn) {
      btn.classList.toggle('hidden', n === 0);
      el.querySelector('#ac-sel-count').textContent = String(n);
    }
    const all = el.querySelector('#ac-check-all');
    if (all) {
      all.checked = boxes.length > 0 && n === boxes.length;
      all.indeterminate = n > 0 && n < boxes.length;
    }
  }

  function bindSelection() {
    el.querySelectorAll('#ac-body [data-check]').forEach((c) => c.addEventListener('change', updateSelection));
    updateSelection();
  }

  async function load() {
    try {
      data = await api.get(`/api/activity${qstring(F)}`);
      if (!data.items.length && data.total && F.page > data.pages) {
        F.page = data.pages;
        return load();
      }
      paint();
    } catch (err) { errorToast(err); }
  }

  const doSearch = debounce(() => { F.page = 1; refreshUrl(); load(); }, 300);
  el.querySelector('#ac-q').addEventListener('input', (e) => { F.q = e.target.value.trim(); doSearch(); });
  el.querySelector('#ac-user').addEventListener('change', (e) => { F.username = e.target.value; F.page = 1; refreshUrl(); load(); });
  el.querySelector('#ac-entity').addEventListener('change', (e) => { F.entityType = e.target.value; F.page = 1; refreshUrl(); load(); });
  el.querySelector('#ac-from').addEventListener('change', (e) => { F.from = e.target.value; F.page = 1; refreshUrl(); load(); });
  el.querySelector('#ac-to').addEventListener('change', (e) => { F.to = e.target.value; F.page = 1; refreshUrl(); load(); });
  el.querySelector('#ac-filter-btn').addEventListener('click', () => el.querySelector('#ac-filters').classList.toggle('hidden'));
  el.querySelector('#ac-reset').addEventListener('click', () => {
    F.q = F.username = F.entityType = F.from = F.to = '';
    F.page = 1;
    syncInputs();
    refreshUrl();
    load();
  });
  const checkAll = el.querySelector('#ac-check-all');
  if (checkAll) checkAll.addEventListener('change', () => {
    el.querySelectorAll('#ac-body [data-check]').forEach((c) => { c.checked = checkAll.checked; });
    updateSelection();
  });
  const delSelected = el.querySelector('#ac-del-selected');
  if (delSelected) delSelected.addEventListener('click', async () => {
    const ids = selectedIds();
    if (!ids.length) return;
    const ok = await confirmDialog({
      title: 'حذف السجلات المحددة',
      message: `سيتم حذف ${ids.length} سجل نهائياً من سجل النشاط. هل تريد المتابعة؟`,
      confirmText: 'حذف المحدد',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api.del(`/api/activity${qstring({ ids: ids.join(',') })}`);
      toast(res.message || 'تم حذف السجلات المحددة.', 'success');
      await load();
    } catch (err) { errorToast(err); }
  });
  const clearBtn = el.querySelector('#ac-clear');
  if (clearBtn) clearBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'مسح سجل النشاط',
      message: 'سيتم حذف جميع سجلات النشاط نهائياً ولا يمكن التراجع. هل تريد المتابعة؟',
      confirmText: 'مسح الكل',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api.del('/api/activity');
      toast(res.message || 'تم مسح سجل النشاط.', 'success');
      F.page = 1;
      await load();
    } catch (err) { errorToast(err); }
  });

  await load();
}
