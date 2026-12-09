import { api, qstring, download } from '../api.js';
import { isEn } from '../i18n.js';
import { state, siteShort } from '../state.js';
import { esc, icon, fmtNum, fmtDate, todayKey } from '../utils.js';
import {
  viewHeader, statusBadge, skeletonPage, emptyState, printHtml, toast, errorToast,
} from '../ui.js';

const TABS = [
  { key: 'created', label: 'أوامر منشأة', icon: 'plus' },
  { key: 'delivered', label: 'أوامر مسلَّمة', icon: 'send' },
  { key: 'closed', label: 'أوامر مغلقة', icon: 'check-circle' },
  { key: 'previousOpen', label: 'سابقة لم تُغلق', icon: 'alert' },
];

export async function render(el, ctx) {
  let date = ctx.query.date || todayKey();
  let site = ctx.query.site || '';
  let data = null;
  let tab = 'created';
  const allowedSites = state.user.role === 'eye_follow_up'
    ? state.meta.sites.filter((s) => s.id === 'Eye')
    : state.user.role === 'dhahran_follow_up'
      ? state.meta.sites.filter((s) => s.id === 'Dhahran')
      : state.meta.sites;

  function tableHtml(rows) {
    if (!rows.length) return emptyState({ iconName: 'reports', title: 'لا توجد أوامر عمل لهذه القائمة' });
    return `<div class="table-wrap"><table class="data">
      <thead><tr>
        <th>رقم الأمر</th><th>الموقع</th><th>القسم</th><th>الوصف</th>
        <th>المقاول</th><th>الحالة</th><th>الإنشاء</th><th>التسليم</th><th>الإغلاق</th><th></th>
      </tr></thead>
      <tbody>${rows.map((r) => `<tr class="clickable" data-order="${r.id}">
        <td class="mono cell-main">#${esc(r.wo_number)}</td>
        <td class="cell-nowrap">${esc(siteShort(r.site_id))}</td>
        <td class="cell-nowrap">${esc((isEn() && r.department_en) || r.department || '—')}</td>
        <td><div class="cell-desc">${esc((isEn() && r.description_en) || r.description || '')}</div></td>
        <td class="cell-nowrap">${esc(r.contractor_name || '—')}</td>
        <td>${statusBadge(r.status)}</td>
        <td class="cell-nowrap fs-11">${r.created_at ? esc(fmtDate(r.created_at)) : '—'}</td>
        <td class="cell-nowrap fs-11">${r.delivered_at ? esc(fmtDate(r.delivered_at)) : '—'}</td>
        <td class="cell-nowrap fs-11">${r.closed_at ? esc(fmtDate(r.closed_at)) : '—'}</td>
        <td class="cell-actions"><span class="row-icon-btn">${icon('chevron-left')}</span></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function paint() {
    if (!data) return;
    const s = data.summary;
    el.innerHTML = `
      ${viewHeader({
        title: 'التقرير اليومي',
        sub: 'حركة أوامر العمل خلال اليوم المحدد',
        actions: `
          <button type="button" class="btn" id="rp-print">${icon('printer')} طباعة</button>
          ${state.perms.canExport ? `<button type="button" class="btn" id="rp-csv">${icon('download')} تصدير CSV</button>` : ''}`,
      })}

      <div class="toolbar">
        <div class="flex-center gap-2" style="flex-wrap:wrap">
          <label class="fs-12 text-muted">التاريخ</label>
          <input type="date" class="input" id="rp-date" value="${esc(date)}" style="max-width:180px">
          <label class="fs-12 text-muted">الموقع</label>
          <select class="input" id="rp-site" style="max-width:220px">
            <option value="">كل المواقع</option>
            ${allowedSites.map((x) => `<option value="${x.id}" ${site === x.id ? 'selected' : ''}>${esc(x.nameAr)}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-sm" id="rp-refresh">${icon('refresh')} تحديث</button>
        </div>
      </div>

      <div class="kpi-grid" style="margin-top:16px">
        <div class="kpi tone-sky"><div class="kpi-top"><div><div class="kpi-label">أوامر منشأة اليوم</div><div class="kpi-value">${fmtNum(s.created)}</div></div><div class="kpi-icon">${icon('plus')}</div></div></div>
        <div class="kpi tone-emerald"><div class="kpi-top"><div><div class="kpi-label">أوامر مسلَّمة اليوم</div><div class="kpi-value">${fmtNum(s.delivered)}</div></div><div class="kpi-icon">${icon('send')}</div></div></div>
        <div class="kpi tone-teal"><div class="kpi-top"><div><div class="kpi-label">أوامر مغلقة اليوم</div><div class="kpi-value">${fmtNum(s.closed)}</div></div><div class="kpi-icon">${icon('check-circle')}</div></div></div>
        <div class="kpi tone-violet"><div class="kpi-top"><div><div class="kpi-label">متوسط زمن الإغلاق</div><div class="kpi-value">${s.avgCloseHours == null ? '—' : fmtNum(s.avgCloseHours)}<span class="fs-12 text-muted" style="font-weight:500"> ${s.avgCloseHours == null ? '' : 'ساعة'}</span></div></div><div class="kpi-icon">${icon('clock')}</div></div></div>
      </div>

      <section class="panel" style="margin-top:16px;overflow:hidden">
        <div class="tabs">
          ${TABS.map((t) => `<button type="button" class="tab ${tab === t.key ? 'active' : ''}" data-tab="${t.key}">${icon(t.icon)} ${esc(t.label)} <span class="n">${fmtNum((data[t.key] || []).length)}</span></button>`).join('')}
        </div>
        <div id="rp-table">${tableHtml(data[tab] || [])}</div>
      </section>

      <div class="fs-11 text-muted mt-3">تم التوليد: ${esc(fmtDate(data.generatedAt))} · التاريخ: ${esc(data.date)}${data.site ? ' · ' + esc(siteShort(data.site)) : ''}</div>`;

    el.querySelectorAll('.tabs .tab').forEach((t) => t.addEventListener('click', () => {
      tab = t.dataset.tab;
      el.querySelectorAll('.tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      el.querySelector('#rp-table').innerHTML = tableHtml(data[tab] || []);
      bindRows();
    }));
    bindRows();

    el.querySelector('#rp-date').addEventListener('change', (e) => {
      date = e.target.value || todayKey();
      refreshUrl();
      load();
    });
    el.querySelector('#rp-site').addEventListener('change', (e) => {
      site = e.target.value;
      refreshUrl();
      load();
    });
    el.querySelector('#rp-refresh').addEventListener('click', () => {
      el.querySelector('#rp-refresh').classList.add('loading');
      load(true);
    });
    el.querySelector('#rp-print').addEventListener('click', printReport);
    const csvBtn = el.querySelector('#rp-csv');
    if (csvBtn) csvBtn.addEventListener('click', () => download(`/api/reports/daily.csv${qstring({ date, site })}`));
  }

  function bindRows() {
    el.querySelectorAll('[data-order]').forEach((tr) => tr.addEventListener('click', () => {
      location.hash = `#/work-orders/${tr.dataset.order}`;
    }));
  }

  function refreshUrl() {
    const qs = qstring({ date, site });
    history.replaceState(null, '', `#/reports${qs}`);
  }

  function printReport() {
    const s = data.summary;
    const table = (title, rows) => `
      <h3 style="margin:18px 0 8px">${esc(title)} (${fmtNum(rows.length)})</h3>
      ${rows.length ? `<table class="print-table" style="width:100%;border-collapse:collapse;font-size:10.5px">
        <thead><tr>
          ${['رقم الأمر', 'الموقع', 'القسم', 'الوصف', 'المقاول', 'الحالة', 'الإنشاء', 'التسليم', 'الإغلاق'].map((h) => `<th style="border:1px solid #cbd5e1;padding:5px;background:#f1f5f9;text-align:right">${h}</th>`).join('')}
        </tr></thead>
        <tbody>${rows.map((r) => `<tr>
          ${[
            `#${esc(r.wo_number)}`, esc(r.site_name || siteShort(r.site_id)), esc((isEn() && r.department_en) || r.department || '—'),
            esc((isEn() && r.description_en) || r.description || ''), esc(r.contractor_name || '—'),
            esc((state.meta.statuses.find((x) => x.key === r.status) || {}).ar || r.status),
            r.created_at ? esc(fmtDate(r.created_at)) : '—',
            r.delivered_at ? esc(fmtDate(r.delivered_at)) : '—',
            r.closed_at ? esc(fmtDate(r.closed_at)) : '—',
          ].map((c) => `<td style="border:1px solid #cbd5e1;padding:5px;vertical-align:top">${c}</td>`).join('')}
        </tr>`).join('')}</tbody></table>` : '<p style="color:#64748b">لا توجد بيانات.</p>'}`;

    const html = `<div class="print-doc" style="color:#0f172a;font-family:inherit;padding:10px">
      <div style="text-align:center;border-bottom:2px solid #0f172a;padding-bottom:10px">
        <div style="font-size:19px;font-weight:700">نظام إدارة الصيانة — التقرير اليومي</div>
        <div style="font-size:12px;color:#475569;margin-top:4px">التاريخ: ${esc(data.date)}${data.site ? ' · الموقع: ' + esc((state.meta.sites.find((x) => x.id === data.site) || {}).nameAr || data.site) : ''}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:14px">
        ${[
          ['منشأة', s.created], ['مسلَّمة', s.delivered], ['مغلقة', s.closed], ['متوسط الإغلاق (ساعة)', s.avgCloseHours == null ? '—' : fmtNum(s.avgCloseHours)],
        ].map(([k, v]) => `<div style="border:1px solid #cbd5e1;border-radius:8px;padding:8px;text-align:center">
          <div style="font-size:10px;color:#64748b">${k}</div><div style="font-size:17px;font-weight:700">${v}</div></div>`).join('')}
      </div>
      ${table('أوامر منشأة', data.created)}
      ${table('أوامر مسلَّمة', data.delivered)}
      ${table('أوامر مغلقة', data.closed)}
      ${table('سابقة لم تُغلق', data.previousOpen)}
      <div style="margin-top:26px;display:flex;justify-content:space-between;font-size:11px;color:#475569">
        <div>تم التوليد: ${esc(fmtDate(data.generatedAt))}</div>
        <div>توقيع المشرف: ____________________</div>
      </div>
    </div>`;
    printHtml(html);
  }

  async function load(refreshBtn) {
    try {
      data = await api.get(`/api/reports/daily${qstring({ date, site })}`);
      paint();
      if (refreshBtn) toast('تم تحديث التقرير.', 'success');
    } catch (err) {
      errorToast(err);
    }
  }

  el.innerHTML = skeletonPage();
  await load();
}
