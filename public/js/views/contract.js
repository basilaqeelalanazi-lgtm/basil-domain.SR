import { api } from '../api.js';
import { dataText, deptLabel } from '../i18n.js';
import { state, siteShort, metaLabel } from '../state.js';
import { esc, icon, fmtNum, fmtDayKey, fmtDateTime, fmtMoney, initials } from '../utils.js';
import {
  contractStatusBadge, expiryBadge, statusBadge, visitStatusBadge, emptyState,
  confirmDialog, toast, errorToast, attachmentsSection,
} from '../ui.js';
import { openContractForm } from './contracts.js';

export async function render(el, ctx) {
  const id = Number(ctx.params.id);
  let data = null;
  let activeTab = ctx.query.tab === 'files' ? 'files' : 'orders';
  let tabScrolled = false;

  async function load() {
    data = await api.get(`/api/contracts/${id}`);
    paint();
  }

  function ordersHtml() {
    if (!data.workOrders.length) return emptyState({ iconName: 'orders', title: 'لا توجد أوامر عمل مرتبطة بهذا العقد' });
    return `<div class="table-wrap"><table class="data">
      <thead><tr><th>رقم الأمر</th><th>القسم</th><th>الوصف</th><th>الموقع</th><th>الحالة</th><th>الاستحقاق</th><th></th></tr></thead>
      <tbody>${data.workOrders.map((w) => `<tr class="clickable" data-order="${w.id}">
        <td class="mono cell-main">#${esc(w.wo_number)}</td>
        <td>${esc((deptLabel(w.department) || dataText(w.department, w.department_en) || '—'))}</td>
        <td><div class="cell-desc">${esc(dataText(w.description, w.description_en))}</div></td>
        <td class="cell-nowrap">${esc(siteShort(w.site_id))}</td>
        <td>${statusBadge(w.status)}</td>
        <td class="cell-nowrap">${w.due_date ? esc(fmtDayKey(w.due_date)) : '—'}</td>
        <td class="cell-actions"><span class="row-icon-btn">${icon('chevron-left')}</span></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function visitsHtml() {
    if (!data.visits.length) return emptyState({ iconName: 'visits', title: 'لا توجد زيارات خلال فترة العقد' });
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

  function paint() {
    const k = data.contract;
    const c = data.contractor;
    const canManage = state.perms.canManageContracts;

    el.innerHTML = `
      <div class="flex-center gap-2 mb-3" style="flex-wrap:wrap">
        <a class="btn btn-sm btn-ghost" href="#/contracts">${icon('arrow')} العقود</a>
        <span class="fs-11 text-muted">${esc(fmtDateTime(k.created_at))}</span>
      </div>

      <section class="panel">
        <div class="detail-head">
          <div style="min-width:0">
            <div class="detail-title">
              <h2 class="mono">${esc(k.number)}</h2>
              ${contractStatusBadge(k.status)}
              ${expiryBadge(k)}
            </div>
            <div class="text-muted" style="margin-top:4px">${esc(k.title)}</div>
            ${c ? `<a class="fs-12 flex-center gap-2 mt-2" href="#/contractors/${c.id}">
              <div class="avatar sm" data-no-translate>${esc(initials(c.name))}</div> ${esc(c.name)}${c.company ? ' — ' + esc(c.company) : ''}
            </a>` : ''}
          </div>
          <div class="detail-actions">
            <a class="btn" href="#/work-orders?status=all&contractId=${k.id}">${icon('orders')} أوامر العقد</a>
            ${canManage ? `<button type="button" class="btn" id="kp-edit">${icon('edit')} تعديل العقد</button>
            <button type="button" class="btn btn-danger" id="kp-del">${icon('trash')} حذف</button>` : ''}
          </div>
        </div>
      </section>

      <div class="detail-grid">
        <div style="min-width:0;display:flex;flex-direction:column;gap:16px">
          <section class="info-grid">
            <div class="info-item"><div class="k">رقم العقد</div><div class="v mono">${esc(k.number)}</div></div>
            <div class="info-item"><div class="k">المقاول</div><div class="v">${esc(k.contractor_name || c?.name || '—')}</div></div>
            <div class="info-item"><div class="k">تاريخ البداية</div><div class="v">${esc(fmtDayKey(k.start_date))}</div></div>
            <div class="info-item"><div class="k">تاريخ النهاية</div><div class="v">${esc(fmtDayKey(k.end_date))}</div></div>
            <div class="info-item"><div class="k">قيمة العقد</div><div class="v">${esc(fmtMoney(k.value))}</div></div>
            <div class="info-item"><div class="k">المتبقي على الانتهاء</div><div class="v">${k.days_left === null || k.days_left === undefined ? '—' : (k.days_left < 0 ? `منتهي منذ ${fmtNum(Math.abs(k.days_left))} يوم` : `${fmtNum(k.days_left)} يوم`)}</div></div>
            <div class="info-item"><div class="k">الحالة</div><div class="v" style="font-weight:500">${esc(metaLabel(state.meta.contractStatuses, k.status))}</div></div>
            <div class="info-item"><div class="k">آخر تحديث</div><div class="v" style="font-weight:500">${esc(k.updated_by || '—')} · ${esc(fmtDateTime(k.updated_at))}</div></div>
            <div class="info-item span-2"><div class="k">نطاق الأعمال</div><div class="v light">${esc(k.scope || '—')}</div></div>
            ${k.notes ? `<div class="info-item span-2"><div class="k">ملاحظات</div><div class="v light">${esc(k.notes)}</div></div>` : ''}
          </section>

          <section class="panel" style="overflow:hidden">
            <div class="tabs">
              <button type="button" class="tab ${activeTab === 'orders' ? 'active' : ''}" data-tab="orders">${icon('orders')} أوامر العمل <span class="n">${fmtNum(data.workOrders.length)}</span></button>
              <button type="button" class="tab ${activeTab === 'visits' ? 'active' : ''}" data-tab="visits">${icon('visits')} الزيارات <span class="n">${fmtNum(data.visits.length)}</span></button>
              <button type="button" class="tab ${activeTab === 'files' ? 'active' : ''}" data-tab="files">${icon('paperclip')} نسخة العقد والمستندات <span class="n">${fmtNum(data.attachments.length)}</span></button>
            </div>
            <div class="tab-panel ${activeTab === 'orders' ? '' : 'hidden'}" data-panel="orders" style="padding:0">${ordersHtml()}</div>
            <div class="tab-panel ${activeTab === 'visits' ? '' : 'hidden'}" data-panel="visits" style="padding:0">${visitsHtml()}</div>
            <div class="tab-panel ${activeTab === 'files' ? '' : 'hidden'}" data-panel="files"><div id="kp-att"></div></div>
          </section>
        </div>

        <aside class="side-card">
          <div class="mini-card">
            <div class="mc-head">${icon('building')} بيانات المقاول</div>
            <div class="mc-main">${esc(c?.name || '—')}</div>
            <div class="mc-sub">${esc(c?.company || '')}</div>
            <div class="mc-sub">${c?.phone ? esc(c.phone) : ''}${c?.email ? ' · ' + esc(c.email) : ''}</div>
            <a class="btn btn-sm mt-2" href="#/contractors/${c?.id || ''}">${icon('contractors')} ملف المقاول</a>
          </div>
          <div class="mini-card">
            <div class="mc-head">${icon('link')} إحصاءات</div>
            <div style="display:grid;gap:6px;font-size:12px">
              <div class="flex" style="justify-content:space-between"><span class="text-muted">أوامر مرتبطة</span><b>${fmtNum(data.workOrders.length)}</b></div>
              <div class="flex" style="justify-content:space-between"><span class="text-muted">زيارات الفترة</span><b>${fmtNum(data.visits.length)}</b></div>
              <div class="flex" style="justify-content:space-between"><span class="text-muted">المستندات</span><b>${fmtNum(data.attachments.length)}</b></div>
            </div>
          </div>
          <div class="mini-card">
            <div class="mc-head">${icon('alert')} تنبيه التجديد</div>
            <div class="fs-12 text-muted">${k.days_left === null || k.days_left === undefined ? 'لا يوجد تاريخ انتهاء محدد.' : k.days_left < 0 ? 'انتهى العقد — يلزم التجديد أو الأرشفة.' : k.days_left <= (state.meta.contractWarnDays || 30) ? `العقد ينتهي خلال ${fmtNum(k.days_left)} يوم — ابدأ إجراءات التجديد.` : 'العقد ساري ضمن المدة الطبيعية.'}</div>
          </div>
        </aside>
      </div>`;

    el.querySelectorAll('.tabs .tab').forEach((t) => t.addEventListener('click', () => {
      activeTab = t.dataset.tab;
      el.querySelectorAll('.tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      el.querySelectorAll('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== activeTab));
    }));
    el.querySelectorAll('[data-order]').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/work-orders/${tr.dataset.order}`; }));
    el.querySelectorAll('[data-visit]').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      location.hash = `#/visits?open=${tr.dataset.visit}`;
    }));

    attachmentsSection(el.querySelector('#kp-att'), {
      entityType: 'contract',
      entityId: k.id,
      items: data.attachments,
      reload: load,
    });

    const editBtn = el.querySelector('#kp-edit');
    if (editBtn) editBtn.addEventListener('click', () => openContractForm(k, async () => {
      toast('تم تحديث العقد.', 'success');
      await load();
    }));

    const delBtn = el.querySelector('#kp-del');
    if (delBtn) delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'حذف العقد',
        message: `سيتم حذف العقد «${k.number}» وكل مستنداته نهائياً. لا يمكن حذف عقد مرتبط بأوامر عمل.`,
        confirmText: 'حذف', danger: true,
      });
      if (!ok) return;
      try {
        const res = await api.del(`/api/contracts/${k.id}`);
        toast(res.message, 'success');
        location.hash = '#/contracts';
      } catch (err) { errorToast(err); }
    });

    if (activeTab === 'files' && !tabScrolled) {
      tabScrolled = true;
      el.querySelector('.tabs')?.scrollIntoView({ block: 'center' });
    }
  }

  await load();
}
