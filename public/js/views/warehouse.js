import { api } from '../api.js';
import { state } from '../state.js';
import { esc, icon, fmtNum, fmtDayKey } from '../utils.js';
import {
  viewHeader, modal, confirmDialog, toast, errorToast, setLoading, emptyState, skeletonRows, field, printHtml,
} from '../ui.js';

const TX_TYPES = {
  receipt: { label: 'وارد', badge: 'badge-emerald' },
  issue: { label: 'منصرف', badge: 'badge-rose' },
  return: { label: 'مرتجع', badge: 'badge-sky' },
  adjustment: { label: 'تسوية جرد', badge: 'badge-amber' },
};

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function stockBadge(item) {
  const onh = Number(item.on_hand || 0);
  const min = Number(item.min_stock || 0);
  if (onh <= 0) return '<span class="badge badge-rose">نفدت الكمية (Out of Stock)</span>';
  if ((min > 0 && onh <= min) || (min === 0 && onh <= 3)) return '<span class="badge badge-amber">قليل الباقي (Low)</span>';
  return '<span class="badge badge-emerald">متوفر</span>';
}

export async function render(el) {
  const canManage = !!state.perms.canWarehouseManage;
  const canIssue = !!state.perms.canWarehouseIssue;
  const canExport = !!state.perms.canWarehouseExport;
  const isOwner = !!state.user?.isOwner;

  let activeTab = 'items';
  let activeMonth = '';
  let monthsList = [];
  let q = '';
  let stockFilter = 'all';
  let monthActivity = '';
  let sort = 'sn';
  let page = 1;
  let totalPages = 1;
  let txTypeFilter = '';
  let txSearch = '';

  el.innerHTML = `
    ${viewHeader({
      title: 'المستودع',
      sub: 'ابحث عن المادة، تابع المتبقي، واصرف المواد لأمر العمل بسهولة.',
      actions: `
        ${canIssue ? `<button type="button" class="btn btn-primary" id="wh-quick-issue">${icon('send')} صرف مواد لأمر عمل</button>` : ''}
        <button type="button" class="btn" id="wh-print-top">${icon('printer')} طباعة الجدول</button>
        ${canExport ? `<button type="button" class="btn" id="wh-export">${icon('download')} تصدير Excel</button>` : ''}
        ${canManage ? `<button type="button" class="btn" id="wh-add-item">${icon('plus')} صنف جديد</button>` : ''}
      `,
    })}

    <div id="wh-alert-bar" class="hidden" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 16px;margin-bottom:14px;border-radius:10px;border:1px solid #fecdd3;background:#fff1f2;color:#9f1239"></div>

    <div class="kpi-grid" id="wh-kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px">
      <div class="panel" style="padding:14px 16px">
        <div class="fs-11 text-muted">المتبقي بالمستودع</div>
        <div style="font-size:22px;font-weight:700;margin-top:4px" id="kpi-onhand">—</div>
        <div class="fs-11 text-muted" style="margin-top:2px"><span id="kpi-items">—</span> صنف</div>
      </div>
      <div class="panel" style="padding:14px 16px">
        <div class="fs-11 text-muted" id="kpi-rec-lbl">وارد الشهر</div>
        <div style="font-size:22px;font-weight:700;color:var(--emerald, #059669);margin-top:4px" id="kpi-rec">—</div>
      </div>
      <div class="panel" style="padding:14px 16px">
        <div class="fs-11 text-muted" id="kpi-iss-lbl">منصرف الشهر</div>
        <div style="font-size:22px;font-weight:700;color:var(--rose, #e11d48);margin-top:4px" id="kpi-iss">—</div>
      </div>
      <button type="button" class="panel" id="kpi-low-btn" style="padding:14px 16px;text-align:right;cursor:pointer;border:1px solid #fde68a;background:#fffbeb">
        <div class="fs-11" style="color:#92400e">قليل الباقي (Low)</div>
        <div style="font-size:22px;font-weight:700;color:#b45309;margin-top:4px" id="kpi-low">—</div>
        <div class="fs-11" style="color:#92400e;margin-top:2px">اضغط للعرض</div>
      </button>
      <button type="button" class="panel" id="kpi-out-btn" style="padding:14px 16px;text-align:right;cursor:pointer;border:1px solid #fecdd3;background:#fff1f2">
        <div class="fs-11" style="color:#9f1239">نفدت الكمية (Out of Stock)</div>
        <div style="font-size:22px;font-weight:700;color:#be123c;margin-top:4px" id="kpi-out">—</div>
        <div class="fs-11" style="color:#9f1239;margin-top:2px">تنبيه — اضغط للعرض</div>
      </button>
    </div>

    <section class="panel" style="overflow:hidden">
      <div class="tabs" id="wh-tabs">
        <button type="button" class="tab active" data-tab="items">${icon('warehouse', 'icon-sm')} المخزون والأصناف</button>
        <button type="button" class="tab" data-tab="tx">${icon('activity', 'icon-sm')} سجل الحركات</button>
        <button type="button" class="tab" data-tab="monthly">${icon('calendar', 'icon-sm')} ملخص الأشهر</button>
      </div>

      <div id="wh-panel-items">
        <div class="toolbar" style="padding:12px 16px;border-bottom:1px solid var(--border);flex-wrap:wrap;gap:8px">
          <div class="search-field" style="flex:1;min-width:220px">${icon('search')}
            <input type="search" id="wh-q" placeholder="ابحث باسم المادة أو رقم الصنف أو الرف…" autocomplete="off">
          </div>
          <select class="select" id="wh-month" title="الشهر"></select>
          <select class="select" id="wh-stock">
            <option value="all">كل الحالات</option>
            <option value="in">متوفر</option>
            <option value="low">قليل الباقي (Low)</option>
            <option value="out">نفدت الكمية (Out of Stock)</option>
          </select>
          <select class="select" id="wh-act">
            <option value="">كل الأصناف</option>
            <option value="1">له حركة هذا الشهر</option>
            <option value="receipt">وارد هذا الشهر</option>
            <option value="issue">منصرف هذا الشهر</option>
          </select>
          <select class="select" id="wh-sort">
            <option value="sn">الترتيب الأصلي</option>
            <option value="on_hand_desc">الأكثر كمية</option>
            <option value="on_hand_asc">الأقل كمية</option>
            <option value="code">رقم الصنف</option>
            <option value="desc">الوصف (أ–ي)</option>
            <option value="recent">آخر تحديث</option>
          </select>
          <div class="spacer"></div>
          <span class="fs-12 text-muted" id="wh-count"></span>
        </div>
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>م</th>
                <th>الرف / الموقع</th>
                <th>رقم الصنف</th>
                <th>وصف المادة</th>
                <th>الوحدة</th>
                <th>الافتتاحي</th>
                <th>وارد الشهر</th>
                <th>منصرف الشهر</th>
                <th>المتبقي</th>
                <th>الحالة</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="wh-items-body">${skeletonRows(8, 11)}</tbody>
          </table>
        </div>
        <div class="toolbar" style="padding:10px 16px;border-top:1px solid var(--border);justify-content:space-between">
          <button type="button" class="btn btn-sm" id="wh-prev">السابق</button>
          <span class="fs-12 text-muted" id="wh-page-info">صفحة 1 من 1</span>
          <button type="button" class="btn btn-sm" id="wh-next">التالي</button>
        </div>
      </div>

      <div id="wh-panel-tx" class="hidden">
        <div class="toolbar" style="padding:12px 16px;border-bottom:1px solid var(--border);flex-wrap:wrap;gap:8px">
          <div class="search-field">${icon('search')}
            <input type="search" id="wh-tx-q" placeholder="بحث برقم الصنف أو الوصف أو أمر العمل…" autocomplete="off">
          </div>
          <select class="select" id="wh-tx-month"></select>
          <select class="select" id="wh-tx-type">
            <option value="">كل الحركات</option>
            <option value="receipt">وارد</option>
            <option value="issue">منصرف</option>
            <option value="return">مرتجع</option>
            <option value="adjustment">تسوية جرد</option>
          </select>
          <div class="spacer"></div>
          <span class="fs-12 text-muted" id="wh-tx-count"></span>
        </div>
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>النوع</th>
                <th>رقم الصنف</th>
                <th>المادة</th>
                <th>الكمية</th>
                <th>أمر العمل / المرجع</th>
                <th>ملاحظات</th>
                <th>بواسطة</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="wh-tx-body">${skeletonRows(6, 9)}</tbody>
          </table>
        </div>
      </div>

      <div id="wh-panel-monthly" class="hidden">
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>الشهر</th>
                <th>إجمالي الوارد (وصل)</th>
                <th>إجمالي المنصرف</th>
                <th>إجمالي المرتجع</th>
                <th>عدد الحركات</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="wh-monthly-body">${skeletonRows(4, 6)}</tbody>
          </table>
        </div>
      </div>
    </section>

    <section class="panel mt-4" id="wh-qty-section" style="overflow:hidden">
      <div class="panel-head" style="flex-wrap:wrap;gap:10px">
        <div>
          <h3>${icon('printer', 'icon-sm')} جدول كميات المستودع <span class="mono fs-12 text-muted" id="wh-qty-month-lbl"></span></h3>
          <div class="sub">ملخص الكميات (الافتتاحي، الوارد، المنصرف، والمتبقي) جاهز للعرض والطباعة المباشرة.</div>
        </div>
        <div class="flex-center gap-2" style="flex-wrap:wrap">
          <select class="select" id="wh-qty-scope">
            <option value="month">الأصناف التي عليها حركة هذا الشهر</option>
            <option value="receipt">الوارد هذا الشهر فقط (ما وصل)</option>
            <option value="issue">المنصرف هذا الشهر فقط</option>
            <option value="in">كل الأصناف المتوفرة (&gt; 0)</option>
            <option value="all">جميع الأصناف (الكل)</option>
          </select>
          <button type="button" class="btn btn-primary" id="wh-print-btn">${icon('printer')} طباعة الجدول</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;padding:12px 16px;background:var(--surface-2, #f8fafc);border-bottom:1px solid var(--border)">
        <div><div class="fs-11 text-muted">عدد الأصناف بالجدول</div><div class="mono" style="font-weight:700" id="wh-qt-count">—</div></div>
        <div><div class="fs-11 text-muted">إجمالي الافتتاحي</div><div class="mono" style="font-weight:700" id="wh-qt-open">—</div></div>
        <div><div class="fs-11 text-muted">إجمالي الوارد</div><div class="mono" style="font-weight:700;color:var(--emerald, #059669)" id="wh-qt-rec">—</div></div>
        <div><div class="fs-11 text-muted">إجمالي المنصرف</div><div class="mono" style="font-weight:700;color:var(--rose, #e11d48)" id="wh-qt-iss">—</div></div>
        <div><div class="fs-11 text-muted">إجمالي المتبقي</div><div class="mono" style="font-weight:700" id="wh-qt-onh">—</div></div>
      </div>
      <div class="table-wrap" style="max-height:460px;overflow:auto">
        <table class="data">
          <thead>
            <tr>
              <th>م</th>
              <th>الرف / الموقع</th>
              <th>رقم الصنف</th>
              <th>وصف المادة</th>
              <th>الوحدة</th>
              <th>الافتتاحي</th>
              <th>وارد الشهر</th>
              <th>منصرف الشهر</th>
              <th>المتبقي</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody id="wh-qty-body">${skeletonRows(5, 10)}</tbody>
        </table>
      </div>
    </section>
  `;

  function populateMonthSelects() {
    const opts = monthsList.map((m) => `<option value="${esc(m)}" ${m === activeMonth ? 'selected' : ''}>${esc(m)}</option>`).join('');
    const s1 = el.querySelector('#wh-month');
    const s2 = el.querySelector('#wh-tx-month');
    if (s1) s1.innerHTML = opts;
    if (s2) s2.innerHTML = `<option value="">كل الأشهر</option>${monthsList.map((m) => `<option value="${esc(m)}" ${m === activeMonth ? 'selected' : ''}>${esc(m)}</option>`).join('')}`;
  }

  function applyStockFilter(val) {
    stockFilter = val;
    const sel = el.querySelector('#wh-stock');
    if (sel) sel.value = val;
    page = 1;
    switchTab('items');
    loadItems();
  }

  async function loadSummary() {
    try {
      const qs = activeMonth ? `?month=${encodeURIComponent(activeMonth)}` : '';
      const s = await api.get(`/api/warehouse/summary${qs}`);
      activeMonth = s.month;
      monthsList = s.months || [s.month];
      populateMonthSelects();
      el.querySelector('#kpi-items').textContent = fmtNum(s.totalItems);
      el.querySelector('#kpi-onhand').textContent = fmtNum(s.totalOnHand);
      el.querySelector('#kpi-rec').textContent = fmtNum(s.monthReceived);
      el.querySelector('#kpi-iss').textContent = fmtNum(s.monthIssued);
      el.querySelector('#kpi-out').textContent = fmtNum(s.outOfStock);
      const lowEl = el.querySelector('#kpi-low');
      if (lowEl) lowEl.textContent = fmtNum(s.lowStock || 0);
      el.querySelector('#kpi-rec-lbl').textContent = `وارد (${s.month})`;
      el.querySelector('#kpi-iss-lbl').textContent = `منصرف (${s.month})`;

      const alertBar = el.querySelector('#wh-alert-bar');
      if (alertBar) {
        const outCount = Number(s.outOfStock || 0);
        const lowCount = Number(s.lowStock || 0);
        if (outCount > 0 || lowCount > 0) {
          alertBar.innerHTML = `
            <div style="font-size:13px;font-weight:600">
              ${icon('alertTriangle', 'icon-sm')}
              تنبيه المخزون:
              ${outCount > 0 ? `<span style="margin-inline-start:6px">${fmtNum(outCount)} صنف نفدت كميته (Out of Stock)</span>` : ''}
              ${outCount > 0 && lowCount > 0 ? `<span style="margin-inline:6px">•</span>` : ''}
              ${lowCount > 0 ? `<span style="color:#92400e">${fmtNum(lowCount)} صنف قليل الباقي (Low)</span>` : ''}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${outCount > 0 ? `<button type="button" class="btn btn-sm" id="wh-alert-out" style="border-color:#fda4af;color:#9f1239;background:#fff">عرض نفدت الكمية</button>` : ''}
              ${lowCount > 0 ? `<button type="button" class="btn btn-sm" id="wh-alert-low" style="border-color:#fcd34d;color:#92400e;background:#fff">عرض قليل الباقي (Low)</button>` : ''}
              <button type="button" class="btn btn-sm" id="wh-alert-all">عرض الكل</button>
            </div>`;
          alertBar.classList.remove('hidden');
          alertBar.querySelector('#wh-alert-out')?.addEventListener('click', () => applyStockFilter('out'));
          alertBar.querySelector('#wh-alert-low')?.addEventListener('click', () => applyStockFilter('low'));
          alertBar.querySelector('#wh-alert-all')?.addEventListener('click', () => applyStockFilter('all'));
        } else {
          alertBar.classList.add('hidden');
        }
      }
    } catch (err) { errorToast(err); }
  }

  el.querySelector('#kpi-out-btn')?.addEventListener('click', () => applyStockFilter('out'));
  el.querySelector('#kpi-low-btn')?.addEventListener('click', () => applyStockFilter('low'));

  async function loadItems() {
    const tbody = el.querySelector('#wh-items-body');
    try {
      const params = new URLSearchParams({
        page: String(page),
        size: '50',
        month: activeMonth || '',
        stock: stockFilter,
        sort,
      });
      if (q) params.set('q', q);
      if (monthActivity) params.set('hasMonthActivity', monthActivity);
      const res = await api.get(`/api/warehouse/items?${params.toString()}`);
      totalPages = res.pages || 1;
      el.querySelector('#wh-count').textContent = `${fmtNum(res.total)} صنف`;
      el.querySelector('#wh-page-info').textContent = `صفحة ${res.page} من ${totalPages}`;
      el.querySelector('#wh-prev').disabled = page <= 1;
      el.querySelector('#wh-next').disabled = page >= totalPages;

      if (!res.items.length) {
        tbody.innerHTML = `<tr><td colspan="11">${emptyState({ iconName: 'warehouse', title: 'لا توجد أصناف مطابقة' })}</td></tr>`;
        return;
      }

      tbody.innerHTML = res.items.map((it) => `<tr>
        <td class="mono fs-11 text-muted">${esc(it.sn || '')}</td>
        <td class="mono fs-11">${esc(it.locator || '—')}</td>
        <td class="mono">${esc(it.item_code || '—')}</td>
        <td><div style="font-weight:500">${esc(it.description)}</div>${it.notes ? `<div class="cell-sub">${esc(it.notes)}</div>` : ''}</td>
        <td class="fs-11">${esc(it.unit || 'PC')}</td>
        <td class="mono">${fmtNum(it.open_balance)}</td>
        <td class="mono" style="color:${Number(it.month_receipt) > 0 ? 'var(--emerald, #059669)' : 'inherit'}">${Number(it.month_receipt) > 0 ? '+' + fmtNum(it.month_receipt) : '0'}</td>
        <td class="mono" style="color:${Number(it.month_issue) > 0 ? 'var(--rose, #e11d48)' : 'inherit'}">${Number(it.month_issue) > 0 ? '-' + fmtNum(it.month_issue) : '0'}</td>
        <td class="mono" style="font-weight:700">${fmtNum(it.on_hand)}</td>
        <td>${stockBadge(it)}</td>
        <td class="cell-actions cell-nowrap">
          ${canManage ? `<button type="button" class="row-icon-btn" data-tx-receipt="${it.id}" title="إضافة وارد (+)">${icon('plus')}</button>` : ''}
          ${canIssue && Number(it.on_hand) > 0 ? `<button type="button" class="row-icon-btn" data-tx-issue="${it.id}" title="صرف مادة (-)">${icon('send')}</button>` : ''}
          <button type="button" class="row-icon-btn" data-history="${it.id}" title="سجل الحركات">${icon('activity')}</button>
          ${canManage ? `<button type="button" class="row-icon-btn" data-edit="${it.id}" title="تعديل الصنف">${icon('edit')}</button>` : ''}
        </td>
      </tr>`).join('');

      const itemById = new Map(res.items.map((x) => [x.id, x]));
      tbody.querySelectorAll('[data-tx-receipt]').forEach((b) => b.addEventListener('click', () => openTxModal(itemById.get(Number(b.dataset.txReceipt)), 'receipt')));
      tbody.querySelectorAll('[data-tx-issue]').forEach((b) => b.addEventListener('click', () => openTxModal(itemById.get(Number(b.dataset.txIssue)), 'issue')));
      tbody.querySelectorAll('[data-history]').forEach((b) => b.addEventListener('click', () => openHistoryModal(Number(b.dataset.history))));
      tbody.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openItemModal(itemById.get(Number(b.dataset.edit)))));
    } catch (err) { errorToast(err); }
  }

  async function loadTransactions() {
    const tbody = el.querySelector('#wh-tx-body');
    try {
      const mVal = el.querySelector('#wh-tx-month')?.value ?? activeMonth;
      const params = new URLSearchParams({ limit: '300' });
      if (mVal) params.set('month', mVal);
      if (txTypeFilter) params.set('txType', txTypeFilter);
      if (txSearch) params.set('q', txSearch);
      const res = await api.get(`/api/warehouse/transactions?${params.toString()}`);
      el.querySelector('#wh-tx-count').textContent = `${fmtNum(res.items.length)} حركة`;
      if (!res.items.length) {
        tbody.innerHTML = `<tr><td colspan="9">${emptyState({ iconName: 'activity', title: 'لا توجد حركات مطابقة' })}</td></tr>`;
        return;
      }
      tbody.innerHTML = res.items.map((t) => {
        const meta = TX_TYPES[t.tx_type] || { label: t.tx_type, badge: 'badge-slate' };
        return `<tr>
          <td class="cell-nowrap mono fs-11">${esc(fmtDayKey(t.tx_date))}</td>
          <td><span class="badge ${meta.badge}">${meta.label}</span></td>
          <td class="mono fs-11">${esc(t.item_code || '—')}</td>
          <td>${esc(t.description)}</td>
          <td class="mono" style="font-weight:700">${fmtNum(t.qty)} <span class="fs-11 text-muted">${esc(t.unit || '')}</span></td>
          <td>${t.work_order_id ? `<a class="mono badge badge-soft" href="#/work-orders/${t.work_order_id}">WO #${esc(t.wo_number || t.work_order_id)}</a>` : esc(t.reference || '—')}</td>
          <td class="fs-11">${esc(t.notes || '—')}</td>
          <td class="fs-11">${esc(t.created_by || '—')}</td>
          <td class="cell-actions">${canIssue ? `<button type="button" class="row-icon-btn danger" data-del-tx="${t.id}" title="إلغاء الحركة وعكس الرصيد">${icon('trash')}</button>` : ''}</td>
        </tr>`;
      }).join('');

      tbody.querySelectorAll('[data-del-tx]').forEach((b) => b.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'إلغاء حركة المستودع',
          message: 'سيتم حذف الحركة وإعادة تعديل الرصيد المتاح تلقائياً.',
          confirmText: 'حذف وإرجاع الرصيد',
          danger: true,
        });
        if (!ok) return;
        try {
          await api.del(`/api/warehouse/transactions/${b.dataset.delTx}`);
          toast('تم إلغاء الحركة وتحديث الرصيد.', 'success');
          await reloadAll();
        } catch (err) { errorToast(err); }
      }));
    } catch (err) { errorToast(err); }
  }

  async function loadMonthly() {
    const tbody = el.querySelector('#wh-monthly-body');
    try {
      const res = await api.get('/api/warehouse/monthly');
      if (!res.months.length) {
        tbody.innerHTML = `<tr><td colspan="6">${emptyState({ iconName: 'calendar', title: 'لا توجد بيانات شهرية بعد' })}</td></tr>`;
        return;
      }
      tbody.innerHTML = res.months.map((m) => `<tr>
        <td class="mono" style="font-weight:700">${esc(m.month)}</td>
        <td class="mono" style="color:var(--emerald, #059669)">+${fmtNum(m.received || 0)}</td>
        <td class="mono" style="color:var(--rose, #e11d48)">-${fmtNum(m.issued || 0)}</td>
        <td class="mono">${fmtNum(m.returned || 0)}</td>
        <td class="mono">${fmtNum(m.txCount || 0)}</td>
        <td class="cell-actions cell-nowrap">
          <button type="button" class="btn btn-sm" data-open-month="${esc(m.month)}">عرض الشهر</button>
          ${canExport ? `<a class="btn btn-sm" href="/api/warehouse/export?month=${encodeURIComponent(m.month)}">${icon('download')} Excel</a>` : ''}
        </td>
      </tr>`).join('');
      tbody.querySelectorAll('[data-open-month]').forEach((b) => b.addEventListener('click', () => {
        activeMonth = b.dataset.openMonth;
        page = 1;
        switchTab('items');
        reloadAll();
      }));
    } catch (err) { errorToast(err); }
  }

  function openItemModal(item) {
    const isEdit = !!item;
    const m = modal({
      title: isEdit ? 'تعديل صنف في المستودع' : 'إضافة صنف جديد للمستودع',
      body: `<div id="wh-if-err" class="alert alert-error hidden mb-3"></div>
        <div class="form-grid">
          ${field('رقم الصنف (Item Code)', `<input class="input mono" name="itemCode" value="${esc(item?.item_code || '')}" placeholder="مثال: 40004631">`)}
          ${field('موقع الرف (Locator)', `<input class="input mono" name="locator" value="${esc(item?.locator || '')}" placeholder="مثال: AC.1.001">`)}
          ${field('وصف المادة', `<input class="input" name="description" required value="${esc(item?.description || '')}">`, { required: true, span: true })}
          ${field('الوحدة (Unit)', `<input class="input" name="unit" value="${esc(item?.unit || 'PC')}" placeholder="PC / CTN / BND / UNIT">`)}
          ${isEdit ? '' : field('الرصيد الافتتاحي', `<input class="input mono" name="openBalance" type="number" step="any" min="0" value="0">`)}
          ${field('حد التنبيه (Minimum Stock)', `<input class="input mono" name="minStock" type="number" step="any" min="0" value="${esc(item?.min_stock ?? 0)}">`)}
          ${field('ملاحظات', `<textarea class="input" name="notes" rows="2">${esc(item?.notes || '')}</textarea>`, { span: true })}
        </div>`,
      footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
        <button type="button" class="btn btn-primary" data-save>${icon('check')} ${isEdit ? 'حفظ' : 'إضافة'}</button>`,
    });
    const errBox = m.body.querySelector('#wh-if-err');
    m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
    m.foot.querySelector('[data-save]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const payload = {
        itemCode: m.body.querySelector('[name=itemCode]').value.trim(),
        locator: m.body.querySelector('[name=locator]').value.trim(),
        description: m.body.querySelector('[name=description]').value.trim(),
        unit: m.body.querySelector('[name=unit]').value.trim(),
        minStock: m.body.querySelector('[name=minStock]').value,
        notes: m.body.querySelector('[name=notes]').value.trim(),
      };
      if (!isEdit) payload.openBalance = m.body.querySelector('[name=openBalance]').value;
      errBox.classList.add('hidden');
      setLoading(btn, true);
      try {
        if (isEdit) await api.patch(`/api/warehouse/items/${item.id}`, payload);
        else await api.post('/api/warehouse/items', payload);
        toast(isEdit ? 'تم تحديث الصنف.' : 'تمت إضافة الصنف بنجاح.', 'success');
        m.close();
        await reloadAll();
      } catch (err) {
        errBox.textContent = err.message || 'تعذر الحفظ.';
        errBox.classList.remove('hidden');
        setLoading(btn, false);
      }
    });
  }

  function openTxModal(item, defaultType = 'receipt') {
    let selectedWo = null;
    let woTimer = null;
    const m = modal({
      title: defaultType === 'receipt' ? 'إضافة وارد للمستودع' : 'صرف مادة من المستودع',
      sub: `${item.item_code || ''} — ${item.description} (المتاح: ${fmtNum(item.on_hand)} ${item.unit || 'PC'})`,
      size: 'narrow',
      body: `<div id="wh-txf-err" class="alert alert-error hidden mb-3"></div>
        <div class="form-grid">
          ${field('نوع الحركة', `<select class="select" name="txType">
            ${canManage ? `<option value="receipt" ${defaultType === 'receipt' ? 'selected' : ''}>وارد (+ إضافة)</option>` : ''}
            <option value="issue" ${defaultType === 'issue' ? 'selected' : ''}>منصرف (- خصم)</option>
            <option value="return">مرتجع (+ إعادة)</option>
            ${canManage ? `<option value="adjustment">تسوية جرد (± فرق)</option>` : ''}
          </select>`, { span: true })}
          ${field('الكمية', `<input class="input mono" name="qty" type="number" step="any" required placeholder="0">`)}
          ${field('التاريخ', `<input class="input" name="txDate" type="date" value="${todayIso()}">`)}
          <div class="field span-2">
            <label>ربط بأمر عمل (اختياري — يُسجّل في أمر العمل ويُخصم من المخزون)</label>
            <input class="input" id="wh-wo-search" type="search" placeholder="ابحث برقم أمر العمل أو الوصف…" autocomplete="off">
            <div id="wh-wo-results" class="panel hidden" style="max-height:160px;overflow:auto;margin-top:6px"></div>
            <div id="wh-wo-picked" class="hidden fs-12" style="margin-top:6px;padding:6px 10px;border-radius:6px;background:var(--surface-2, #f1f5f9);display:flex;justify-content:space-between;align-items:center"></div>
          </div>
          ${field('المرجع (رقم الفاتورة / السند)', `<input class="input" name="reference" placeholder="اختياري">`, { span: true })}
          ${field('ملاحظات', `<textarea class="input" name="notes" rows="2" placeholder="اختياري"></textarea>`, { span: true })}
        </div>`,
      footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
        <button type="button" class="btn btn-primary" data-save>${icon('check')} تسجيل الحركة</button>`,
    });
    const errBox = m.body.querySelector('#wh-txf-err');
    const woSearch = m.body.querySelector('#wh-wo-search');
    const woResults = m.body.querySelector('#wh-wo-results');
    const woPicked = m.body.querySelector('#wh-wo-picked');

    async function searchWos(term) {
      if (!term) { woResults.classList.add('hidden'); return; }
      try {
        const res = await api.get(`/api/work-orders?size=10&status=all&q=${encodeURIComponent(term)}`);
        const list = res.items || [];
        if (!list.length) {
          woResults.innerHTML = `<div class="p-2 fs-11 text-muted">لا توجد أوامر عمل مطابقة.</div>`;
        } else {
          woResults.innerHTML = list.map((w) => `
            <button type="button" class="btn btn-ghost" data-pick-wo="${w.id}" style="width:100%;justify-content:space-between;border-radius:0;border-bottom:1px solid var(--border);text-align:right;padding:6px 10px;font-size:12px">
              <span class="truncate"><b class="mono">#${esc(w.wo_number)}</b> — ${esc(w.description || '')}</span>
            </button>
          `).join('');
          const byId = new Map(list.map((x) => [x.id, x]));
          woResults.querySelectorAll('[data-pick-wo]').forEach((b) => b.addEventListener('click', () => {
            selectedWo = byId.get(Number(b.dataset.pickWo));
            woResults.classList.add('hidden');
            woSearch.value = '';
            woPicked.classList.remove('hidden');
            woPicked.innerHTML = `<span>أمر العمل: <b class="mono">#${esc(selectedWo.wo_number)}</b> — ${esc((selectedWo.description || '').slice(0, 40))}</span><button type="button" class="row-icon-btn" id="wh-wo-clear" title="إلغاء الربط">${icon('x')}</button>`;
            woPicked.querySelector('#wh-wo-clear').addEventListener('click', () => {
              selectedWo = null;
              woPicked.classList.add('hidden');
              woPicked.innerHTML = '';
            });
          }));
        }
        woResults.classList.remove('hidden');
      } catch (_) {
        woResults.classList.add('hidden');
      }
    }

    woSearch.addEventListener('input', (e) => {
      clearTimeout(woTimer);
      woTimer = setTimeout(() => searchWos(e.target.value.trim()), 200);
    });

    m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
    m.foot.querySelector('[data-save]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const payload = {
        itemId: item.id,
        txType: m.body.querySelector('[name=txType]').value,
        qty: Number(m.body.querySelector('[name=qty]').value),
        txDate: m.body.querySelector('[name=txDate]').value,
        workOrderId: selectedWo ? selectedWo.id : null,
        reference: m.body.querySelector('[name=reference]').value.trim(),
        notes: m.body.querySelector('[name=notes]').value.trim(),
      };
      errBox.classList.add('hidden');
      setLoading(btn, true);
      try {
        await api.post('/api/warehouse/transactions', payload);
        toast(selectedWo ? `تم تسجيل الحركة وربطها بأمر العمل #${selectedWo.wo_number}.` : 'تم تسجيل الحركة وتحديث الرصيد.', 'success');
        m.close();
        await reloadAll();
      } catch (err) {
        errBox.textContent = err.message || 'تعذر تسجيل الحركة.';
        errBox.classList.remove('hidden');
        setLoading(btn, false);
      }
    });
  }

  async function openHistoryModal(itemId) {
    try {
      const res = await api.get(`/api/warehouse/items/${itemId}/transactions`);
      const it = res.item;
      const rows = res.transactions.length
        ? `<div class="table-wrap"><table class="data"><thead><tr><th>التاريخ</th><th>النوع</th><th>الكمية</th><th>أمر العمل / المرجع</th><th>ملاحظات</th></tr></thead><tbody>
          ${res.transactions.map((t) => {
            const meta = TX_TYPES[t.tx_type] || { label: t.tx_type, badge: 'badge-slate' };
            return `<tr>
              <td class="mono fs-11">${esc(fmtDayKey(t.tx_date))}</td>
              <td><span class="badge ${meta.badge}">${meta.label}</span></td>
              <td class="mono">${fmtNum(t.qty)} ${esc(it.unit || '')}</td>
              <td>${t.work_order_id ? `<a class="mono" href="#/work-orders/${t.work_order_id}">WO #${esc(t.wo_number || t.work_order_id)}</a>` : esc(t.reference || '—')}</td>
              <td class="fs-11">${esc(t.notes || '—')}</td>
            </tr>`;
          }).join('')}
        </tbody></table></div>`
        : emptyState({ iconName: 'activity', title: 'لا توجد حركات مسجلة لهذا الصنف' });
      const m = modal({
        title: `سجل حركة: ${it.description}`,
        sub: `رقم الصنف: ${it.item_code || '—'} · الرف: ${it.locator || '—'} · المتبقي: ${fmtNum(it.on_hand)} ${it.unit || 'PC'}`,
        size: 'wide',
        body: rows,
        footer: `<button type="button" class="btn" data-close>إغلاق</button>`,
      });
      m.foot.querySelector('[data-close]').addEventListener('click', m.close);
    } catch (err) { errorToast(err); }
  }

  function switchTab(tab) {
    activeTab = tab;
    el.querySelectorAll('#wh-tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    el.querySelector('#wh-panel-items').classList.toggle('hidden', tab !== 'items');
    el.querySelector('#wh-panel-tx').classList.toggle('hidden', tab !== 'tx');
    el.querySelector('#wh-panel-monthly').classList.toggle('hidden', tab !== 'monthly');
    if (tab === 'items') loadItems();
    else if (tab === 'tx') loadTransactions();
    else if (tab === 'monthly') loadMonthly();
  }

  async function reloadAll() {
    await loadSummary();
    if (activeTab === 'items') await loadItems();
    else if (activeTab === 'tx') await loadTransactions();
    else await loadMonthly();
  }

  // Events
  el.querySelectorAll('#wh-tabs .tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  el.querySelector('#wh-add-item')?.addEventListener('click', () => openItemModal(null));
  let qtyItems = [];
  const SCOPE_LABELS = {
    month: 'الأصناف التي عليها حركة هذا الشهر',
    receipt: 'الوارد هذا الشهر فقط',
    issue: 'المنصرف هذا الشهر فقط',
    in: 'كل الأصناف المتوفرة (> 0)',
    all: 'جميع أصناف المستودع',
  };

  async function loadQtyTable() {
    const scope = el.querySelector('#wh-qty-scope')?.value || 'month';
    const tbody = el.querySelector('#wh-qty-body');
    const mLbl = el.querySelector('#wh-qty-month-lbl');
    if (mLbl) mLbl.textContent = activeMonth ? `(${activeMonth})` : '';
    try {
      const params = new URLSearchParams({ page: '1', size: '2000', month: activeMonth || '', sort: 'sn' });
      if (scope === 'month') params.set('hasMonthActivity', '1');
      else if (scope === 'receipt') params.set('hasMonthActivity', 'receipt');
      else if (scope === 'issue') params.set('hasMonthActivity', 'issue');
      else if (scope === 'in') params.set('stock', 'in');
      const res = await api.get(`/api/warehouse/items?${params.toString()}`);
      qtyItems = res.items || [];

      const totOpen = qtyItems.reduce((s, x) => s + Number(x.open_balance || 0), 0);
      const totRec = qtyItems.reduce((s, x) => s + Number(x.month_receipt || 0), 0);
      const totIss = qtyItems.reduce((s, x) => s + Number(x.month_issue || 0), 0);
      const totOnh = qtyItems.reduce((s, x) => s + Number(x.on_hand || 0), 0);

      el.querySelector('#wh-qt-count').textContent = fmtNum(qtyItems.length);
      el.querySelector('#wh-qt-open').textContent = fmtNum(totOpen);
      el.querySelector('#wh-qt-rec').textContent = `+${fmtNum(totRec)}`;
      el.querySelector('#wh-qt-iss').textContent = `-${fmtNum(totIss)}`;
      el.querySelector('#wh-qt-onh').textContent = fmtNum(totOnh);

      if (!qtyItems.length) {
        tbody.innerHTML = `<tr><td colspan="10">${emptyState({ iconName: 'warehouse', title: 'لا توجد أصناف مطابقة لهذا النطاق' })}</td></tr>`;
        return;
      }

      tbody.innerHTML = qtyItems.map((it) => `<tr>
        <td class="mono fs-11 text-muted">${esc(it.sn || '')}</td>
        <td class="mono fs-11">${esc(it.locator || '—')}</td>
        <td class="mono">${esc(it.item_code || '—')}</td>
        <td>${esc(it.description)}</td>
        <td class="fs-11">${esc(it.unit || 'PC')}</td>
        <td class="mono">${fmtNum(it.open_balance)}</td>
        <td class="mono" style="color:${Number(it.month_receipt) > 0 ? 'var(--emerald, #059669)' : 'inherit'}">${Number(it.month_receipt) > 0 ? '+' + fmtNum(it.month_receipt) : '0'}</td>
        <td class="mono" style="color:${Number(it.month_issue) > 0 ? 'var(--rose, #e11d48)' : 'inherit'}">${Number(it.month_issue) > 0 ? '-' + fmtNum(it.month_issue) : '0'}</td>
        <td class="mono" style="font-weight:700">${fmtNum(it.on_hand)}</td>
        <td>${stockBadge(it)}</td>
      </tr>`).join('') + `<tr style="font-weight:700;background:var(--surface-2, #f8fafc)">
        <td colspan="5">الإجمالي (${fmtNum(qtyItems.length)} صنف)</td>
        <td class="mono">${fmtNum(totOpen)}</td>
        <td class="mono" style="color:var(--emerald, #059669)">+${fmtNum(totRec)}</td>
        <td class="mono" style="color:var(--rose, #e11d48)">-${fmtNum(totIss)}</td>
        <td class="mono">${fmtNum(totOnh)}</td>
        <td>—</td>
      </tr>`;
    } catch (err) { errorToast(err); }
  }

  function printQtyTable() {
    const scope = el.querySelector('#wh-qty-scope')?.value || 'month';
    const totOpen = qtyItems.reduce((s, x) => s + Number(x.open_balance || 0), 0);
    const totRec = qtyItems.reduce((s, x) => s + Number(x.month_receipt || 0), 0);
    const totIss = qtyItems.reduce((s, x) => s + Number(x.month_issue || 0), 0);
    const totOnh = qtyItems.reduce((s, x) => s + Number(x.on_hand || 0), 0);
    const nowStr = new Date().toLocaleString('ar-SA');
    const statusText = (it) => {
      const onh = Number(it.on_hand || 0);
      const min = Number(it.min_stock || 0);
      if (onh <= 0) return 'نفدت الكمية (Out of Stock)';
      if ((min > 0 && onh <= min) || (min === 0 && onh <= 3)) return 'قليل الباقي (Low)';
      return 'متوفر';
    };
    const html = `
      <div dir="rtl" style="font-family:Arial,sans-serif;color:#0f172a;padding:12px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0b2530;padding-bottom:10px;margin-bottom:14px">
          <div>
            <h2 style="margin:0;font-size:18px;color:#0b2530">تقرير كميات المستودع</h2>
            <div style="font-size:12px;color:#475569;margin-top:4px">الشهر: <b>${esc(activeMonth || '—')}</b> · النطاق: ${esc(SCOPE_LABELS[scope] || scope)}</div>
          </div>
          <div style="text-align:left;font-size:11px;color:#475569">
            <div>SRACO Maintenance Platform</div>
            <div>تاريخ الطباعة: ${esc(nowStr)}</div>
          </div>
        </div>
        <div style="display:flex;gap:16px;margin-bottom:12px;font-size:12px;background:#f1f5f9;padding:8px 12px;border-radius:6px">
          <div>الأصناف: <b>${fmtNum(qtyItems.length)}</b></div>
          <div>الافتتاحي: <b>${fmtNum(totOpen)}</b></div>
          <div>الوارد: <b style="color:#059669">+${fmtNum(totRec)}</b></div>
          <div>المنصرف: <b style="color:#e11d48">-${fmtNum(totIss)}</b></div>
          <div>المتبقي: <b>${fmtNum(totOnh)}</b></div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:11px">
          <thead>
            <tr style="background:#0b2530;color:#fff">
              <th style="border:1px solid #cbd5e1;padding:6px">م</th>
              <th style="border:1px solid #cbd5e1;padding:6px">الرف / الموقع</th>
              <th style="border:1px solid #cbd5e1;padding:6px">رقم الصنف</th>
              <th style="border:1px solid #cbd5e1;padding:6px;text-align:right">وصف المادة</th>
              <th style="border:1px solid #cbd5e1;padding:6px">الوحدة</th>
              <th style="border:1px solid #cbd5e1;padding:6px">الافتتاحي</th>
              <th style="border:1px solid #cbd5e1;padding:6px">وارد الشهر</th>
              <th style="border:1px solid #cbd5e1;padding:6px">منصرف الشهر</th>
              <th style="border:1px solid #cbd5e1;padding:6px">المتبقي</th>
              <th style="border:1px solid #cbd5e1;padding:6px">الحالة</th>
            </tr>
          </thead>
          <tbody>
            ${qtyItems.map((it) => `<tr>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${esc(it.sn || '')}</td>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${esc(it.locator || '—')}</td>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${esc(it.item_code || '—')}</td>
              <td style="border:1px solid #cbd5e1;padding:5px">${esc(it.description)}</td>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${esc(it.unit || 'PC')}</td>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${fmtNum(it.open_balance)}</td>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${fmtNum(it.month_receipt)}</td>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${fmtNum(it.month_issue)}</td>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center;font-weight:700">${fmtNum(it.on_hand)}</td>
              <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${statusText(it)}</td>
            </tr>`).join('')}
            <tr style="background:#f1f5f9;font-weight:700">
              <td colspan="5" style="border:1px solid #cbd5e1;padding:6px;text-align:center">الإجمالي</td>
              <td style="border:1px solid #cbd5e1;padding:6px;text-align:center">${fmtNum(totOpen)}</td>
              <td style="border:1px solid #cbd5e1;padding:6px;text-align:center">${fmtNum(totRec)}</td>
              <td style="border:1px solid #cbd5e1;padding:6px;text-align:center">${fmtNum(totIss)}</td>
              <td style="border:1px solid #cbd5e1;padding:6px;text-align:center">${fmtNum(totOnh)}</td>
              <td style="border:1px solid #cbd5e1;padding:6px;text-align:center">—</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
    printHtml(html);
  }

  function openQuickIssueModal() {
    let selectedWo = null;
    let woTimer = null;
    let matTimer = null;
    const basket = [];

    const m = modal({
      title: 'صرف مواد سريع لأمر عمل',
      sub: 'اكتب رقم أمر العمل وآيدي العامل، ثم أضف المواد المطلوبة وسيتم الخصم من المستودع مباشرة.',
      size: 'wide',
      body: `<div id="qi-err" class="alert alert-error hidden mb-3"></div>
        <div class="form-grid" style="margin-bottom:14px">
          ${field('1. رقم أمر العمل (Work Order #)', `
            <div style="position:relative">
              <input class="input mono" id="qi-wo" placeholder="مثال: 1234 أو ابحث برقم الأمر…" autocomplete="off">
              <div id="qi-wo-results" class="hidden" style="position:absolute;top:100%;left:0;right:0;z-index:20;background:var(--surface,#fff);border:1px solid var(--border);border-radius:8px;max-height:170px;overflow:auto;box-shadow:0 8px 24px rgba(0,0,0,.12)"></div>
            </div>
            <div id="qi-wo-status" class="fs-11 text-muted mt-1"></div>
          `)}
          ${field('2. آيدي العامل (Worker ID)', `<input class="input mono" id="qi-worker" placeholder="مثال: 10482 أو الرقم الوظيفي" autocomplete="off">`)}
          ${field('تاريخ الصرف', `<input class="input mono" id="qi-date" type="date" value="${esc(todayIso())}">`)}
          ${field('ملاحظة (اختياري)', `<input class="input" id="qi-notes" placeholder="تفاصيل إضافية…">`)}
        </div>

        <div style="border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--surface-2,#f8fafc);margin-bottom:14px">
          <div style="font-weight:700;font-size:13px;margin-bottom:8px">3. ابحث وأضف المواد من المستودع</div>
          <div style="position:relative">
            <input class="input" id="qi-search" placeholder="اكتب رقم الصنف أو اسم المادة أو رقم الرف…" autocomplete="off">
            <div id="qi-results" class="hidden" style="position:absolute;top:100%;left:0;right:0;z-index:20;background:var(--surface,#fff);border:1px solid var(--border);border-radius:8px;max-height:220px;overflow:auto;box-shadow:0 8px 24px rgba(0,0,0,.14)"></div>
          </div>
        </div>

        <div style="border:1px solid var(--border);border-radius:10px;overflow:hidden">
          <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:var(--surface-2,#f8fafc);border-bottom:1px solid var(--border)">
            <strong style="font-size:13px">المواد المختارة للصرف</strong>
            <span class="fs-11 text-muted" id="qi-count">0 مادة</span>
          </div>
          <div id="qi-basket"></div>
        </div>`,
      footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
        <button type="button" class="btn btn-primary" data-save>${icon('send')} صرف المواد وخصم من المستودع</button>`,
    });

    const errBox = m.body.querySelector('#qi-err');
    const woInput = m.body.querySelector('#qi-wo');
    const woResults = m.body.querySelector('#qi-wo-results');
    const woStatus = m.body.querySelector('#qi-wo-status');
    const searchInput = m.body.querySelector('#qi-search');
    const searchResults = m.body.querySelector('#qi-results');
    const basketWrap = m.body.querySelector('#qi-basket');
    const countLbl = m.body.querySelector('#qi-count');

    function renderBasket() {
      countLbl.textContent = `${basket.length} ${basket.length === 1 ? 'مادة' : 'مواد'}`;
      if (!basket.length) {
        basketWrap.innerHTML = `<div class="text-muted fs-12" style="padding:18px;text-align:center">لم تُضف أي مواد بعد — ابحث بالأعلى واختر المادة لإضافتها.</div>`;
        return;
      }
      basketWrap.innerHTML = `<div class="table-wrap"><table class="table" style="margin:0">
        <thead><tr>
          <th>رقم الصنف</th>
          <th>وصف المادة</th>
          <th>المتبقي</th>
          <th style="width:120px">الكمية</th>
          <th style="width:44px"></th>
        </tr></thead>
        <tbody>
          ${basket.map((entry, idx) => `<tr>
            <td class="mono fs-11">${esc(entry.item.item_code || '—')}</td>
            <td><div style="font-weight:500">${esc(entry.item.description)}</div><div class="fs-11 text-muted mono">${esc(entry.item.locator || '')}</div></td>
            <td class="mono">${fmtNum(entry.item.on_hand)} <span class="fs-11 text-muted">${esc(entry.item.unit || 'PC')}</span></td>
            <td><input class="input mono" type="number" min="0.01" step="any" max="${esc(entry.item.on_hand)}" value="${esc(entry.qty)}" data-qi-qty="${idx}" style="padding:6px 8px"></td>
            <td><button type="button" class="row-icon-btn danger" data-qi-rm="${idx}" title="حذف">${icon('trash')}</button></td>
          </tr>`).join('')}
        </tbody>
      </table></div>`;

      basketWrap.querySelectorAll('[data-qi-qty]').forEach((inp) => {
        inp.addEventListener('input', () => {
          const i = Number(inp.dataset.qiQty);
          basket[i].qty = Number(inp.value) || 0;
        });
      });
      basketWrap.querySelectorAll('[data-qi-rm]').forEach((btn) => {
        btn.addEventListener('click', () => {
          basket.splice(Number(btn.dataset.qiRm), 1);
          renderBasket();
        });
      });
    }

    renderBasket();

    woInput.addEventListener('input', () => {
      selectedWo = null;
      const val = woInput.value.trim();
      woStatus.textContent = '';
      clearTimeout(woTimer);
      if (!val) { woResults.classList.add('hidden'); return; }
      woTimer = setTimeout(async () => {
        try {
          const res = await api.get(`/api/work-orders?q=${encodeURIComponent(val)}&size=6`);
          const list = res.items || [];
          const cleanVal = val.replace(/^WO\s*#?\s*/i, '').trim();
          const exact = list.find((w) => String(w.wo_number) === cleanVal);
          if (exact) {
            selectedWo = exact;
            woStatus.innerHTML = `<span style="color:var(--emerald,#059669);font-weight:600">تم الربط بأمر العمل #${esc(exact.wo_number)}</span>`;
          }
          if (!list.length) {
            woResults.classList.add('hidden');
            woStatus.textContent = 'سيتم تسجيل الرقم كمرجع في سجل الصرف.';
            return;
          }
          woResults.innerHTML = list.map((w) => `
            <div data-wo-id="${w.id}" data-wo-num="${esc(w.wo_number)}" style="padding:8px 12px;cursor:pointer;border-bottom:1px solid var(--border);font-size:12px">
              <strong class="mono">WO #${esc(w.wo_number)}</strong>
              <span class="text-muted"> — ${esc(w.title || w.category || '')}</span>
            </div>`).join('');
          woResults.classList.remove('hidden');
          woResults.querySelectorAll('[data-wo-id]').forEach((row) => {
            row.addEventListener('click', () => {
              selectedWo = { id: Number(row.dataset.woId), wo_number: row.dataset.woNum };
              woInput.value = row.dataset.woNum;
              woStatus.innerHTML = `<span style="color:var(--emerald,#059669);font-weight:600">تم الربط بأمر العمل #${esc(row.dataset.woNum)}</span>`;
              woResults.classList.add('hidden');
            });
          });
        } catch (_) { woResults.classList.add('hidden'); }
      }, 220);
    });

    searchInput.addEventListener('input', () => {
      const val = searchInput.value.trim();
      clearTimeout(matTimer);
      if (!val) { searchResults.classList.add('hidden'); return; }
      matTimer = setTimeout(async () => {
        try {
          const res = await api.get(`/api/warehouse/items?q=${encodeURIComponent(val)}&stock=in&size=10`);
          const list = res.items || [];
          if (!list.length) {
            searchResults.innerHTML = `<div class="text-muted fs-12" style="padding:10px 12px">لا توجد مواد متوفرة مطابقة.</div>`;
            searchResults.classList.remove('hidden');
            return;
          }
          searchResults.innerHTML = list.map((it) => `
            <div data-pick="${it.id}" style="padding:9px 12px;cursor:pointer;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px">
              <div>
                <div style="font-weight:600">${esc(it.description)}</div>
                <div class="fs-11 text-muted mono">${esc(it.item_code || '—')} • ${esc(it.locator || '—')}</div>
              </div>
              <div class="mono" style="white-space:nowrap;font-weight:700;color:var(--emerald,#059669)">${fmtNum(it.on_hand)} ${esc(it.unit || 'PC')} +</div>
            </div>`).join('');
          searchResults.classList.remove('hidden');
          const byId = new Map(list.map((x) => [x.id, x]));
          searchResults.querySelectorAll('[data-pick]').forEach((row) => {
            row.addEventListener('click', () => {
              const it = byId.get(Number(row.dataset.pick));
              if (!it) return;
              const existing = basket.find((b) => b.item.id === it.id);
              if (existing) {
                existing.qty = Math.min(Number(it.on_hand), Number(existing.qty || 0) + 1);
              } else {
                basket.push({ item: it, qty: 1 });
              }
              searchInput.value = '';
              searchResults.classList.add('hidden');
              renderBasket();
            });
          });
        } catch (_) { searchResults.classList.add('hidden'); }
      }, 200);
    });

    m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
    m.foot.querySelector('[data-save]').addEventListener('click', async (e) => {
      errBox.classList.add('hidden');
      const woNum = woInput.value.trim();
      const workerId = m.body.querySelector('#qi-worker').value.trim();
      const txDate = m.body.querySelector('#qi-date').value || todayIso();
      const notes = m.body.querySelector('#qi-notes').value.trim();

      if (!woNum) {
        errBox.textContent = 'اكتب رقم أمر العمل أولاً.';
        errBox.classList.remove('hidden');
        woInput.focus();
        return;
      }
      if (!workerId) {
        errBox.textContent = 'اكتب آيدي العامل (Worker ID) أولاً.';
        errBox.classList.remove('hidden');
        m.body.querySelector('#qi-worker').focus();
        return;
      }
      if (!basket.length) {
        errBox.textContent = 'أضف مادة واحدة على الأقل للصرف.';
        errBox.classList.remove('hidden');
        searchInput.focus();
        return;
      }
      for (const b of basket) {
        if (!b.qty || b.qty <= 0) {
          errBox.textContent = `أدخل كمية صحيحة للمادة: ${b.item.description}`;
          errBox.classList.remove('hidden');
          return;
        }
        if (b.qty > Number(b.item.on_hand)) {
          errBox.textContent = `الكمية المطلوبة من "${b.item.description}" أكبر من المتبقي (${b.item.on_hand}).`;
          errBox.classList.remove('hidden');
          return;
        }
      }

      const btn = e.currentTarget;
      setLoading(btn, true);
      try {
        const res = await api.post('/api/warehouse/quick-issue', {
          workOrderId: selectedWo?.id || null,
          workOrderNumber: woNum,
          workerId,
          txDate,
          notes,
          items: basket.map((b) => ({ itemId: b.item.id, qty: b.qty })),
        });
        toast(`تم صرف ${res.count} ${res.count === 1 ? 'مادة' : 'مواد'} وخصمها من المستودع بنجاح.`, 'success');
        m.close();
        await reloadAll();
        await loadQtyTable();
      } catch (err) {
        errBox.textContent = err.message || 'تعذر تنفيذ عملية الصرف.';
        errBox.classList.remove('hidden');
        setLoading(btn, false);
      }
    });
  }

  el.querySelector('#wh-quick-issue')?.addEventListener('click', openQuickIssueModal);
  el.querySelector('#wh-export')?.addEventListener('click', () => {
    window.location.href = `/api/warehouse/export?month=${encodeURIComponent(activeMonth || '')}`;
  });
  el.querySelector('#wh-print-btn')?.addEventListener('click', printQtyTable);
  el.querySelector('#wh-print-top')?.addEventListener('click', printQtyTable);
  el.querySelector('#wh-qty-scope')?.addEventListener('change', loadQtyTable);

  let searchTimer = null;
  el.querySelector('#wh-q').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { q = e.target.value.trim(); page = 1; loadItems(); }, 220);
  });
  el.querySelector('#wh-month').addEventListener('change', (e) => { activeMonth = e.target.value; page = 1; reloadAll(); loadQtyTable(); });
  el.querySelector('#wh-stock').addEventListener('change', (e) => { stockFilter = e.target.value; page = 1; loadItems(); });
  el.querySelector('#wh-act').addEventListener('change', (e) => { monthActivity = e.target.value; page = 1; loadItems(); });
  el.querySelector('#wh-sort').addEventListener('change', (e) => { sort = e.target.value; page = 1; loadItems(); });
  el.querySelector('#wh-prev').addEventListener('click', () => { if (page > 1) { page--; loadItems(); } });
  el.querySelector('#wh-next').addEventListener('click', () => { if (page < totalPages) { page++; loadItems(); } });

  let txTimer = null;
  el.querySelector('#wh-tx-q').addEventListener('input', (e) => {
    clearTimeout(txTimer);
    txTimer = setTimeout(() => { txSearch = e.target.value.trim(); loadTransactions(); }, 220);
  });
  el.querySelector('#wh-tx-month').addEventListener('change', () => loadTransactions());
  el.querySelector('#wh-tx-type').addEventListener('change', (e) => { txTypeFilter = e.target.value; loadTransactions(); });

  await loadSummary();
  await Promise.all([loadItems(), loadQtyTable()]);
}
