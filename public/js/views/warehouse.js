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
  if (onh <= 0) return '<span class="badge badge-rose">نفذت الكمية</span>';
  if ((min > 0 && onh <= min) || (min === 0 && onh <= 3)) return '<span class="badge badge-amber">منخفض</span>';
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
      title: 'المستودع (Store)',
      sub: 'متابعة أرصدة المواد المتبقية، الوارد والمنصرف الشهري، والربط بأوامر العمل.',
      actions: `
        <button type="button" class="btn" id="wh-print-top">${icon('printer')} طباعة الجدول</button>
        ${isOwner ? `<button type="button" class="btn" id="wh-import">${icon('upload')} استيراد Excel</button>` : ''}
        ${canExport ? `<button type="button" class="btn" id="wh-export">${icon('download')} تصدير Excel</button>` : ''}
        ${canManage ? `<button type="button" class="btn btn-primary" id="wh-add-item">${icon('plus')} صنف جديد</button>` : ''}
      `,
    })}

    <div class="kpi-grid" id="wh-kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px">
      <div class="panel" style="padding:14px 16px"><div class="fs-11 text-muted">إجمالي الأصناف</div><div style="font-size:22px;font-weight:700;margin-top:4px" id="kpi-items">—</div></div>
      <div class="panel" style="padding:14px 16px"><div class="fs-11 text-muted">المتبقي بالمستودع</div><div style="font-size:22px;font-weight:700;margin-top:4px" id="kpi-onhand">—</div></div>
      <div class="panel" style="padding:14px 16px"><div class="fs-11 text-muted" id="kpi-rec-lbl">وارد الشهر</div><div style="font-size:22px;font-weight:700;color:var(--emerald, #059669);margin-top:4px" id="kpi-rec">—</div></div>
      <div class="panel" style="padding:14px 16px"><div class="fs-11 text-muted" id="kpi-iss-lbl">منصرف الشهر</div><div style="font-size:22px;font-weight:700;color:var(--rose, #e11d48);margin-top:4px" id="kpi-iss">—</div></div>
      <div class="panel" style="padding:14px 16px"><div class="fs-11 text-muted">أصناف منتهية (0)</div><div style="font-size:22px;font-weight:700;margin-top:4px" id="kpi-out">—</div></div>
    </div>

    <section class="panel" style="overflow:hidden">
      <div class="tabs" id="wh-tabs">
        <button type="button" class="tab active" data-tab="items">${icon('warehouse', 'icon-sm')} المخزون والأصناف</button>
        <button type="button" class="tab" data-tab="tx">${icon('activity', 'icon-sm')} الحركات الشهرية</button>
        <button type="button" class="tab" data-tab="monthly">${icon('calendar', 'icon-sm')} ملخص الأشهر</button>
      </div>

      <div id="wh-panel-items">
        <div class="toolbar" style="padding:12px 16px;border-bottom:1px solid var(--border);flex-wrap:wrap;gap:8px">
          <div class="search-field">${icon('search')}
            <input type="search" id="wh-q" placeholder="بحث برقم الصنف أو الوصف أو الرف…" autocomplete="off">
          </div>
          <select class="select" id="wh-month" title="الشهر"></select>
          <select class="select" id="wh-stock">
            <option value="all">كل الحالات</option>
            <option value="in">متوفر (> 0)</option>
            <option value="low">مخزون منخفض</option>
            <option value="out">نفذت الكمية (0)</option>
          </select>
          <select class="select" id="wh-act">
            <option value="">كل الأصناف</option>
            <option value="1">له حركة هذا الشهر</option>
            <option value="receipt">وصل هذا الشهر (وارد)</option>
            <option value="issue">انصرف هذا الشهر</option>
          </select>
          <select class="select" id="wh-sort">
            <option value="sn">الترتيب الأصلي</option>
            <option value="on_hand_desc">الأكثر كمية</option>
            <option value="on_hand_asc">الأقل كمية</option>
            <option value="code">رقم الصنف</option>
            <option value="desc">الوصف</option>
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
      el.querySelector('#kpi-rec-lbl').textContent = `وارد (${s.month})`;
      el.querySelector('#kpi-iss-lbl').textContent = `منصرف (${s.month})`;
    } catch (err) { errorToast(err); }
  }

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
      if (onh <= 0) return 'نفذت الكمية';
      if ((min > 0 && onh <= min) || (min === 0 && onh <= 3)) return 'منخفض';
      return 'متوفر';
    };
    const html = `
      <div dir="rtl" style="font-family:Arial,sans-serif;color:#0f172a;padding:12px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0b2530;padding-bottom:10px;margin-bottom:14px">
          <div>
            <h2 style="margin:0;font-size:18px;color:#0b2530">تقرير كميات المستودع (Store)</h2>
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

  function openImportModal() {
    const m = modal({
      title: 'استيراد بيانات المستودع من Excel',
      sub: 'ارفع ملف MRT (.xlsx) لإضافة الأصناف وحركات الوارد والمنصرف مباشرة إلى قاعدة البيانات.',
      size: 'narrow',
      body: `<div id="wh-imp-err" class="alert alert-error hidden mb-3"></div>
        <div class="form-grid">
          ${field('ملف Excel (.xlsx)', `<input class="input" id="wh-imp-file" type="file" accept=".xlsx,.xls" required>`, { span: true, required: true })}
          ${field('الشهر (YYYY-MM)', `<input class="input mono" id="wh-imp-month" type="text" value="${esc(activeMonth || '2026-12')}" placeholder="2026-12">`, { span: true })}
          <div class="field span-2">
            <label class="checkbox"><input type="checkbox" id="wh-imp-replace" checked> استبدال الأصناف والحركات الحالية بالملف الجديد</label>
          </div>
        </div>`,
      footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
        <button type="button" class="btn btn-primary" data-save>${icon('upload')} بدء الاستيراد</button>`,
    });
    const errBox = m.body.querySelector('#wh-imp-err');
    m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
    m.foot.querySelector('[data-save]').addEventListener('click', async (e) => {
      errBox.classList.add('hidden');
      const fileInput = m.body.querySelector('#wh-imp-file');
      const file = fileInput.files?.[0];
      if (!file) {
        errBox.textContent = 'اختر ملف Excel أولاً.';
        errBox.classList.remove('hidden');
        return;
      }
      const fd = new FormData();
      fd.append('file', file);
      fd.append('month', m.body.querySelector('#wh-imp-month').value.trim() || '2026-12');
      fd.append('replace', m.body.querySelector('#wh-imp-replace').checked ? '1' : '0');
      const btn = e.currentTarget;
      setLoading(btn, true);
      try {
        const res = await fetch('/api/warehouse/import', {
          method: 'POST',
          headers: { 'X-CSRF': '1' },
          body: fd,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message || 'تعذر استيراد الملف.');
        activeMonth = data.month;
        toast(`تم استيراد ${fmtNum(data.items)} صنف و${fmtNum(data.transactions)} حركة بنجاح.`, 'success');
        m.close();
        await reloadAll();
        await loadQtyTable();
      } catch (err) {
        errBox.textContent = err.message || 'تعذر استيراد الملف.';
        errBox.classList.remove('hidden');
        setLoading(btn, false);
      }
    });
  }

  el.querySelector('#wh-export')?.addEventListener('click', () => {
    window.location.href = `/api/warehouse/export?month=${encodeURIComponent(activeMonth || '')}`;
  });
  el.querySelector('#wh-import')?.addEventListener('click', openImportModal);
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
