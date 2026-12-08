import { api, qstring } from '../api.js';
import { esc, icon, fmtDateTime, fmtNum, debounce } from '../utils.js';
import {
  viewHeader, skeletonRows, pagerHtml, bindPager, emptyState, errorToast,
} from '../ui.js';

const ENTITY_LABELS = {
  work_order: 'أمر عمل', visit: 'زيارة', contract: 'عقد', contractor: 'مقاول',
  user: 'مستخدم', report: 'تقرير', attachment: 'مرفق', settings: 'إعدادات',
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

  el.innerHTML = `
    ${viewHeader({ title: 'سجل النشاط', sub: 'تتبع كل إضافة وتعديل وحذف في النظام مع المستخدم والوقت' })}
    <div class="toolbar">
      <div class="search-field">
        ${icon('search')}
        <input type="search" id="ac-q" placeholder="بحث في الإجراءات والتفاصيل…" value="${esc(F.q)}" autocomplete="off">
      </div>
      <div class="spacer"></div>
      <button type="button" class="btn" id="ac-filter-btn">${icon('filter')} فلاتر</button>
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
        <thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>التفاصيل</th><th>الكيان</th><th>IP</th></tr></thead>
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
    if (!data.items.length) {
      body.innerHTML = `<tr><td colspan="6">${emptyState({ iconName: 'activity', title: 'لا توجد نتائج مطابقة' })}</td></tr>`;
    } else {
      body.innerHTML = data.items.map((r) => `<tr>
        <td class="cell-nowrap fs-11">${esc(fmtDateTime(r.at))}</td>
        <td class="cell-nowrap">
          <div class="cell-main" style="font-size:12px">${esc(r.name || r.username || '—')}</div>
          ${r.name && r.username ? `<div class="cell-sub mono">${esc(r.username)}</div>` : ''}
        </td>
        <td class="cell-nowrap">${esc(r.action)}</td>
        <td><div class="cell-desc">${esc(r.details || '—')}</div></td>
        <td class="cell-nowrap fs-11">${esc(ENTITY_LABELS[r.entity_type] || r.entity_type || '—')}${r.entity_id ? ` <span class="text-muted">#${esc(r.entity_id)}</span>` : ''}</td>
        <td class="cell-nowrap fs-11 mono text-muted">${esc(r.ip || '—')}</td>
      </tr>`).join('');
    }

    el.querySelector('#ac-pager').innerHTML = pagerHtml(data);
    bindPager(el.querySelector('#ac-pager'), data, {
      onPage: (p) => { F.page = p; refreshUrl(); load(); },
      onSize: (s) => { F.size = s; F.page = 1; refreshUrl(); load(); },
    });
    chips();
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

  await load();
}
