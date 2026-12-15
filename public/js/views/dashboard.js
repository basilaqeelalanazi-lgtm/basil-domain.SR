import { api } from '../api.js';
import { L, dataText, deptLabel } from '../i18n.js';
import { state, siteShort } from '../state.js';
import { esc, icon, fmtNum, fmtDate, fmtDayKey, fmtTime, timeAgo } from '../utils.js';
import { statusBadge, priorityBadge, expiryBadge, emptyState, toast, errorToast } from '../ui.js';
import { trendChart, donutChart, visitsChart } from '../charts.js';

function kpi({ label, value, iconName, tone, foot = '', href = '' }) {
  return `<div class="kpi" ${href ? `data-href="${href}"` : ''}>
    <div class="kpi-top"><div class="kpi-icon tone-${tone}">${icon(iconName)}</div></div>
    <div class="kpi-label">${esc(label)}</div>
    <div class="kpi-value mono">${fmtNum(value)}</div>
    ${foot ? `<div class="kpi-foot">${foot}</div>` : ''}
  </div>`;
}

function orderRow(r) {
  return `<div class="list-row" data-order="${r.id}">
    <div class="avatar sm mono" style="border-radius:9px">#${esc(r.wo_number)}</div>
    <div class="lr-main">
      <div class="lr-title">${esc(dataText(r.description, r.description_en) || L('بدون وصف', 'No description', 'کوئی تفصیل نہیں', 'कोई विवरण नहीं'))}</div>
      <div class="lr-sub">${esc(siteShort(r.site_id))} · ${esc(deptLabel(r.department) || dataText(r.department, r.department_en))}${r.contractor_name ? ' · ' + esc(r.contractor_name) : ''}</div>
    </div>
    <div class="lr-end">
      ${statusBadge(r.status)}
      <div class="lr-sub" style="margin-top:3px">${esc(timeAgo(r.created_at))}</div>
    </div>
  </div>`;
}

export async function render(el, ctx) {
  const days = Number(ctx.query.days) || 30;
  const data = await api.get(`/api/dashboard?days=${days}`);
  const { kpis, statusBreakdown, trend, visitsTrend, expiringContracts, recentOrders, recentVisits, recentActivity } = data;
  const hasVisits = visitsTrend.some((v) => (v.count || 0) > 0);
  const today = new Date();

  el.innerHTML = `
    <div class="dash-top">
      <div>
        <div class="dash-hello">أهلاً، ${esc(state.user.name)}</div>
        <div class="sub" style="color:var(--muted);font-size:12.5px;margin-top:2px">
          <bdi>${esc(fmtDayKey(today.toISOString().slice(0, 10)))}</bdi> — إليك ملخص حركة الصيانة وأوامر العمل.
        </div>
      </div>
      <div class="flex-center gap-2">
        <div class="period-tabs">
          ${[7, 30, 90].map((d) => `<button type="button" data-days="${d}" class="${d === days ? 'active' : ''}">${d === 7 ? 'آخر أسبوع' : d === 30 ? 'آخر 30 يوم' : 'آخر 90 يوم'}</button>`).join('')}
        </div>
        <button type="button" class="btn btn-sm" id="dash-refresh">${icon('refresh')} تحديث</button>
      </div>
    </div>

    <div class="kpi-grid">
      ${kpi({ label: 'إجمالي أوامر العمل', value: kpis.total, iconName: 'orders', tone: 'blue', foot: `أُضيف خلال الفترة: <b class="mono">${fmtNum(kpis.createdInPeriod)}</b>`, href: '#/work-orders?status=all' })}
      ${kpi({ label: 'تحت الإجراء', value: kpis.inProgress, iconName: 'refresh', tone: 'amber', foot: 'قيد المعالجة حالياً', href: '#/work-orders?status=in_progress' })}
      ${kpi({ label: 'بانتظار قطع الغيار', value: kpis.waitingParts, iconName: 'clock', tone: 'violet', foot: 'بانتظار التوريد', href: '#/work-orders?status=waiting_parts' })}
      ${kpi({ label: 'متأخرة عن الاستحقاق', value: kpis.overdue, iconName: 'alert', tone: 'rose', foot: `<span class="${kpis.overdue ? 'text-danger' : 'text-muted'}">تحتاج متابعة عاجلة</span>`, href: '#/work-orders?overdue=1' })}
      ${kpi({ label: 'مغلقة', value: kpis.closed, iconName: 'check-circle', tone: 'emerald', foot: `أُغلقت خلال الفترة: <b class="mono">${fmtNum(kpis.closedInPeriod)}</b>`, href: '#/work-orders?status=closed' })}
      ${kpi({ label: 'زيارات الفترة', value: kpis.visitsInPeriod, iconName: 'visits', tone: 'sky', foot: `متوسط الإغلاق: <b class="mono">${kpis.avgCloseHours ?? '—'}</b> ساعة`, href: '#/visits' })}
      ${kpi({ label: 'مقاولون نشطون', value: kpis.contractorsActive, iconName: 'contractors', tone: 'gold', foot: 'ملفات مقاولي الباطن', href: '#/contractors' })}
      ${kpi({ label: 'عقود سارية', value: kpis.contractsActive, iconName: 'contracts', tone: 'emerald', foot: `تنتهي قريباً: <b class="${kpis.contractsExpiring ? 'warn' : ''}">${fmtNum(kpis.contractsExpiring)}</b>`, href: '#/contracts' })}
    </div>

    <div class="dash-grid">
      <section class="panel">
        <div class="panel-head">
          <div><h3>اتجاه أوامر العمل</h3><div class="sub">الإنشاء والإغلاق اليومي خلال الفترة</div></div>
          <div class="chart-legend" style="padding:0">
            <span class="lg"><span class="sw" style="background:var(--primary)"></span> أُنشئت</span>
            <span class="lg"><span class="sw" style="background:var(--accent)"></span> أُغلقت</span>
          </div>
        </div>
        <div class="chart-box" id="chart-trend"></div>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h3>توزيع الحالات</h3><div class="sub">أوامر العمل النشطة والمغلقة</div></div></div>
        <div class="chart-box" id="chart-donut" style="padding:16px 12px"></div>
      </section>
    </div>

    <div class="dash-grid even">
      <section class="panel">
        <div class="panel-head">
          <div><h3>أحدث أوامر العمل</h3><div class="sub">آخر ما أُضيف إلى النظام</div></div>
          <a href="#/work-orders" class="fs-12">عرض الكل ${icon('chevron-left', 'icon-sm')}</a>
        </div>
        <div class="list-clean">
          ${recentOrders.length ? recentOrders.map(orderRow).join('') : emptyState({ iconName: 'orders', title: 'لا توجد أوامر بعد' })}
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div><h3>عقود تنتهي قريباً</h3><div class="sub">خلال ${fmtNum(state.meta.contractWarnDays || 30)} يوماً</div></div>
          <a href="#/contracts?expiring=1" class="fs-12">عرض الكل ${icon('chevron-left', 'icon-sm')}</a>
        </div>
        <div class="list-clean">
          ${expiringContracts.length ? expiringContracts.map((c) => `<div class="list-row" data-contract="${c.id}">
            <div class="avatar sm" style="border-radius:9px">${icon('contracts')}</div>
            <div class="lr-main">
              <div class="lr-title">${esc(c.title)}</div>
              <div class="lr-sub">${esc(c.number)} · ${esc(c.contractor_name)}</div>
            </div>
            <div class="lr-end">${expiryBadge({ ...c, status: c.status })}
              <div class="lr-sub" style="margin-top:3px">${esc(fmtDayKey(c.end_date))}</div>
            </div>
          </div>`).join('') : emptyState({ iconName: 'check-circle', title: 'لا توجد عقود قريبة الانتهاء' })}
        </div>
      </section>
    </div>

    <div class="dash-grid even">
      <section class="panel">
        <div class="panel-head"><div><h3>زيارات المقاولين</h3><div class="sub">آخر 8 أسابيع</div></div>
          <a href="#/visits" class="fs-12">سجل الزيارات ${icon('chevron-left', 'icon-sm')}</a></div>
        ${hasVisits ? '<div class="chart-box" id="chart-visits"></div>' : `<div class="empty">${icon('visits')}<div class="t">لا توجد زيارات مسجلة</div><div class="s">ستظهر هنا حركة الزيارات خلال آخر 8 أسابيع عند تسجيلها.</div></div>`}
        ${recentVisits.length ? `<div class="list-clean" style="border-top:1px solid var(--border)">
          ${recentVisits.slice(0, 3).map((v) => `<div class="list-row" data-visit="${v.id}">
            <div class="activity-dot" style="background:var(--tone-violet-fg)"></div>
            <div class="lr-main"><div class="lr-title">${esc(v.contractor_name)}${v.wo_number ? ` <span class="badge badge-soft">#${esc(v.wo_number)}</span>` : ''}</div>
              <div class="lr-sub">${esc(fmtDayKey(v.visit_date))}${v.visit_time ? ' · ' + esc(fmtTime(v.visit_time)) : ''} — ${esc((v.work_done || '').slice(0, 70) || 'زيارة مقاول')}</div></div>
          </div>`).join('')}
        </div>` : ''}
      </section>

      <section class="panel">
        <div class="panel-head"><div><h3>آخر العمليات</h3><div class="sub">سجل التحديثات على أوامر العمل</div></div>
          ${state.perms.canViewActivity ? `<a href="#/activity" class="fs-12">السجل الكامل ${icon('chevron-left', 'icon-sm')}</a>` : ''}</div>
        <div class="list-clean">
          ${recentActivity.length ? recentActivity.map((a) => `<div class="list-row" ${a.wo_id ? `data-order="${a.wo_id}"` : ''}>
            <div class="activity-dot" style="background:var(--accent)"></div>
            <div class="lr-main">
              <div class="lr-title">${esc(a.details || a.action)}</div>
              <div class="lr-sub">${esc(a.name || a.username || '')}${a.wo_number ? ' · أمر #' + esc(a.wo_number) : ''} · ${esc(timeAgo(a.created_at))}</div>
            </div>
          </div>`).join('') : emptyState({ iconName: 'activity', title: 'لا توجد عمليات مسجلة' })}
        </div>
      </section>
    </div>`;

  trendChart(el.querySelector('#chart-trend'), trend);
  donutChart(el.querySelector('#chart-donut'), statusBreakdown, kpis.total);
  visitsChart(el.querySelector('#chart-visits'), visitsTrend);

  el.querySelectorAll('.period-tabs button').forEach((b) => {
    b.addEventListener('click', () => { location.hash = `#/dashboard?days=${b.dataset.days}`; });
  });
  el.querySelector('#dash-refresh').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await render(el, { ...ctx, query: { ...ctx.query, days: String(days) } });
      toast('تم تحديث لوحة التحكم.', 'success');
    } catch (err) { errorToast(err); btn.disabled = false; }
  });

  el.querySelectorAll('[data-href]').forEach((card) => {
    card.addEventListener('click', () => { location.hash = card.dataset.href; });
  });
  el.querySelectorAll('[data-order]').forEach((row) => {
    row.addEventListener('click', () => { location.hash = `#/work-orders/${row.dataset.order}`; });
  });
  el.querySelectorAll('[data-contract]').forEach((row) => {
    row.addEventListener('click', () => { location.hash = `#/contracts/${row.dataset.contract}`; });
  });
  el.querySelectorAll('[data-visit]').forEach((row) => {
    row.addEventListener('click', () => { location.hash = `#/visits?open=${row.dataset.visit}`; });
  });
}
