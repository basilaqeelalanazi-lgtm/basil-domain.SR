import { api } from '../api.js';
import { state, siteShort, metaLabel } from '../state.js';
import { esc, icon, fmtNum, fmtDayKey, fmtDateTime, fmtMoney, initials } from '../utils.js';
import {
  contractorStatusBadge, contractStatusBadge, expiryBadge, statusBadge, visitStatusBadge,
  emptyState, toast, errorToast, attachmentsSection,
} from '../ui.js';
import { openContractorForm } from './contractors.js';

export async function render(el, ctx) {
  const id = Number(ctx.params.id);
  let data = null;
  let activeTab = 'contracts';

  async function load() {
    data = await api.get(`/api/contractors/${id}`);
    paint();
  }

  function contractsHtml() {
    if (!data.contracts.length) return emptyState({ iconName: 'contracts', title: 'لا توجد عقود مسجلة لهذا المقاول' });
    return `<div class="table-wrap"><table class="data">
      <thead><tr><th>رقم العقد</th><th>الاسم</th><th>الفترة</th><th>القيمة</th><th>أوامر مرتبطة</th><th>الحالة</th><th>الانتهاء</th><th></th></tr></thead>
      <tbody>${data.contracts.map((c) => `<tr class="clickable" data-contract="${c.id}">
        <td class="mono cell-main">${esc(c.number)}</td>
        <td>${esc(c.title)}</td>
        <td class="cell-nowrap fs-11">${esc(fmtDayKey(c.start_date))}<br><span class="text-muted">إلى</span> ${esc(fmtDayKey(c.end_date))}</td>
        <td class="cell-nowrap">${esc(fmtMoney(c.value))}</td>
        <td class="num">${fmtNum(c.orders_count ?? '—')}</td>
        <td>${contractStatusBadge(c.status)}</td>
        <td>${expiryBadge(c)}</td>
        <td class="cell-actions"><span class="row-icon-btn">${icon('chevron-left')}</span></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function visitsHtml() {
    if (!data.visits.length) return emptyState({ iconName: 'visits', title: 'لا توجد زيارات مسجلة' });
    return `<div class="table-wrap"><table class="data">
      <thead><tr><th>التاريخ</th><th>أمر العمل</th><th>الأعمال المنفذة</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${data.visits.map((v) => `<tr class="clickable" data-visit="${v.id}">
        <td class="cell-nowrap">${esc(fmtDayKey(v.visit_date))}</td>
        <td>${v.wo_number ? `<span class="badge badge-soft mono">#${esc(v.wo_number)}</span>` : '<span class="text-muted fs-11">عامة</span>'}</td>
        <td><div class="cell-desc">${esc(v.work_done || '—')}</div></td>
        <td>${visitStatusBadge(v.status)}</td>
        <td class="cell-actions"><a class="row-icon-btn" href="#/visits?open=${v.id}" title="عرض">${icon('chevron-left')}</a></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function ordersHtml() {
    if (!data.workOrders.length) return emptyState({ iconName: 'orders', title: 'لا توجد أوامر عمل مرتبطة' });
    return `<div class="table-wrap"><table class="data">
      <thead><tr><th>رقم الأمر</th><th>القسم</th><th>الوصف</th><th>الموقع</th><th>الحالة</th><th>التاريخ</th><th></th></tr></thead>
      <tbody>${data.workOrders.map((w) => `<tr class="clickable" data-order="${w.id}">
        <td class="mono cell-main">#${esc(w.wo_number)}</td>
        <td>${esc(w.department || '—')}</td>
        <td><div class="cell-desc">${esc(w.description || '')}</div></td>
        <td class="cell-nowrap">${esc(siteShort(w.site_id))}</td>
        <td>${statusBadge(w.status)}</td>
        <td class="cell-nowrap">${esc(fmtDayKey(new Date(w.created_at + 3 * 3600e3).toISOString().slice(0, 10)))}</td>
        <td class="cell-actions"><span class="row-icon-btn">${icon('chevron-left')}</span></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function paint() {
    const c = data.contractor;
    const s = data.stats;
    const canManage = state.perms.canManageContractors;

    el.innerHTML = `
      <div class="flex-center gap-2 mb-3" style="flex-wrap:wrap">
        <a class="btn btn-sm btn-ghost" href="#/contractors">${icon('arrow')} مقاولو الباطن</a>
      </div>

      <section class="panel">
        <div class="detail-head">
          <div class="flex-center gap-3" style="min-width:0">
            <div class="avatar lg">${esc(initials(c.name))}</div>
            <div style="min-width:0">
              <div class="detail-title"><h2>${esc(c.name)}</h2>${contractorStatusBadge(c.status)}</div>
              <div class="text-muted fs-12" style="margin-top:2px">${esc(c.company || 'بدون شركة')}${c.specialty ? ' · ' + esc(c.specialty) : ''}</div>
              <div class="flex-center gap-3 mt-2" style="flex-wrap:wrap;font-size:11.5px;color:var(--muted)">
                ${c.phone ? `<span class="meta-inline">${icon('phone')} ${esc(c.phone)}</span>` : ''}
                ${c.email ? `<span class="meta-inline">${icon('mail')} ${esc(c.email)}</span>` : ''}
                <span class="meta-inline">${icon('calendar')} أُضيف ${esc(fmtDateTime(c.created_at))}</span>
              </div>
            </div>
          </div>
          <div class="detail-actions">
            <a class="btn" href="#/visits/schedule?contractorId=${c.id}">${icon('calendar')} جدولة زيارة</a>
            <a class="btn" href="#/visits?contractorId=${c.id}">${icon('visits')} الزيارات</a>
            <a class="btn" href="#/contracts?contractorId=${c.id}">${icon('contracts')} العقود</a>
            ${canManage ? `<button type="button" class="btn" id="cp-edit">${icon('edit')} تعديل الملف</button>` : ''}
          </div>
        </div>
      </section>

      <div class="kpi-grid mt-4">
        <div class="kpi" style="cursor:default"><div class="kpi-icon tone-emerald">${icon('contracts')}</div>
          <div class="kpi-label">العقود</div><div class="kpi-value mono">${fmtNum(s.contracts)}</div>
          <div class="kpi-foot">سارية: <b class="mono">${fmtNum(s.activeContracts)}</b></div></div>
        <div class="kpi" style="cursor:default"><div class="kpi-icon tone-violet">${icon('visits')}</div>
          <div class="kpi-label">الزيارات</div><div class="kpi-value mono">${fmtNum(s.visits)}</div>
          <div class="kpi-foot">${s.lastVisit ? 'آخر زيارة: ' + esc(fmtDayKey(s.lastVisit)) : 'لا زيارات بعد'}</div></div>
        <div class="kpi" style="cursor:default"><div class="kpi-icon tone-blue">${icon('orders')}</div>
          <div class="kpi-label">أوامر العمل</div><div class="kpi-value mono">${fmtNum(s.orders)}</div>
          <div class="kpi-foot">نشطة: <b class="mono">${fmtNum(s.openOrders)}</b></div></div>
        <div class="kpi" style="cursor:default"><div class="kpi-icon tone-gold">${icon('paperclip')}</div>
          <div class="kpi-label">المستندات</div><div class="kpi-value mono">${fmtNum(s.attachments)}</div>
          <div class="kpi-foot">ملفات ومستندات رسمية</div></div>
      </div>

      <div class="detail-grid mt-4">
        <div style="min-width:0">
          <section class="panel" style="overflow:hidden">
            <div class="tabs">
              <button type="button" class="tab ${activeTab === 'contracts' ? 'active' : ''}" data-tab="contracts">${icon('contracts')} العقود <span class="n">${fmtNum(data.contracts.length)}</span></button>
              <button type="button" class="tab ${activeTab === 'visits' ? 'active' : ''}" data-tab="visits">${icon('visits')} الزيارات <span class="n">${fmtNum(data.visits.length)}</span></button>
              <button type="button" class="tab ${activeTab === 'orders' ? 'active' : ''}" data-tab="orders">${icon('orders')} أوامر العمل <span class="n">${fmtNum(data.workOrders.length)}</span></button>
              <button type="button" class="tab ${activeTab === 'files' ? 'active' : ''}" data-tab="files">${icon('paperclip')} الملفات <span class="n">${fmtNum(data.attachments.length)}</span></button>
            </div>
            <div class="tab-panel ${activeTab === 'contracts' ? '' : 'hidden'}" data-panel="contracts" style="padding:0">${contractsHtml()}</div>
            <div class="tab-panel ${activeTab === 'visits' ? '' : 'hidden'}" data-panel="visits" style="padding:0">${visitsHtml()}</div>
            <div class="tab-panel ${activeTab === 'orders' ? '' : 'hidden'}" data-panel="orders" style="padding:0">${ordersHtml()}</div>
            <div class="tab-panel ${activeTab === 'files' ? '' : 'hidden'}" data-panel="files"><div id="cp-att"></div></div>
          </section>
        </div>

        <aside class="side-card">
          <div class="mini-card">
            <div class="mc-head">${icon('user')} بيانات التواصل</div>
            <div style="display:grid;gap:7px;font-size:12.5px">
              <div><span class="text-muted fs-11">الجوال</span><div>${esc(c.phone || '—')}</div></div>
              <div><span class="text-muted fs-11">البريد</span><div dir="ltr" style="text-align:right">${esc(c.email || '—')}</div></div>
              <div><span class="text-muted fs-11">العنوان</span><div>${esc(c.address || '—')}</div></div>
              <div><span class="text-muted fs-11">الرقم الضريبي / السجل</span><div>${esc(c.tax_number || '—')}</div></div>
            </div>
          </div>
          <div class="mini-card">
            <div class="mc-head">${icon('note')} ملاحظات</div>
            <div class="v light" style="font-size:12.5px;white-space:pre-wrap">${esc(c.notes || 'لا توجد ملاحظات.')}</div>
          </div>
          <div class="mini-card">
            <div class="mc-head">${icon('link')} روابط سريعة</div>
            <div style="display:grid;gap:6px">
              <a class="fs-12" href="#/visits?contractorId=${c.id}">${icon('visits', 'icon-sm')} كل زيارات المقاول</a>
              <a class="fs-12" href="#/work-orders?status=all&contractorId=${c.id}">${icon('orders', 'icon-sm')} كل أوامر العمل</a>
              <a class="fs-12" href="#/contracts?contractorId=${c.id}">${icon('contracts', 'icon-sm')} كل العقود</a>
            </div>
          </div>
        </aside>
      </div>`;

    el.querySelectorAll('.tabs .tab').forEach((t) => t.addEventListener('click', () => {
      activeTab = t.dataset.tab;
      el.querySelectorAll('.tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      el.querySelectorAll('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== activeTab));
    }));

    el.querySelectorAll('[data-contract]').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/contracts/${tr.dataset.contract}`; }));
    el.querySelectorAll('[data-order]').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      location.hash = `#/work-orders/${tr.dataset.order}`;
    }));
    el.querySelectorAll('[data-visit]').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      location.hash = `#/visits?open=${tr.dataset.visit}`;
    }));

    attachmentsSection(el.querySelector('#cp-att'), {
      entityType: 'contractor',
      entityId: c.id,
      items: data.attachments,
      reload: load,
    });

    const editBtn = el.querySelector('#cp-edit');
    if (editBtn) editBtn.addEventListener('click', () => openContractorForm(c, async () => {
      toast('تم تحديث ملف المقاول.', 'success');
      await load();
    }));
  }

  await load();
}
