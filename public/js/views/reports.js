import { api, qstring, download, loadLookups } from '../api.js';
import { dataText, deptLabel, canonicalDepartment, buildDepartmentOptions } from '../i18n.js';
import { state, siteShort } from '../state.js';
import { esc, icon, fmtNum, fmtDate, fmtDateTime, todayKey } from '../utils.js';
import {
  viewHeader, statusBadge, skeletonPage, emptyState, printHtml, toast, errorToast, openImageViewer, confirmDialog,
} from '../ui.js';

const DAILY_TABS = [
  { key: 'created', label: 'أوامر منشأة', icon: 'plus' },
  { key: 'delivered', label: 'أوامر مسلَّمة', icon: 'send' },
  { key: 'closed', label: 'أوامر مغلقة', icon: 'check-circle' },
  { key: 'previousOpen', label: 'سابقة لم تُغلق', icon: 'alert' },
];

const MONTHLY_SLOTS = [
  { key: 'wo_sheet', label: 'ورقة أمر العمل موقعة' },
  { key: 'before', label: 'قبل' },
  { key: 'after', label: 'بعد' },
];

const REPORT_DEPARTMENTS = [
  'كهرباء',
  'ميكانيكا',
  'تكييف',
  'إلكترونيات',
  'سباكة',
  'نجار',
  'صباغ',
  'بناء',
  'لحام',
  'أجهزة منزلية',
  'غازات طبية',
  'أخرى',
];

const ARABIC_MONTH_NAMES = {
  1: 'يناير', 2: 'فبراير', 3: 'مارس', 4: 'أبريل',
  5: 'مايو', 6: 'يونيو', 7: 'يوليو', 8: 'أغسطس',
  9: 'سبتمبر', 10: 'أكتوبر', 11: 'نوفمبر', 12: 'ديسمبر',
};

function getReportMonthFolder(r) {
  const y = Number(r.year || (r.month ? String(r.month).slice(0, 4) : 0));
  if (r.title && y && String(r.title).includes(`سنة ${y}`)) return 'السنة كاملة';
  const mStr = r.month ? String(r.month).slice(5, 7) : '';
  const mNum = Number(mStr);
  return ARABIC_MONTH_NAMES[mNum] || mStr || 'غير محدد';
}

function monthSortIndex(label) {
  if (label === 'السنة كاملة') return 13;
  for (const [num, name] of Object.entries(ARABIC_MONTH_NAMES)) {
    if (name === label) return Number(num);
  }
  return 0;
}

export async function render(el, ctx) {
  const canWordReports = !!state.perms.canWordReports;
  let mode = (ctx.query.mode === 'archive' && canWordReports)
    ? 'archive'
    : ctx.query.mode === 'monthly'
      ? 'monthly'
      : 'daily';
  let date = ctx.query.date || todayKey();
  let month = ctx.query.month || todayKey().slice(0, 7);
  let site = ctx.query.site || '';
  let department = ctx.query.department || '';
  let selectedYear = ctx.query.year ? Number(ctx.query.year) : null;
  let dailyData = null;
  let monthlyData = null;
  let archiveData = null;
  let generatedData = null;
  let tab = 'created';

  const allowedSites = state.user.role === 'admin'
    ? state.meta.sites
    : state.meta.sites.filter((s) => (state.user.allowedSites || []).includes(s.id));

  let genDateFrom = `${todayKey().slice(0, 7)}-01`;
  let genDateTo = todayKey();
  let genSite = site || (allowedSites.length === 1 ? allowedSites[0].id : '');
  let genDept = '';
  let genBusy = false;
  let idxSite = '';
  let idxYear = null;
  let idxMonth = '';
  let idxDept = '';

  function formatBytes(n) {
    const b = Number(n) || 0;
    if (b <= 0) return '—';
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  }

  let lookups = { contractors: [], departments: [] };
  const woDepartments = () => buildDepartmentOptions(
    [...(state.meta.departments || []), ...(lookups.departments || [])],
  );

  function statusLabelAr(key) {
    return (state.meta.statuses.find((x) => x.key === key) || {}).ar || key;
  }

  const standaloneArchive = !!ctx.standaloneArchive;

  function refreshUrl() {
    if (standaloneArchive) {
      history.replaceState(null, '', `#/word-reports${qstring({ year: selectedYear || '', site })}`);
      return;
    }
    const qs = mode === 'monthly'
      ? qstring({ mode: 'monthly', month, site, department })
      : mode === 'archive'
        ? qstring({ mode: 'archive', year: selectedYear || '', site })
        : qstring({ date, site });
    history.replaceState(null, '', `#/reports${qs}`);
  }

  function modeSwitchHtml() {
    if (standaloneArchive) return '';
    return `<div class="tabs mr-mode-tabs" style="margin-bottom:14px">
      <button type="button" class="tab ${mode === 'daily' ? 'active' : ''}" data-mode="daily">${icon('calendar')} التقرير اليومي</button>
      <button type="button" class="tab ${mode === 'monthly' ? 'active' : ''}" data-mode="monthly">${icon('reports')} التقرير الشهري لجميع الأقسام (3 ملفات)</button>
      ${canWordReports ? `<button type="button" class="tab ${mode === 'archive' ? 'active' : ''}" data-mode="archive">${icon('folder')} تقارير Word (الأرشيف السنوي)</button>` : ''}
    </div>`;
  }

  function dailyTableHtml(rows) {
    if (!rows.length) return emptyState({ iconName: 'reports', title: 'لا توجد أوامر عمل لهذه القائمة' });
    return `<div class="table-wrap"><table class="data">
      <thead><tr>
        <th>رقم الأمر</th><th>الموقع</th><th>القسم</th><th>الوصف</th>
        <th>المقاول</th><th>الحالة</th><th>الإنشاء</th><th>التسليم</th><th>الإغلاق</th><th></th>
      </tr></thead>
      <tbody>${rows.map((r) => `<tr class="clickable" data-order="${r.id}">
        <td class="mono cell-main">#${esc(r.wo_number)}</td>
        <td class="cell-nowrap">${esc(siteShort(r.site_id))}</td>
        <td class="cell-nowrap">${esc((deptLabel(r.department) || dataText(r.department, r.department_en) || '—'))}</td>
        <td><div class="cell-desc">${esc(dataText(r.description, r.description_en))}</div></td>
        <td class="cell-nowrap">${esc(r.contractor_name || '—')}</td>
        <td>${statusBadge(r.status)}</td>
        <td class="cell-nowrap fs-11">${r.created_at ? esc(fmtDate(r.created_at)) : '—'}</td>
        <td class="cell-nowrap fs-11">${r.delivered_at ? esc(fmtDate(r.delivered_at)) : '—'}</td>
        <td class="cell-nowrap fs-11">${r.closed_at ? esc(fmtDate(r.closed_at)) : '—'}</td>
        <td class="cell-actions"><span class="row-icon-btn">${icon('chevron-left')}</span></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function paintDaily() {
    if (!dailyData) return;
    const s = dailyData.summary;
    el.innerHTML = `
      ${viewHeader({
        title: 'التقرير اليومي',
        sub: 'حركة أوامر العمل خلال اليوم المحدد',
        actions: `
          <button type="button" class="btn" id="rp-print">${icon('printer')} طباعة</button>
          ${state.perms.canExport ? `<button type="button" class="btn" id="rp-csv">${icon('download')} تصدير CSV</button>` : ''}`,
      })}
      ${modeSwitchHtml()}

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
          ${DAILY_TABS.map((t) => `<button type="button" class="tab ${tab === t.key ? 'active' : ''}" data-tab="${t.key}">${icon(t.icon)} ${esc(t.label)} <span class="n">${fmtNum((dailyData[t.key] || []).length)}</span></button>`).join('')}
        </div>
        <div id="rp-table">${dailyTableHtml(dailyData[tab] || [])}</div>
      </section>

      <div class="fs-11 text-muted mt-3">تم التوليد: ${esc(fmtDate(dailyData.generatedAt))} · التاريخ: ${esc(dailyData.date)}${dailyData.site ? ' · ' + esc(siteShort(dailyData.site)) : ''}</div>`;

    bindModeSwitch();
    el.querySelectorAll('.tabs:not(.mr-mode-tabs) .tab').forEach((t) => t.addEventListener('click', () => {
      tab = t.dataset.tab;
      el.querySelectorAll('.tabs:not(.mr-mode-tabs) .tab').forEach((x) => x.classList.toggle('active', x === t));
      el.querySelector('#rp-table').innerHTML = dailyTableHtml(dailyData[tab] || []);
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
    el.querySelector('#rp-print').addEventListener('click', printDailyReport);
    const csvBtn = el.querySelector('#rp-csv');
    if (csvBtn) csvBtn.addEventListener('click', () => download(`/api/reports/daily.csv${qstring({ date, site })}`));
  }

  function groupOrdersByDepartment(orders) {
    const map = new Map();
    for (const o of orders) {
      const dept = o.department || 'غير محدد';
      if (!map.has(dept)) map.set(dept, []);
      map.get(dept).push(o);
    }
    return Array.from(map.entries()).map(([dept, items]) => ({ department: dept, orders: items }));
  }

  function paintMonthly() {
    if (!monthlyData) return;
    const s = monthlyData.summary;
    const groups = groupOrdersByDepartment(monthlyData.orders || []);
    const attById = new Map();
    for (const o of monthlyData.orders || []) {
      for (const slot of MONTHLY_SLOTS) {
        const f = o.files && o.files[slot.key];
        if (f) attById.set(String(f.id), f);
      }
    }

    el.innerHTML = `
      ${viewHeader({
        title: 'التقرير الشهري لجميع الأقسام',
        sub: 'كل أمر عمل مع ملفاته الثلاثة: ورقة أمر العمل موقعة، قبل، بعد',
        actions: `
          ${canWordReports ? `<button type="button" class="btn btn-primary" id="mr-docx">${icon('download')} تحميل Word (.docx)</button>` : ''}
          <button type="button" class="btn" id="mr-print">${icon('printer')} طباعة التقرير الشهري</button>
          ${state.perms.canExport ? `<button type="button" class="btn" id="mr-csv">${icon('download')} تصدير CSV</button>` : ''}`,
      })}
      ${modeSwitchHtml()}

      <div class="toolbar">
        <div class="flex-center gap-2" style="flex-wrap:wrap">
          <label class="fs-12 text-muted">الشهر</label>
          <input type="month" class="input" id="mr-month" value="${esc(month)}" style="max-width:170px">
          <label class="fs-12 text-muted">الموقع</label>
          <select class="input" id="mr-site" style="max-width:200px">
            <option value="">كل المواقع</option>
            ${allowedSites.map((x) => `<option value="${x.id}" ${site === x.id ? 'selected' : ''}>${esc(x.nameAr)}</option>`).join('')}
          </select>
          <label class="fs-12 text-muted">القسم</label>
          <select class="input" id="mr-dept" style="max-width:220px">
            <option value="">كل الأقسام</option>
            ${(monthlyData.availableDepartments || []).map((d) => `<option value="${esc(d)}" ${department === d ? 'selected' : ''}>${esc(deptLabel(d) || d)}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-sm" id="mr-refresh">${icon('refresh')} تحديث</button>
        </div>
      </div>

      <div class="kpi-grid" style="margin-top:16px">
        <div class="kpi tone-sky"><div class="kpi-top"><div><div class="kpi-label">إجمالي أوامر الشهر</div><div class="kpi-value">${fmtNum(s.total)}</div></div><div class="kpi-icon">${icon('orders')}</div></div></div>
        <div class="kpi tone-teal"><div class="kpi-top"><div><div class="kpi-label">أوامر مغلقة</div><div class="kpi-value">${fmtNum(s.closed)}</div></div><div class="kpi-icon">${icon('check-circle')}</div></div></div>
        <div class="kpi tone-emerald"><div class="kpi-top"><div><div class="kpi-label">مكتملة المرفقات (3/3)</div><div class="kpi-value">${fmtNum(s.complete)}</div></div><div class="kpi-icon">${icon('paperclip')}</div></div></div>
        <div class="kpi tone-amber"><div class="kpi-top"><div><div class="kpi-label">ناقصة المرفقات</div><div class="kpi-value">${fmtNum(s.incomplete)}</div></div><div class="kpi-icon">${icon('alert')}</div></div></div>
      </div>

      ${monthlyData.departments && monthlyData.departments.length ? `
        <section class="panel" style="margin-top:16px;padding:14px">
          <div style="font-weight:700;font-size:13.5px;margin-bottom:10px">${icon('building')} ملخص الأقسام (${fmtNum(s.departmentsCount)})</div>
          <div class="table-wrap"><table class="data">
            <thead><tr>
              <th>القسم</th><th>إجمالي الأوامر</th><th>مغلقة</th><th>مفتوحة</th><th>مكتملة (3/3)</th><th>ناقصة</th>
            </tr></thead>
            <tbody>${monthlyData.departments.map((d) => `<tr>
              <td class="cell-main">${esc(deptLabel(d.department) || d.department)}</td>
              <td>${fmtNum(d.total)}</td>
              <td>${fmtNum(d.closed)}</td>
              <td>${fmtNum(d.open)}</td>
              <td><span class="badge badge-emerald">${fmtNum(d.complete)}</span></td>
              <td>${d.incomplete > 0 ? `<span class="badge badge-amber">${fmtNum(d.incomplete)}</span>` : '<span class="fs-11 text-muted">0</span>'}</td>
            </tr>`).join('')}</tbody>
          </table></div>
        </section>` : ''}

      <div style="margin-top:16px;display:flex;flex-direction:column;gap:16px">
        ${groups.length ? groups.map((g) => `
          <section class="panel mr-dept-section" style="padding:14px">
            <div class="flex-center" style="justify-content:space-between;gap:10px;border-bottom:1px solid var(--border, #e2e8f0);padding-bottom:10px;margin-bottom:12px">
              <div style="font-weight:700;font-size:15px">${esc(deptLabel(g.department) || g.department)}</div>
              <span class="badge badge-slate">${fmtNum(g.orders.length)} أمر عمل</span>
            </div>
            <div class="mr-orders-list">
              ${g.orders.map((o) => `
                <article class="mr-order-card">
                  <div class="mr-order-head">
                    <div class="flex-center" style="gap:8px;flex-wrap:wrap">
                      <a href="#/work-orders/${o.id}" class="mono" style="font-weight:700;font-size:13.5px">#${esc(o.wo_number)}</a>
                      ${statusBadge(o.status)}
                      <span class="badge ${o.isComplete ? 'badge-emerald' : 'badge-amber'}">${o.slotsCount}/3 ملفات</span>
                      <span class="fs-11 text-muted">${esc(o.site_name || siteShort(o.site_id))} · ${esc(fmtDate(o.created_at))}</span>
                    </div>
                    <div class="fs-12 text-muted">${esc(dataText(o.location, o.location_en) || '')}${o.contractor_name ? ` · ${esc(o.contractor_name)}` : ''}</div>
                  </div>
                  ${o.description || o.description_en ? `<div class="fs-12" style="margin:6px 0 10px;color:var(--text, #1e293b)">${esc(dataText(o.description, o.description_en))}</div>` : ''}
                  <div class="mr-files-grid">
                    ${MONTHLY_SLOTS.map((slot) => {
                      const f = o.files && o.files[slot.key];
                      const isImg = f && (f.mime || '').startsWith('image/');
                      return `<div class="mr-file-box ${f ? 'has-file' : 'is-missing'}">
                        <div class="mr-file-label">${esc(slot.label)}</div>
                        ${f ? (isImg
                          ? `<img class="mr-file-img" src="/api/attachments/${f.id}?inline=1" alt="${esc(slot.label)}" loading="lazy" data-mr-img="${f.id}">`
                          : `<a class="mr-file-doc" href="/api/attachments/${f.id}?inline=1" target="_blank" rel="noopener">${icon('file')}<span>${esc(f.original_name)}</span></a>`)
                          : `<div class="mr-file-empty">غير مرفق</div>`}
                      </div>`;
                    }).join('')}
                  </div>
                </article>
              `).join('')}
            </div>
          </section>
        `).join('') : emptyState({ iconName: 'reports', title: 'لا توجد أوامر عمل في هذا الشهر' })}
      </div>

      <div class="fs-11 text-muted mt-3">تم التوليد: ${esc(fmtDateTime(monthlyData.generatedAt))} · الشهر: ${esc(monthlyData.month)}${monthlyData.site ? ' · ' + esc(siteShort(monthlyData.site)) : ''}</div>`;

    bindModeSwitch();
    el.querySelectorAll('[data-mr-img]').forEach((img) => {
      img.addEventListener('click', () => {
        const att = attById.get(img.dataset.mrImg);
        if (att) openImageViewer(att);
      });
    });

    el.querySelector('#mr-month').addEventListener('change', (e) => {
      month = e.target.value || todayKey().slice(0, 7);
      refreshUrl();
      load();
    });
    el.querySelector('#mr-site').addEventListener('change', (e) => {
      site = e.target.value;
      refreshUrl();
      load();
    });
    el.querySelector('#mr-dept').addEventListener('change', (e) => {
      department = e.target.value;
      refreshUrl();
      load();
    });
    el.querySelector('#mr-refresh').addEventListener('click', () => {
      el.querySelector('#mr-refresh').classList.add('loading');
      load(true);
    });
    const docxBtn = el.querySelector('#mr-docx');
    if (docxBtn) docxBtn.addEventListener('click', () => {
      toast('جاري تجهيز ملف Word مع صور قبل وبعد...', 'info');
      download(`/api/reports/monthly.docx${qstring({ month, site, department })}`);
    });
    el.querySelector('#mr-print').addEventListener('click', printMonthlyReport);
    const csvBtn = el.querySelector('#mr-csv');
    if (csvBtn) csvBtn.addEventListener('click', () => download(`/api/reports/monthly.csv${qstring({ month, site, department })}`));
  }

  function paintArchive() {
    if (!generatedData) return;
    const savedItems = (generatedData && generatedData.items) || [];
    const driveConfigured = !generatedData || generatedData.driveConfigured !== false;
    const deptOptions = REPORT_DEPARTMENTS;
    const selectedDept = canonicalDepartment(genDept) || genDept;

    // فهرس منظم: المنشأة <- السنة <- الشهر <- القسم <- الملفات
    const savedTree = new Map();
    for (const r of savedItems) {
      const sKey = r.site_name || 'جميع المنشآت';
      const yKey = Number(r.year || (r.month ? String(r.month).slice(0, 4) : 0));
      const mKey = getReportMonthFolder(r);
      const dKey = r.department ? (deptLabel(r.department) || r.department) : 'جميع الأقسام';
      if (!savedTree.has(sKey)) savedTree.set(sKey, new Map());
      const yMap = savedTree.get(sKey);
      if (!yMap.has(yKey)) yMap.set(yKey, new Map());
      const mMap = yMap.get(yKey);
      if (!mMap.has(mKey)) mMap.set(mKey, new Map());
      const dMap = mMap.get(mKey);
      if (!dMap.has(dKey)) dMap.set(dKey, []);
      dMap.get(dKey).push(r);
    }

    // التحقق من صلاحية المسار الحالي بعد الحذف أو التحديث
    if (idxSite && !savedTree.has(idxSite)) { idxSite = ''; idxYear = null; idxMonth = ''; idxDept = ''; }
    if (idxSite && idxYear !== null && !savedTree.get(idxSite).has(idxYear)) { idxYear = null; idxMonth = ''; idxDept = ''; }
    if (idxSite && idxYear !== null && idxMonth && !savedTree.get(idxSite).get(idxYear).has(idxMonth)) { idxMonth = ''; idxDept = ''; }
    if (idxSite && idxYear !== null && idxMonth && idxDept && !savedTree.get(idxSite).get(idxYear).get(idxMonth).has(idxDept)) { idxDept = ''; }

    const countSiteFiles = (yMap) => {
      let total = 0;
      for (const mMap of yMap.values()) for (const dMap of mMap.values()) for (const arr of dMap.values()) total += arr.length;
      return total;
    };
    const countYearFiles = (mMap) => {
      let total = 0;
      for (const dMap of mMap.values()) for (const arr of dMap.values()) total += arr.length;
      return total;
    };
    const countMonthFiles = (dMap) => {
      let total = 0;
      for (const arr of dMap.values()) total += arr.length;
      return total;
    };

    const folderCard = (attrs, iconName, title, count, subText = '') => `
      <button type="button" ${attrs} style="display:flex;align-items:center;gap:12px;text-align:right;padding:14px 16px;border:1px solid var(--border, #e2e8f0);border-radius:12px;background:var(--surface, #fff);cursor:pointer;width:100%;transition:border-color .15s,box-shadow .15s">
        <span style="display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:10px;background:var(--surface-2, #f1f5f9);color:var(--primary, #0284c7);flex-shrink:0">${icon(iconName)}</span>
        <span style="min-width:0;flex:1">
          <span style="display:block;font-weight:700;font-size:14px;color:var(--text, #0f172a)">${esc(title)}</span>
          ${subText ? `<span style="display:block;font-size:11.5px;color:var(--muted, #64748b);margin-top:2px">${esc(subText)}</span>` : ''}
        </span>
        <span class="badge badge-sky">${fmtNum(count)} ملف</span>
      </button>`;

    const breadcrumbParts = [
      `<button type="button" class="btn btn-sm" data-idx-crumb="root" style="padding:4px 10px">${icon('folder')} التقارير المحفوظة</button>`,
    ];
    if (idxSite) {
      breadcrumbParts.push(`<span class="text-muted">‹</span><button type="button" class="btn btn-sm" data-idx-crumb="site" style="padding:4px 10px">${icon('building')} ${esc(idxSite)}</button>`);
    }
    if (idxSite && idxYear !== null) {
      breadcrumbParts.push(`<span class="text-muted">‹</span><button type="button" class="btn btn-sm" data-idx-crumb="year" style="padding:4px 10px">${icon('calendar')} سنة ${esc(String(idxYear))}</button>`);
    }
    if (idxSite && idxYear !== null && idxMonth) {
      breadcrumbParts.push(`<span class="text-muted">‹</span><button type="button" class="btn btn-sm" data-idx-crumb="month" style="padding:4px 10px">${icon('folder')} ${esc(idxMonth)}</button>`);
    }
    if (idxSite && idxYear !== null && idxMonth && idxDept) {
      breadcrumbParts.push(`<span class="text-muted">‹</span><span class="badge badge-slate" style="padding:5px 10px;font-size:12px">${esc(idxDept)}</span>`);
    }

    let indexBodyHtml = '';
    if (!savedItems.length) {
      indexBodyHtml = emptyState({ iconName: 'folder', title: 'لا توجد تقارير محفوظة بعد', sub: 'استخدم النموذج بالأعلى لإنشاء أول تقرير وحفظه تلقائياً.' });
    } else if (!idxSite) {
      const siteEntries = Array.from(savedTree.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar'));
      indexBodyHtml = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px">
        ${siteEntries.map(([sName, yMap]) => folderCard(`data-idx-site="${esc(sName)}"`, 'building', sName, countSiteFiles(yMap), `${fmtNum(yMap.size)} سنة`)).join('')}
      </div>`;
    } else if (idxYear === null) {
      const yearEntries = Array.from(savedTree.get(idxSite).entries()).sort((a, b) => b[0] - a[0]);
      indexBodyHtml = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px">
        ${yearEntries.map(([yr, mMap]) => folderCard(`data-idx-year="${yr}"`, 'calendar', `سنة ${yr}`, countYearFiles(mMap), `${fmtNum(mMap.size)} شهر`)).join('')}
      </div>`;
    } else if (!idxMonth) {
      const monthEntries = Array.from(savedTree.get(idxSite).get(idxYear).entries()).sort((a, b) => monthSortIndex(b[0]) - monthSortIndex(a[0]));
      indexBodyHtml = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px">
        ${monthEntries.map(([mName, dMap]) => folderCard(`data-idx-month="${esc(mName)}"`, 'calendar', mName, countMonthFiles(dMap), `${fmtNum(dMap.size)} قسم`)).join('')}
      </div>`;
    } else if (!idxDept) {
      const deptEntries = Array.from(savedTree.get(idxSite).get(idxYear).get(idxMonth).entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar'));
      indexBodyHtml = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px">
        ${deptEntries.map(([dName, rows]) => folderCard(`data-idx-dept="${esc(dName)}"`, 'folder', dName, rows.length, `${idxMonth} ${idxYear}`)).join('')}
      </div>`;
    } else {
      const rows = savedTree.get(idxSite).get(idxYear).get(idxMonth).get(idxDept) || [];
      indexBodyHtml = `<div class="table-wrap"><table class="data">
        <thead><tr>
          <th>التقرير</th><th>الفترة</th><th>الأوامر / الصور</th><th>الحجم</th><th>المنشئ والتاريخ</th><th>الإجراءات</th>
        </tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td class="cell-main" style="min-width:210px">${esc(r.title)}</td>
          <td class="cell-nowrap fs-11">${esc(r.month)} (${esc(String(r.day_start || 1))}–${esc(String(r.day_end || 31))})</td>
          <td class="cell-nowrap fs-11">${fmtNum(r.orders_count)} أمر · ${fmtNum(r.images_count)} صورة</td>
          <td class="cell-nowrap fs-11">${esc(formatBytes(r.file_size))}</td>
          <td class="cell-nowrap fs-11">${esc(r.created_by || '—')} · ${esc(fmtDateTime(r.created_at))}</td>
          <td class="cell-nowrap">
            <div class="flex-center" style="gap:6px">
              <button type="button" class="btn btn-sm btn-primary" data-gen-dl="${r.id}">${icon('download')} تحميل</button>
              <button type="button" class="btn btn-sm" data-gen-del="${r.id}" data-gen-title="${esc(r.title)}" title="حذف">${icon('trash')}</button>
            </div>
          </td>
        </tr>`).join('')}</tbody>
      </table></div>`;
    }

    const generatorPanelHtml = `
      <section class="panel" style="padding:18px;margin-bottom:16px;border:1px solid var(--border, #cbd5e1)">
        <div class="flex-center" style="justify-content:space-between;gap:10px;margin-bottom:14px;flex-wrap:wrap">
          <div>
            <div style="font-weight:700;font-size:15.5px">${icon('plus')} إنشاء تقرير جديد</div>
            <div class="fs-12 text-muted" style="margin-top:2px">اختر المنشأة والقسم والفترة (من تاريخ إلى تاريخ) لإنشاء ملف Word بصور قبل/بعد وحفظه تلقائياً هنا.</div>
          </div>
          ${driveConfigured
            ? `<span class="badge badge-emerald">${icon('check-circle')} الحفظ التلقائي متصل</span>`
            : `<span class="badge badge-amber">${icon('alert')} الحفظ التلقائي غير مفعّل</span>`}
        </div>
        ${!driveConfigured ? `<div class="fs-12" style="padding:8px 12px;border-radius:8px;background:#fef3c7;color:#92400e;margin-bottom:12px">الحفظ التلقائي غير مفعّل حالياً على الخادم.</div>` : ''}
        <form id="ar-gen-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:12px;align-items:end">
          <div style="display:flex;flex-direction:column;gap:4px">
            <label class="fs-12 text-muted" style="font-weight:600">المنشأة</label>
            <select class="input" id="ar-gen-site">
              <option value="">جميع المنشآت</option>
              ${allowedSites.map((x) => `<option value="${esc(x.id)}" ${genSite === x.id ? 'selected' : ''}>${esc(x.nameAr)}</option>`).join('')}
            </select>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px">
            <label class="fs-12 text-muted" style="font-weight:600">القسم</label>
            <select class="input" id="ar-gen-dept">
              <option value="">كل الأقسام</option>
              ${deptOptions.map((d) => `<option value="${esc(d)}" ${selectedDept === d ? 'selected' : ''}>${esc(deptLabel(d) || d)}</option>`).join('')}
            </select>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px">
            <label class="fs-12 text-muted" style="font-weight:600">من تاريخ</label>
            <input type="date" class="input" id="ar-gen-from" value="${esc(genDateFrom)}" required>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px">
            <label class="fs-12 text-muted" style="font-weight:600">إلى تاريخ</label>
            <input type="date" class="input" id="ar-gen-to" value="${esc(genDateTo)}" required>
          </div>
          <button type="submit" class="btn btn-primary ${genBusy ? 'loading' : ''}" id="ar-gen-btn" style="height:38px;justify-content:center" ${genBusy || !driveConfigured ? 'disabled' : ''}>
            ${icon('plus')} ${genBusy ? 'جاري الإنشاء...' : 'إنشاء وحفظ التقرير'}
          </button>
        </form>
      </section>`;

    const savedReportsHtml = `
      <section class="panel" style="padding:16px;margin-bottom:18px">
        <div class="flex-center" style="justify-content:space-between;gap:10px;border-bottom:1px solid var(--border, #e2e8f0);padding-bottom:10px;margin-bottom:14px;flex-wrap:wrap">
          <div class="flex-center" style="gap:6px;flex-wrap:wrap">
            ${breadcrumbParts.join(' ')}
            <span class="badge badge-sky" style="margin-right:4px">${fmtNum(savedItems.length)}</span>
          </div>
          ${idxSite ? `<button type="button" class="btn btn-sm" id="ar-idx-back">${icon('chevron-right')} رجوع</button>` : ''}
        </div>
        ${indexBodyHtml}
      </section>`;

    el.innerHTML = `
      ${viewHeader({
        title: standaloneArchive ? 'التقارير' : 'التقارير المحفوظة',
        sub: 'إنشاء تقارير Word من صور قبل/بعد لأي فترة وحفظها تلقائياً',
        actions: `<button type="button" class="btn btn-sm" id="ar-refresh">${icon('refresh')} تحديث</button>`,
      })}
      ${modeSwitchHtml()}

      ${generatorPanelHtml}
      ${savedReportsHtml}
      <div class="fs-11 text-muted mt-3">تم التحديث: ${esc(fmtDateTime(generatedData.generatedAt || Date.now()))}</div>`;

    bindModeSwitch();

    const genFromEl = el.querySelector('#ar-gen-from');
    const genToEl = el.querySelector('#ar-gen-to');
    const genSiteEl = el.querySelector('#ar-gen-site');
    const genDeptEl = el.querySelector('#ar-gen-dept');
    const openDatePicker = (inp) => {
      if (!inp) return;
      inp.style.cursor = 'pointer';
      inp.addEventListener('click', () => {
        try { if (typeof inp.showPicker === 'function') inp.showPicker(); } catch (_) {}
      });
    };
    openDatePicker(genFromEl);
    openDatePicker(genToEl);
    if (genFromEl) genFromEl.addEventListener('change', (e) => { genDateFrom = e.target.value || `${todayKey().slice(0, 7)}-01`; });
    if (genToEl) genToEl.addEventListener('change', (e) => { genDateTo = e.target.value || todayKey(); });
    if (genSiteEl) genSiteEl.addEventListener('change', (e) => {
      genSite = e.target.value;
    });
    if (genDeptEl) genDeptEl.addEventListener('change', (e) => { genDept = e.target.value; });

    const genForm = el.querySelector('#ar-gen-form');
    if (genForm) {
      genForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (genBusy) return;
        genDateFrom = (genFromEl && genFromEl.value) || `${todayKey().slice(0, 7)}-01`;
        genDateTo = (genToEl && genToEl.value) || todayKey();
        if (genDateFrom > genDateTo) {
          const tmp = genDateFrom;
          genDateFrom = genDateTo;
          genDateTo = tmp;
        }
        genSite = (genSiteEl && genSiteEl.value) || '';
        genDept = (genDeptEl && genDeptEl.value) || '';
        genBusy = true;
        paintArchive();
        try {
          const res = await api.post('/api/reports/generated', {
            dateFrom: genDateFrom,
            dateTo: genDateTo,
            site: genSite,
            department: genDept,
          });
          toast((res && res.message) || 'تم إنشاء التقرير وحفظه تلقائياً.', 'success');
          if (res && res.report) {
            idxSite = res.report.site_name || 'جميع المنشآت';
            idxYear = Number(res.report.year || (res.report.month ? String(res.report.month).slice(0, 4) : 0));
            idxMonth = getReportMonthFolder(res.report);
            idxDept = res.report.department ? (deptLabel(res.report.department) || res.report.department) : 'جميع الأقسام';
          }
          genBusy = false;
          await load();
        } catch (err) {
          genBusy = false;
          errorToast(err);
          paintArchive();
        }
      });
    }

    el.querySelectorAll('[data-gen-dl]').forEach((b) => {
      b.addEventListener('click', () => {
        toast('جاري تحميل التقرير...', 'info');
        download(`/api/reports/generated/${b.dataset.genDl}/download`);
      });
    });

    el.querySelectorAll('[data-gen-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        const title = b.dataset.genTitle || 'هذا التقرير';
        const ok = await confirmDialog({
          title: 'حذف التقرير المحفوظ',
          message: `هل تريد حذف «${title}» من قائمة التقارير؟`,
          confirmText: 'حذف',
          danger: true,
        });
        if (!ok) return;
        try {
          await api.del(`/api/reports/generated/${b.dataset.genDel}`);
          toast('تم حذف التقرير.', 'success');
          await load();
        } catch (err) {
          errorToast(err);
        }
      });
    });

    el.querySelectorAll('[data-idx-site]').forEach((b) => {
      b.addEventListener('click', () => {
        idxSite = b.dataset.idxSite || '';
        idxYear = null;
        idxMonth = '';
        idxDept = '';
        paintArchive();
      });
    });
    el.querySelectorAll('[data-idx-year]').forEach((b) => {
      b.addEventListener('click', () => {
        idxYear = Number(b.dataset.idxYear);
        idxMonth = '';
        idxDept = '';
        paintArchive();
      });
    });
    el.querySelectorAll('[data-idx-month]').forEach((b) => {
      b.addEventListener('click', () => {
        idxMonth = b.dataset.idxMonth || '';
        idxDept = '';
        paintArchive();
      });
    });
    el.querySelectorAll('[data-idx-dept]').forEach((b) => {
      b.addEventListener('click', () => {
        idxDept = b.dataset.idxDept || '';
        paintArchive();
      });
    });
    el.querySelectorAll('[data-idx-crumb]').forEach((b) => {
      b.addEventListener('click', () => {
        const level = b.dataset.idxCrumb;
        if (level === 'root') { idxSite = ''; idxYear = null; idxMonth = ''; idxDept = ''; }
        else if (level === 'site') { idxYear = null; idxMonth = ''; idxDept = ''; }
        else if (level === 'year') { idxMonth = ''; idxDept = ''; }
        else if (level === 'month') { idxDept = ''; }
        paintArchive();
      });
    });
    const idxBack = el.querySelector('#ar-idx-back');
    if (idxBack) idxBack.addEventListener('click', () => {
      if (idxDept) idxDept = '';
      else if (idxMonth) idxMonth = '';
      else if (idxYear !== null) idxYear = null;
      else if (idxSite) idxSite = '';
      paintArchive();
    });

    el.querySelector('#ar-refresh').addEventListener('click', () => {
      el.querySelector('#ar-refresh').classList.add('loading');
      load(true);
    });
  }

  function bindModeSwitch() {
    el.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (mode === btn.dataset.mode) return;
        mode = btn.dataset.mode;
        refreshUrl();
        load();
      });
    });
  }

  function bindRows() {
    el.querySelectorAll('[data-order]').forEach((tr) => tr.addEventListener('click', () => {
      location.hash = `#/work-orders/${tr.dataset.order}`;
    }));
  }

  function printDailyReport() {
    const s = dailyData.summary;
    const table = (title, rows) => `
      <h3 style="margin:18px 0 8px">${esc(title)} (${fmtNum(rows.length)})</h3>
      ${rows.length ? `<table class="print-table" style="width:100%;border-collapse:collapse;font-size:10.5px">
        <thead><tr>
          ${['رقم الأمر', 'الموقع', 'القسم', 'الوصف', 'المقاول', 'الحالة', 'الإنشاء', 'التسليم', 'الإغلاق'].map((h) => `<th style="border:1px solid #cbd5e1;padding:5px;background:#f1f5f9;text-align:right">${h}</th>`).join('')}
        </tr></thead>
        <tbody>${rows.map((r) => `<tr>
          ${[
            `#${esc(r.wo_number)}`, esc(r.site_name || siteShort(r.site_id)), esc((deptLabel(r.department) || dataText(r.department, r.department_en) || '—')),
            esc(dataText(r.description, r.description_en)), esc(r.contractor_name || '—'),
            esc(statusLabelAr(r.status)),
            r.created_at ? esc(fmtDate(r.created_at)) : '—',
            r.delivered_at ? esc(fmtDate(r.delivered_at)) : '—',
            r.closed_at ? esc(fmtDate(r.closed_at)) : '—',
          ].map((c) => `<td style="border:1px solid #cbd5e1;padding:5px;vertical-align:top">${c}</td>`).join('')}
        </tr>`).join('')}</tbody></table>` : '<p style="color:#64748b">لا توجد بيانات.</p>'}`;

    const html = `<div class="print-doc" style="color:#0f172a;font-family:inherit;padding:10px">
      <div style="text-align:center;border-bottom:2px solid #0f172a;padding-bottom:10px">
        <div style="font-size:19px;font-weight:700">نظام إدارة الصيانة — التقرير اليومي</div>
        <div style="font-size:12px;color:#475569;margin-top:4px">التاريخ: ${esc(dailyData.date)}${dailyData.site ? ' · الموقع: ' + esc((state.meta.sites.find((x) => x.id === dailyData.site) || {}).nameAr || dailyData.site) : ''}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:14px">
        ${[
          ['منشأة', s.created], ['مسلَّمة', s.delivered], ['مغلقة', s.closed], ['متوسط الإغلاق (ساعة)', s.avgCloseHours == null ? '—' : fmtNum(s.avgCloseHours)],
        ].map(([k, v]) => `<div style="border:1px solid #cbd5e1;border-radius:8px;padding:8px;text-align:center">
          <div style="font-size:10px;color:#64748b">${k}</div><div style="font-size:17px;font-weight:700">${v}</div></div>`).join('')}
      </div>
      ${table('أوامر منشأة', dailyData.created)}
      ${table('أوامر مسلَّمة', dailyData.delivered)}
      ${table('أوامر مغلقة', dailyData.closed)}
      ${table('سابقة لم تُغلق', dailyData.previousOpen)}
      <div style="margin-top:26px;display:flex;justify-content:space-between;font-size:11px;color:#475569">
        <div>تم التوليد: ${esc(fmtDate(dailyData.generatedAt))}</div>
        <div>توقيع المشرف: ____________________</div>
      </div>
    </div>`;
    printHtml(html);
  }

  function printMonthlyReport() {
    if (!monthlyData) return;
    const s = monthlyData.summary;
    const groups = groupOrdersByDepartment(monthlyData.orders || []);
    const siteNameText = monthlyData.site
      ? ((state.meta.sites.find((x) => x.id === monthlyData.site) || {}).nameAr || monthlyData.site)
      : 'كل المواقع';
    const deptText = monthlyData.department ? (deptLabel(monthlyData.department) || monthlyData.department) : 'كل الأقسام';

    const sectionsHtml = groups.map((g) => `
      <div style="page-break-inside:auto;margin-top:18px">
        <div style="background:#0f172a;color:#fff;padding:7px 12px;border-radius:6px;display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:10px">
          <span>القسم: ${esc(deptLabel(g.department) || g.department)}</span>
          <span>${fmtNum(g.orders.length)} أمر عمل</span>
        </div>
        ${g.orders.map((o) => `
          <div style="border:1px solid #cbd5e1;border-radius:8px;padding:10px;margin-bottom:10px;page-break-inside:avoid">
            <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding-bottom:6px;margin-bottom:6px;font-size:11.5px">
              <div><strong>أمر عمل #${esc(o.wo_number)}</strong> · ${esc(statusLabelAr(o.status))} · ${esc(o.site_name || siteShort(o.site_id))}</div>
              <div>${esc(fmtDate(o.created_at))} · اكتمال الملفات: <strong>${o.slotsCount}/3</strong></div>
            </div>
            ${o.description || o.description_en ? `<div style="font-size:11px;margin-bottom:8px;color:#334155">${esc(dataText(o.description, o.description_en))}</div>` : ''}
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
              ${MONTHLY_SLOTS.map((slot) => {
                const f = o.files && o.files[slot.key];
                const isImg = f && (f.mime || '').startsWith('image/');
                return `<div style="border:1px solid #e2e8f0;border-radius:6px;padding:6px;text-align:center">
                  <div style="font-size:10px;font-weight:700;color:#475569;margin-bottom:4px">${esc(slot.label)}</div>
                  ${f ? (isImg
                    ? `<img src="/api/attachments/${f.id}?inline=1" alt="${esc(slot.label)}" style="width:100%;height:150px;object-fit:contain;background:#f8fafc;border-radius:4px">`
                    : `<div style="height:150px;display:flex;align-items:center;justify-content:center;font-size:10px;color:#0f172a;background:#f8fafc;border-radius:4px">${esc(f.original_name)}</div>`)
                    : `<div style="height:150px;display:flex;align-items:center;justify-content:center;font-size:10px;color:#94a3b8;background:#f8fafc;border-radius:4px">غير مرفق</div>`}
                </div>`;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `).join('');

    const html = `<div class="print-doc" style="color:#0f172a;font-family:inherit;padding:8px">
      <div style="text-align:center;border-bottom:2px solid #0f172a;padding-bottom:10px">
        <div style="font-size:19px;font-weight:700">التقرير الشهري لأوامر العمل — جميع الأقسام</div>
        <div style="font-size:12px;color:#475569;margin-top:4px">الشهر: ${esc(monthlyData.month)} · الموقع: ${esc(siteNameText)} · القسم: ${esc(deptText)}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px">
        ${[
          ['إجمالي الأوامر', s.total],
          ['مغلقة', s.closed],
          ['مكتملة (3/3)', s.complete],
          ['ناقصة المرفقات', s.incomplete],
        ].map(([k, v]) => `<div style="border:1px solid #cbd5e1;border-radius:6px;padding:7px;text-align:center">
          <div style="font-size:10px;color:#64748b">${k}</div><div style="font-size:16px;font-weight:700">${fmtNum(v)}</div></div>`).join('')}
      </div>
      ${sectionsHtml || '<p style="text-align:center;color:#64748b;margin-top:20px">لا توجد أوامر عمل في هذا الشهر.</p>'}
      <div style="margin-top:22px;display:flex;justify-content:space-between;font-size:11px;color:#475569">
        <div>تم التوليد: ${esc(fmtDateTime(monthlyData.generatedAt))}</div>
        <div>اعتماد مدير الصيانة: ____________________</div>
      </div>
    </div>`;
    printHtml(html);
  }

  async function load(refreshBtn) {
    try {
      if (mode === 'monthly') {
        monthlyData = await api.get(`/api/reports/monthly${qstring({ month, site, department })}`);
        paintMonthly();
      } else if (mode === 'archive') {
        generatedData = await api.get(`/api/reports/generated${qstring({ site })}`);
        paintArchive();
      } else {
        dailyData = await api.get(`/api/reports/daily${qstring({ date, site })}`);
        paintDaily();
      }
      if (refreshBtn) toast('تم تحديث التقرير.', 'success');
    } catch (err) {
      errorToast(err);
    }
  }

  el.innerHTML = skeletonPage();
  await load();
}
