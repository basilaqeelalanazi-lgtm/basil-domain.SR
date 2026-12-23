'use strict';

const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const { db, tx } = require('../../db');
const util = require('../util');
const { audit } = require('../audit');

function currentMonthKey() {
  return util.todayKey().slice(0, 7);
}

function validMonth(m) {
  return /^\d{4}-\d{2}$/.test(String(m || '')) ? String(m) : '';
}

function numVal(v, fallback = 0) {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function applyStockDelta(itemId, txType, qty) {
  const delta = txType === 'receipt' || txType === 'return'
    ? qty
    : txType === 'issue'
      ? -qty
      : qty; // adjustment is signed
  await db.prepare('UPDATE warehouse_items SET on_hand = ROUND(on_hand + ?, 4), updated_at = ? WHERE id = ?')
    .run(delta, Date.now(), itemId);
}

async function reverseStockDelta(itemId, txType, qty) {
  const delta = txType === 'receipt' || txType === 'return'
    ? -qty
    : txType === 'issue'
      ? qty
      : -qty;
  await db.prepare('UPDATE warehouse_items SET on_hand = ROUND(on_hand + ?, 4), updated_at = ? WHERE id = ?')
    .run(delta, Date.now(), itemId);
}

async function recordTransaction({ itemId, txType, qty, txDate, workOrderId = null, reference = '', notes = '', user }) {
  const item = await db.prepare('SELECT * FROM warehouse_items WHERE id = ? AND active = 1').get(util.toInt(itemId));
  if (!item) throw util.notFound('الصنف غير موجود في المستودع.');

  if (!['receipt', 'issue', 'return', 'adjustment'].includes(txType)) {
    throw util.badRequest('نوع الحركة غير صحيح.');
  }

  const q = numVal(qty, NaN);
  if (!Number.isFinite(q) || q === 0) throw util.badRequest('يجب إدخال كمية صحيحة غير صفرية.');
  if (txType !== 'adjustment' && q < 0) throw util.badRequest('الكمية يجب أن تكون موجبة.');

  if (txType === 'issue' && item.on_hand < q) {
    throw util.badRequest(`الكمية المتاحة في المستودع غير كافية (${item.on_hand} ${item.unit}).`);
  }

  let wo = null;
  if (workOrderId) {
    wo = await db.prepare('SELECT id, wo_number FROM work_orders WHERE id = ?').get(util.toInt(workOrderId));
    if (!wo) throw util.badRequest('أمر العمل المحدد غير موجود.');
  }

  const dateStr = util.isDateStr(txDate) ? txDate : util.todayKey();
  const monthKey = dateStr.slice(0, 7);
  const ref = String(reference || (wo ? `WO #${wo.wo_number}` : '')).trim().slice(0, 120);
  const noteStr = String(notes || '').trim().slice(0, 500);
  const now = Date.now();

  let txId = null;
  let updatedItem = null;

  await tx(async () => {
    const info = await db.prepare(`
      INSERT INTO warehouse_transactions
        (item_id, tx_type, qty, tx_date, month_key, work_order_id, reference, notes, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(item.id, txType, q, dateStr, monthKey, wo ? wo.id : null, ref || null, noteStr || null, user.username, now);
    txId = info.lastInsertRowid;

    await applyStockDelta(item.id, txType, q);
    updatedItem = await db.prepare('SELECT * FROM warehouse_items WHERE id = ?').get(item.id);

    if (wo) {
      const actionLabel = txType === 'issue' ? 'صرف مادة من المستودع' : txType === 'return' ? 'إرجاع مادة للمستودع' : 'حركة مستودع';
      await db.prepare(`
        INSERT INTO wo_history (work_order_id, user_id, username, action, message, changes_json, created_at)
        VALUES (?, ?, ?, 'note', ?, ?, ?)
      `).run(
        wo.id,
        user.id,
        user.username,
        `${actionLabel}: ${item.description} (${q} ${item.unit})${item.item_code ? ` [${item.item_code}]` : ''}`,
        null,
        now
      );
    }
  });

  const typeAr = { receipt: 'وارد', issue: 'منصرف', return: 'مرتجع', adjustment: 'تسوية' }[txType] || txType;
  await audit(user, `حركة مستودع (${typeAr})`, 'warehouse_item', item.id, `${item.item_code || ''} ${item.description}: ${q} ${item.unit}${wo ? ` — WO #${wo.wo_number}` : ''}`);

  return { id: txId, item: updatedItem };
}

module.exports = (route) => {
  // ---------- ملخص المستودع والمؤشرات ----------
  route('GET', '/api/warehouse/summary', {}, async (ctx) => {
    const monthsRows = await db.prepare(`
      SELECT DISTINCT month_key FROM warehouse_transactions ORDER BY month_key DESC
    `).all();
    const months = monthsRows.map((r) => r.month_key);
    const activeMonth = validMonth(ctx.query.month) || months[0] || currentMonthKey();

    const itemStats = await db.prepare(`
      SELECT
        COUNT(*) AS total_items,
        COALESCE(SUM(on_hand), 0) AS total_on_hand,
        COALESCE(SUM(open_balance), 0) AS total_open,
        SUM(CASE WHEN on_hand <= 0 THEN 1 ELSE 0 END) AS out_of_stock,
        SUM(CASE WHEN on_hand > 0 AND ((min_stock > 0 AND on_hand <= min_stock) OR (min_stock = 0 AND on_hand <= 3)) THEN 1 ELSE 0 END) AS low_stock
      FROM warehouse_items WHERE active = 1
    `).get();

    const monthStats = await db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN tx_type = 'receipt' THEN qty ELSE 0 END), 0) AS received,
        COALESCE(SUM(CASE WHEN tx_type = 'issue' THEN qty ELSE 0 END), 0) AS issued,
        COALESCE(SUM(CASE WHEN tx_type = 'return' THEN qty ELSE 0 END), 0) AS returned,
        COUNT(*) AS tx_count
      FROM warehouse_transactions WHERE month_key = ?
    `).get(activeMonth);

    return {
      month: activeMonth,
      months: months.length ? months : [activeMonth],
      totalItems: Number(itemStats.total_items || 0),
      totalOnHand: Number(itemStats.total_on_hand || 0),
      totalOpen: Number(itemStats.total_open || 0),
      outOfStock: Number(itemStats.out_of_stock || 0),
      lowStock: Number(itemStats.low_stock || 0),
      monthReceived: Number(monthStats.received || 0),
      monthIssued: Number(monthStats.issued || 0),
      monthReturned: Number(monthStats.returned || 0),
      monthTxCount: Number(monthStats.tx_count || 0),
    };
  });

  // ---------- قائمة أصناف المستودع ----------
  route('GET', '/api/warehouse/items', {}, async (ctx) => {
    const q = ctx.query;
    const page = Math.max(1, util.toInt(q.page, 1));
    const size = util.clamp(util.toInt(q.size, 50), 1, 2000);
    const month = validMonth(q.month) || currentMonthKey();

    const where = ['i.active = 1'];
    const params = [];

    const search = String(q.q || '').trim();
    if (search) {
      where.push('(i.item_code LIKE ? OR i.description LIKE ? OR i.locator LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    if (q.stock === 'out') {
      where.push('i.on_hand <= 0');
    } else if (q.stock === 'low') {
      where.push('i.on_hand > 0 AND ((i.min_stock > 0 AND i.on_hand <= i.min_stock) OR (i.min_stock = 0 AND i.on_hand <= 3))');
    } else if (q.stock === 'in') {
      where.push('i.on_hand > 0');
    }

    if (q.hasMonthActivity === '1') {
      where.push('EXISTS (SELECT 1 FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ?)');
      params.push(month);
    } else if (q.hasMonthActivity === 'receipt') {
      where.push("EXISTS (SELECT 1 FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ? AND t.tx_type = 'receipt')");
      params.push(month);
    } else if (q.hasMonthActivity === 'issue') {
      where.push("EXISTS (SELECT 1 FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ? AND t.tx_type = 'issue')");
      params.push(month);
    } else if (q.hasMonthActivity === 'return') {
      where.push("EXISTS (SELECT 1 FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ? AND t.tx_type = 'return')");
      params.push(month);
    }

    const total = (await db.prepare(`SELECT COUNT(*) AS c FROM warehouse_items i WHERE ${where.join(' AND ')}`).get(...params)).c;

    const orderMap = {
      sn: 'COALESCE(i.sn, 999999) ASC, i.id ASC',
      code: 'i.item_code ASC, i.id ASC',
      desc: 'i.description ASC',
      on_hand_asc: 'i.on_hand ASC, i.id ASC',
      on_hand_desc: 'i.on_hand DESC, i.id ASC',
      recent: 'i.updated_at DESC, i.id DESC',
    };
    const orderBy = orderMap[q.sort] || orderMap.sn;

    const rows = await db.prepare(`
      SELECT
        i.*,
        COALESCE((SELECT SUM(t.qty) FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ? AND t.tx_type = 'receipt'), 0) AS month_receipt,
        COALESCE((SELECT SUM(t.qty) FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ? AND t.tx_type = 'issue'), 0) AS month_issue,
        COALESCE((SELECT SUM(t.qty) FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ? AND t.tx_type = 'return'), 0) AS month_return
      FROM warehouse_items i
      WHERE ${where.join(' AND ')}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `).all(month, month, month, ...params, size, (page - 1) * size);

    return {
      items: rows,
      total: Number(total || 0),
      page,
      size,
      pages: Math.max(1, Math.ceil(Number(total || 0) / size)),
      month,
    };
  });

  // ---------- إضافة صنف جديد ----------
  route('POST', '/api/warehouse/items', { action: 'warehouse.manage' }, async (ctx) => {
    const body = await ctx.json();
    const desc = String(body.description || '').trim();
    if (!desc) throw util.badRequest('وصف المادة مطلوب.');

    const itemCode = String(body.itemCode || '').trim().slice(0, 60);
    const locator = String(body.locator || '').trim().slice(0, 80);
    const unit = String(body.unit || 'PC').trim().toUpperCase().slice(0, 20) || 'PC';
    const openBalance = Math.max(0, numVal(body.openBalance, 0));
    const minStock = Math.max(0, numVal(body.minStock, 0));
    const notes = String(body.notes || '').trim().slice(0, 500);
    const now = Date.now();

    const maxSnRow = await db.prepare('SELECT MAX(sn) AS m FROM warehouse_items').get();
    const nextSn = (maxSnRow && maxSnRow.m ? Number(maxSnRow.m) : 0) + 1;

    const info = await db.prepare(`
      INSERT INTO warehouse_items (sn, locator, item_code, description, unit, open_balance, min_stock, on_hand, notes, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(nextSn, locator || null, itemCode || null, desc, unit, openBalance, minStock, openBalance, notes || null, now, now);

    const created = await db.prepare('SELECT * FROM warehouse_items WHERE id = ?').get(info.lastInsertRowid);
    await audit(ctx.user, 'إضافة صنف للمستودع', 'warehouse_item', created.id, `${itemCode} ${desc}`);
    return { item: created };
  });

  // ---------- تعديل صنف ----------
  route('PATCH', '/api/warehouse/items/:id', { action: 'warehouse.manage' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const existing = await db.prepare('SELECT * FROM warehouse_items WHERE id = ? AND active = 1').get(id);
    if (!existing) throw util.notFound('الصنف غير موجود.');

    const body = await ctx.json();
    const desc = body.description !== undefined ? String(body.description).trim() : existing.description;
    if (!desc) throw util.badRequest('وصف المادة مطلوب.');

    const itemCode = body.itemCode !== undefined ? String(body.itemCode).trim().slice(0, 60) : (existing.item_code || '');
    const locator = body.locator !== undefined ? String(body.locator).trim().slice(0, 80) : (existing.locator || '');
    const unit = body.unit !== undefined ? (String(body.unit).trim().toUpperCase().slice(0, 20) || 'PC') : existing.unit;
    const minStock = body.minStock !== undefined ? Math.max(0, numVal(body.minStock, 0)) : existing.min_stock;
    const notes = body.notes !== undefined ? String(body.notes).trim().slice(0, 500) : (existing.notes || '');

    await db.prepare(`
      UPDATE warehouse_items
      SET locator = ?, item_code = ?, description = ?, unit = ?, min_stock = ?, notes = ?, updated_at = ?
      WHERE id = ?
    `).run(locator || null, itemCode || null, desc, unit, minStock, notes || null, Date.now(), id);

    const updated = await db.prepare('SELECT * FROM warehouse_items WHERE id = ?').get(id);
    await audit(ctx.user, 'تعديل صنف في المستودع', 'warehouse_item', id, `${itemCode} ${desc}`);
    return { item: updated };
  });

  // ---------- حذف/إيقاف صنف ----------
  route('DELETE', '/api/warehouse/items/:id', { action: 'warehouse.manage' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const existing = await db.prepare('SELECT * FROM warehouse_items WHERE id = ?').get(id);
    if (!existing) throw util.notFound('الصنف غير موجود.');

    await db.prepare('UPDATE warehouse_items SET active = 0, updated_at = ? WHERE id = ?').run(Date.now(), id);
    await audit(ctx.user, 'حذف صنف من المستودع', 'warehouse_item', id, `${existing.item_code || ''} ${existing.description}`);
    return { ok: true };
  });

  // ---------- تفاصيل صنف وسجل حركاته ----------
  route('GET', '/api/warehouse/items/:id/transactions', {}, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const item = await db.prepare('SELECT * FROM warehouse_items WHERE id = ?').get(id);
    if (!item) throw util.notFound('الصنف غير موجود.');

    const transactions = await db.prepare(`
      SELECT t.*, w.wo_number
      FROM warehouse_transactions t
      LEFT JOIN work_orders w ON w.id = t.work_order_id
      WHERE t.item_id = ?
      ORDER BY t.tx_date DESC, t.id DESC
      LIMIT 300
    `).all(id);

    return { item, transactions };
  });

  // ---------- سجل الحركات (الوارد والمنصرف الشهري) ----------
  route('GET', '/api/warehouse/transactions', {}, async (ctx) => {
    const q = ctx.query;
    const where = ['1=1'];
    const params = [];

    const month = validMonth(q.month);
    if (month) { where.push('t.month_key = ?'); params.push(month); }
    if (q.txDate && util.isDateStr(q.txDate)) { where.push('t.tx_date = ?'); params.push(q.txDate); }
    if (q.txType && ['receipt', 'issue', 'return', 'adjustment'].includes(q.txType)) {
      where.push('t.tx_type = ?'); params.push(q.txType);
    }
    if (q.itemId) { where.push('t.item_id = ?'); params.push(util.toInt(q.itemId)); }
    if (q.workOrderId) { where.push('t.work_order_id = ?'); params.push(util.toInt(q.workOrderId)); }
    const search = String(q.q || '').trim();
    if (search) {
      where.push('(i.item_code LIKE ? OR i.description LIKE ? OR t.reference LIKE ? OR t.notes LIKE ? OR w.wo_number LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }

    const limit = util.clamp(util.toInt(q.limit, 250), 1, 1000);
    const items = await db.prepare(`
      SELECT
        t.*,
        i.item_code, i.description, i.locator, i.unit, i.on_hand,
        w.wo_number
      FROM warehouse_transactions t
      JOIN warehouse_items i ON i.id = t.item_id
      LEFT JOIN work_orders w ON w.id = t.work_order_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.tx_date DESC, t.id DESC
      LIMIT ?
    `).all(...params, limit);

    return { items };
  });

  // ---------- تسجيل حركة (وارد / منصرف / مرتجع / تسوية) ----------
  route('POST', '/api/warehouse/transactions', { action: 'warehouse.issue' }, async (ctx) => {
    const body = await ctx.json();
    const txType = String(body.txType || 'issue');
    if ((txType === 'receipt' || txType === 'adjustment') && !ctx.user.role.match(/^(admin|store_manager)$/) && !require('../permissions').can(ctx.user, 'warehouse.manage')) {
      throw util.forbidden('إضافة الوارد أو تسوية الجرد من صلاحيات رئيس المستودع أو مدير النظام.');
    }
    return recordTransaction({
      itemId: body.itemId,
      txType,
      qty: body.qty,
      txDate: body.txDate,
      workOrderId: body.workOrderId || null,
      reference: body.reference || '',
      notes: body.notes || '',
      user: ctx.user,
    });
  });

  // ---------- تعديل حركة مسجلة مع تحديث الرصيد تلقائياً ----------
  route('PATCH', '/api/warehouse/transactions/:id', { action: 'warehouse.issue' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const existing = await db.prepare('SELECT t.*, i.description, i.item_code, i.unit, i.on_hand FROM warehouse_transactions t JOIN warehouse_items i ON i.id = t.item_id WHERE t.id = ?').get(id);
    if (!existing) throw util.notFound('Transaction not found.');

    const body = await ctx.json();
    const newQty = body.qty !== undefined ? numVal(body.qty, NaN) : Number(existing.qty);
    if (!Number.isFinite(newQty) || newQty === 0) throw util.badRequest('Enter a valid non-zero quantity.');
    if (existing.tx_type !== 'adjustment' && newQty < 0) throw util.badRequest('Quantity must be positive.');

    if (existing.tx_type === 'issue') {
      const availableAfterUndo = Number(existing.on_hand) + Number(existing.qty);
      if (availableAfterUndo < newQty) {
        throw util.badRequest(`Insufficient stock (Available: ${availableAfterUndo} ${existing.unit}).`);
      }
    }

    const newDate = body.txDate !== undefined && util.isDateStr(body.txDate) ? body.txDate : existing.tx_date;
    const newMonth = newDate.slice(0, 7);
    const newRef = body.reference !== undefined ? (String(body.reference || '').trim().slice(0, 120) || null) : existing.reference;
    const newNotes = body.notes !== undefined ? (String(body.notes || '').trim().slice(0, 500) || null) : existing.notes;

    await tx(async () => {
      await reverseStockDelta(existing.item_id, existing.tx_type, existing.qty);
      await db.prepare(`
        UPDATE warehouse_transactions
        SET qty = ?, tx_date = ?, month_key = ?, reference = ?, notes = ?
        WHERE id = ?
      `).run(newQty, newDate, newMonth, newRef, newNotes, id);
      await applyStockDelta(existing.item_id, existing.tx_type, newQty);
    });

    await audit(ctx.user, 'تعديل حركة مستودع', 'warehouse_item', existing.item_id, `${existing.tx_type}: ${existing.qty} -> ${newQty} ${existing.unit} (${existing.description})`);
    return { ok: true };
  });

  // ---------- إلغاء/حذف حركة مع عكس أثرها على الرصيد ----------
  route('DELETE', '/api/warehouse/transactions/:id', { action: 'warehouse.issue' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const existing = await db.prepare('SELECT t.*, i.description, i.item_code, i.unit FROM warehouse_transactions t JOIN warehouse_items i ON i.id = t.item_id WHERE t.id = ?').get(id);
    if (!existing) throw util.notFound('الحركة غير موجودة.');

    await tx(async () => {
      await db.prepare('DELETE FROM warehouse_transactions WHERE id = ?').run(id);
      await reverseStockDelta(existing.item_id, existing.tx_type, existing.qty);
    });

    await audit(ctx.user, 'إلغاء حركة مستودع', 'warehouse_item', existing.item_id, `${existing.tx_type}: ${existing.qty} ${existing.unit} (${existing.description})`);
    return { ok: true };
  });

  // ---------- ملخص الأشهر (وش وصل ووش انصرف كل شهر) ----------
  route('GET', '/api/warehouse/monthly', {}, async () => {
    const rows = await db.prepare(`
      SELECT
        month_key AS month,
        COUNT(*) AS tx_count,
        SUM(CASE WHEN tx_type = 'receipt' THEN qty ELSE 0 END) AS received,
        SUM(CASE WHEN tx_type = 'issue' THEN qty ELSE 0 END) AS issued,
        SUM(CASE WHEN tx_type = 'return' THEN qty ELSE 0 END) AS returned,
        SUM(CASE WHEN tx_type = 'adjustment' THEN qty ELSE 0 END) AS adjusted
      FROM warehouse_transactions
      GROUP BY month_key
      ORDER BY month_key DESC
    `).all();
    return {
      months: rows.map((r) => ({
        month: r.month,
        txCount: Number(r.tx_count || 0),
        received: Number(r.received || 0),
        issued: Number(r.issued || 0),
        returned: Number(r.returned || 0),
        adjusted: Number(r.adjusted || 0),
      })),
    };
  });

  // ---------- تصدير Excel (.xlsx) كامل ----------
  route('GET', '/api/warehouse/export', { action: 'warehouse.export', stream: true }, async (ctx) => {
    const month = validMonth(ctx.query.month) || currentMonthKey();

    const items = await db.prepare(`
      SELECT
        i.*,
        COALESCE((SELECT SUM(t.qty) FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ? AND t.tx_type = 'receipt'), 0) AS month_receipt,
        COALESCE((SELECT SUM(t.qty) FROM warehouse_transactions t WHERE t.item_id = i.id AND t.month_key = ? AND t.tx_type = 'issue'), 0) AS month_issue
      FROM warehouse_items i
      WHERE i.active = 1
      ORDER BY COALESCE(i.sn, 999999) ASC, i.id ASC
    `).all(month, month);

    const txs = await db.prepare(`
      SELECT t.*, i.item_code, i.description, i.locator, i.unit, w.wo_number
      FROM warehouse_transactions t
      JOIN warehouse_items i ON i.id = t.item_id
      LEFT JOIN work_orders w ON w.id = t.work_order_id
      WHERE t.month_key = ?
      ORDER BY t.tx_date DESC, t.id DESC
    `).all(month);

    const monthly = await db.prepare(`
      SELECT
        month_key AS month,
        COUNT(*) AS tx_count,
        SUM(CASE WHEN tx_type = 'receipt' THEN qty ELSE 0 END) AS received,
        SUM(CASE WHEN tx_type = 'issue' THEN qty ELSE 0 END) AS issued,
        SUM(CASE WHEN tx_type = 'return' THEN qty ELSE 0 END) AS returned
      FROM warehouse_transactions
      GROUP BY month_key
      ORDER BY month_key DESC
    `).all();

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SRACO Maintenance Platform';
    wb.created = new Date();

    const headerStyle = {
      font: { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2530' } },
      alignment: { horizontal: 'center', vertical: 'middle' },
      border: {
        top: { style: 'thin' }, bottom: { style: 'thin' },
        left: { style: 'thin' }, right: { style: 'thin' },
      },
    };

    // Sheet 1: Inventory
    const ws1 = wb.addWorksheet('الجرد والمخزون', { views: [{ rightToLeft: true }] });
    ws1.columns = [
      { header: 'م', key: 'sn', width: 7 },
      { header: 'الموقع / الرف', key: 'locator', width: 16 },
      { header: 'رقم الصنف', key: 'item_code', width: 15 },
      { header: 'وصف المادة', key: 'description', width: 46 },
      { header: 'الوحدة', key: 'unit', width: 10 },
      { header: 'الرصيد الافتتاحي', key: 'open_balance', width: 15 },
      { header: `وارد (${month})`, key: 'month_receipt', width: 15 },
      { header: `منصرف (${month})`, key: 'month_issue', width: 15 },
      { header: 'المتبقي (On Hand)', key: 'on_hand', width: 16 },
      { header: 'ملاحظات', key: 'notes', width: 24 },
    ];
    ws1.getRow(1).eachCell((cell) => Object.assign(cell, headerStyle));
    ws1.getRow(1).height = 24;
    for (const it of items) {
      ws1.addRow({
        sn: it.sn || '',
        locator: it.locator || '',
        item_code: it.item_code || '',
        description: it.description,
        unit: it.unit || 'PC',
        open_balance: Number(it.open_balance || 0),
        month_receipt: Number(it.month_receipt || 0),
        month_issue: Number(it.month_issue || 0),
        on_hand: Number(it.on_hand || 0),
        notes: it.notes || '',
      });
    }
    const totRow = ws1.addRow({
      description: 'الإجمالي',
      open_balance: items.reduce((s, x) => s + Number(x.open_balance || 0), 0),
      month_receipt: items.reduce((s, x) => s + Number(x.month_receipt || 0), 0),
      month_issue: items.reduce((s, x) => s + Number(x.month_issue || 0), 0),
      on_hand: items.reduce((s, x) => s + Number(x.on_hand || 0), 0),
    });
    totRow.font = { bold: true };
    ws1.autoFilter = 'A1:J1';

    // Sheet 2: Monthly Transactions
    const ws2 = wb.addWorksheet(`حركات ${month}`, { views: [{ rightToLeft: true }] });
    ws2.columns = [
      { header: 'التاريخ', key: 'tx_date', width: 13 },
      { header: 'نوع الحركة', key: 'tx_type_ar', width: 14 },
      { header: 'رقم الصنف', key: 'item_code', width: 14 },
      { header: 'وصف المادة', key: 'description', width: 42 },
      { header: 'الكمية', key: 'qty', width: 11 },
      { header: 'الوحدة', key: 'unit', width: 9 },
      { header: 'أمر العمل', key: 'wo_number', width: 14 },
      { header: 'المرجع', key: 'reference', width: 18 },
      { header: 'ملاحظات', key: 'notes', width: 26 },
      { header: 'بواسطة', key: 'created_by', width: 15 },
    ];
    ws2.getRow(1).eachCell((cell) => Object.assign(cell, headerStyle));
    ws2.getRow(1).height = 24;
    const typeLabel = { receipt: 'وارد', issue: 'منصرف', return: 'مرتجع', adjustment: 'تسوية' };
    for (const t of txs) {
      ws2.addRow({
        tx_date: t.tx_date,
        tx_type_ar: typeLabel[t.tx_type] || t.tx_type,
        item_code: t.item_code || '',
        description: t.description,
        qty: Number(t.qty || 0),
        unit: t.unit || 'PC',
        wo_number: t.wo_number ? `#${t.wo_number}` : '',
        reference: t.reference || '',
        notes: t.notes || '',
        created_by: t.created_by || '',
      });
    }
    ws2.autoFilter = 'A1:J1';

    // Sheet 3: Monthly Summary
    const ws3 = wb.addWorksheet('ملخص الأشهر', { views: [{ rightToLeft: true }] });
    ws3.columns = [
      { header: 'الشهر', key: 'month', width: 14 },
      { header: 'إجمالي الوارد', key: 'received', width: 16 },
      { header: 'إجمالي المنصرف', key: 'issued', width: 16 },
      { header: 'إجمالي المرتجع', key: 'returned', width: 16 },
      { header: 'عدد الحركات', key: 'txCount', width: 14 },
    ];
    ws3.getRow(1).eachCell((cell) => Object.assign(cell, headerStyle));
    ws3.getRow(1).height = 24;
    for (const m of monthly) {
      ws3.addRow({
        month: m.month,
        received: Number(m.received || 0),
        issued: Number(m.issued || 0),
        returned: Number(m.returned || 0),
        txCount: Number(m.tx_count || 0),
      });
    }

    const buf = await wb.xlsx.writeBuffer();
    ctx.res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="SRACO-Warehouse-${month}.xlsx"`,
      'Content-Length': buf.byteLength,
      'Cache-Control': 'no-store',
    });
    ctx.res.end(Buffer.from(buf));
    await audit(ctx.user, 'تصدير المستودع Excel', 'warehouse_item', null, `month=${month}, items=${items.length}`);
  });

  // ---------- استيراد ملف Excel (MRT) مباشرة إلى قاعدة البيانات (لمدير النظام ميثاق فقط) ----------
  route('POST', '/api/warehouse/import', { action: 'warehouse.manage' }, async (ctx) => {
    if (!ctx.user?.isOwner) {
      throw util.forbidden('استيراد ملفات المستودع متاح فقط لمدير النظام (ميثاق).');
    }
    const { fields, files } = await ctx.multipart();
    const file = files?.[0];
    if (!file || !file.data || !file.data.length) {
      throw util.badRequest('يرجى اختيار ملف Excel (.xlsx).');
    }
    const monthKey = validMonth(fields?.month) || '2026-12';
    const replace = fields?.replace === '1' || fields?.replace === 'true';

    let wb;
    try {
      wb = XLSX.read(file.data, { type: 'buffer' });
    } catch (_) {
      throw util.badRequest('تعذر قراءة ملف Excel. تأكد من أن الصيغة .xlsx صحيحة.');
    }

    const toNum = (v) => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      const n = Number(String(v ?? '').trim());
      return Number.isFinite(n) ? n : 0;
    };

    const unitsMap = new Map();
    const clName = wb.SheetNames.find((n) => /CLEANING/i.test(n));
    if (clName) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[clName], { header: 1, defval: null });
      for (let r = 7; r < rows.length; r++) {
        const code = rows[r]?.[1];
        const unit = rows[r]?.[4];
        if (code != null && unit != null) {
          const c = String(code).trim();
          const u = String(unit).trim().toUpperCase();
          if (c && u) unitsMap.set(c, u);
        }
      }
    }

    const mainName = wb.SheetNames.find((n) => /MAIN SUMMARY/i.test(n)) || wb.SheetNames[0];
    const mainRows = XLSX.utils.sheet_to_json(wb.Sheets[mainName], { header: 1, defval: null });
    const parsedItems = [];
    for (let r = 5; r < mainRows.length; r++) {
      const row = mainRows[r] || [];
      const sn = row[0];
      const loc = row[1];
      const code = row[2];
      const desc = row[3];
      if (code == null && desc == null) continue;
      const codeStr = code != null ? String(code).trim() : '';
      const descStr = desc != null ? String(desc).trim() : '';
      if (!codeStr && !descStr) continue;
      if (/^(TOTAL|GRAND TOTAL)$/i.test(descStr)) continue;
      parsedItems.push({
        sn: Number.isFinite(Number(sn)) ? Number(sn) : parsedItems.length + 1,
        loc: loc != null ? String(loc).trim() : '',
        code: codeStr,
        desc: descStr,
        unit: unitsMap.get(codeStr) || 'PC',
        open: toNum(row[4]),
        rec: toNum(row[5]),
        iss: toNum(row[6]),
        onh: toNum(row[7]),
      });
    }

    if (!parsedItems.length) {
      throw util.badRequest('لم يتم العثور على أصناف صالحة داخل ملف Excel.');
    }

    const snToIdx = new Map(parsedItems.map((it, i) => [it.sn, i]));
    const codeDescToIdx = new Map(parsedItems.map((it, i) => [`${it.code}||${it.desc.toUpperCase()}`, i]));
    const codeToIdxs = new Map();
    parsedItems.forEach((it, i) => {
      const arr = codeToIdxs.get(it.code) || [];
      arr.push(i);
      codeToIdxs.set(it.code, arr);
    });

    const parsedTxs = [];
    const recName = wb.SheetNames.find((n) => /^RECEIVE$/i.test(n.trim()));
    const recSumByIdx = new Map();
    if (recName) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[recName], { header: 1, defval: null });
      for (let r = 4; r < rows.length; r++) {
        const row = rows[r] || [];
        const sn = row[0];
        const code = row[1];
        if (code == null) continue;
        const codeStr = String(code).trim();
        const descStr = String(row[2] || '').trim();
        const daily = [];
        for (let d = 1; d <= 31; d++) {
          const val = toNum(row[2 + d]);
          if (val > 0) daily.push([d, val]);
        }
        if (!daily.length) continue;
        let idx = codeDescToIdx.get(`${codeStr}||${descStr.toUpperCase()}`);
        if (idx === undefined) {
          const cidxs = codeToIdxs.get(codeStr) || [];
          if (cidxs.length === 1) idx = cidxs[0];
          else if (snToIdx.has(Number(sn))) idx = snToIdx.get(Number(sn));
        }
        if (idx === undefined) continue;
        const remark = String(row[35] || '').trim() || null;
        for (const [d, val] of daily) {
          parsedTxs.push({ idx, type: 'receipt', qty: val, date: `${monthKey}-${String(d).padStart(2, '0')}`, note: remark });
          recSumByIdx.set(idx, (recSumByIdx.get(idx) || 0) + val);
        }
      }
    }
    parsedItems.forEach((it, i) => {
      const diff = it.rec - (recSumByIdx.get(i) || 0);
      if (diff > 0.001) {
        parsedTxs.push({ idx: i, type: 'receipt', qty: diff, date: `${monthKey}-01`, note: 'Imported from MAIN SUMMARY' });
      }
    });

    const issName = wb.SheetNames.find((n) => /^ISSUE$/i.test(n.trim()));
    if (issName) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[issName], { header: 1, defval: null });
      for (let r = 4; r < rows.length; r++) {
        const row = rows[r] || [];
        const sn = Number(row[0]);
        if (row[1] == null || !snToIdx.has(sn)) continue;
        const idx = snToIdx.get(sn);
        const remark = String(row[35] || '').trim() || null;
        for (let d = 1; d <= 31; d++) {
          const val = toNum(row[2 + d]);
          if (val > 0) {
            parsedTxs.push({ idx, type: 'issue', qty: val, date: `${monthKey}-${String(d).padStart(2, '0')}`, note: remark });
          }
        }
      }
    }

    const now = Date.now();
    await tx(async () => {
      if (replace) {
        await db.prepare('DELETE FROM warehouse_transactions').run();
        await db.prepare('DELETE FROM warehouse_items').run();
      }
      const insItem = db.prepare(`
        INSERT INTO warehouse_items
          (sn, locator, item_code, description, unit, open_balance, min_stock, on_hand, notes, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, 1, ?, ?)
      `);
      const ids = [];
      for (const it of parsedItems) {
        const info = await insItem.run(it.sn, it.loc || null, it.code || null, it.desc, it.unit || 'PC', it.open, it.onh, now, now);
        ids.push(info.lastInsertRowid);
      }
      const insTx = db.prepare(`
        INSERT INTO warehouse_transactions
          (item_id, tx_type, qty, tx_date, month_key, work_order_id, reference, notes, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
      `);
      const refLabel = `MRT-${monthKey}`;
      for (const t of parsedTxs) {
        const itemId = ids[t.idx];
        if (!itemId) continue;
        await insTx.run(itemId, t.type, t.qty, t.date, monthKey, refLabel, t.note || null, ctx.user.username, now);
      }
    });

    await audit(ctx.user, 'استيراد المستودع Excel', 'warehouse_item', null, `month=${monthKey}, items=${parsedItems.length}, txs=${parsedTxs.length}`);
    return {
      ok: true,
      month: monthKey,
      items: parsedItems.length,
      transactions: parsedTxs.length,
    };
  });

  // ---------- مواد أمر العمل (ربط المستودع بأوامر العمل) ----------
  route('GET', '/api/work-orders/:id/materials', {}, async (ctx) => {
    const woId = util.toInt(ctx.params.id);
    const items = await db.prepare(`
      SELECT t.*, i.item_code, i.description, i.locator, i.unit, i.on_hand
      FROM warehouse_transactions t
      JOIN warehouse_items i ON i.id = t.item_id
      WHERE t.work_order_id = ?
      ORDER BY t.tx_date DESC, t.id DESC
    `).all(woId);
    return { items };
  });

  route('POST', '/api/work-orders/:id/materials', { action: 'warehouse.issue' }, async (ctx) => {
    const woId = util.toInt(ctx.params.id);
    const body = await ctx.json();
    return recordTransaction({
      itemId: body.itemId,
      txType: body.txType === 'return' ? 'return' : 'issue',
      qty: body.qty,
      txDate: body.txDate,
      workOrderId: woId,
      reference: body.reference || '',
      notes: body.notes || '',
      user: ctx.user,
    });
  });

  // ---------- تنفيذ سريع متعدد المواد (صرف / وارد / مرتجع) لأمر عمل + آيدي العامل ----------
  route('POST', '/api/warehouse/quick-issue', { action: 'warehouse.issue' }, async (ctx) => {
    const body = await ctx.json();
    const txType = ['issue', 'receipt', 'return'].includes(body.txType) ? body.txType : 'issue';
    if (txType === 'receipt' && !ctx.user.role.match(/^(admin|store_manager)$/) && !require('../permissions').can(ctx.user, 'warehouse.manage')) {
      throw util.forbidden('إضافة الوارد من صلاحيات رئيس المستودع أو مدير النظام.');
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (!rawItems.length) {
      throw util.badRequest('أضف مادة واحدة على الأقل.');
    }

    const woInput = String(body.workOrderNumber || '').trim();
    const workerId = String(body.workerId || '').trim().slice(0, 80);
    const extraNotes = String(body.notes || '').trim().slice(0, 300);
    const dateStr = util.isDateStr(body.txDate) ? body.txDate : util.todayKey();
    const monthKey = dateStr.slice(0, 7);

    let wo = null;
    if (body.workOrderId) {
      wo = await db.prepare('SELECT id, wo_number FROM work_orders WHERE id = ?').get(util.toInt(body.workOrderId));
    }
    if (!wo && woInput) {
      const cleanWo = woInput.replace(/^WO\s*#?\s*/i, '').trim();
      wo = await db.prepare('SELECT id, wo_number FROM work_orders WHERE wo_number = ? OR wo_number = ? LIMIT 1').get(woInput, cleanWo);
    }

    const merged = new Map();
    for (const r of rawItems) {
      const itemId = util.toInt(r.itemId);
      const qty = numVal(r.qty, NaN);
      if (!itemId || !Number.isFinite(qty) || qty <= 0) {
        throw util.badRequest('تأكد من صحة الكمية لكل مادة (يجب أن تكون أكبر من صفر).');
      }
      merged.set(itemId, Math.round(((merged.get(itemId) || 0) + qty) * 10000) / 10000);
    }

    const entries = [];
    for (const [itemId, qty] of merged.entries()) {
      const item = await db.prepare('SELECT * FROM warehouse_items WHERE id = ? AND active = 1').get(itemId);
      if (!item) throw util.notFound(`الصنف غير موجود (ID: ${itemId}).`);
      if (txType === 'issue' && Number(item.on_hand) < qty) {
        throw util.badRequest(`الكمية المتاحة من "${item.description}" غير كافية (المتبقي: ${item.on_hand} ${item.unit}).`);
      }
      entries.push({ item, qty });
    }

    const refParts = [];
    if (wo) refParts.push(`WO #${wo.wo_number}`);
    else if (woInput) refParts.push(woInput);
    if (workerId) refParts.push(`ID: ${workerId}`);
    const reference = refParts.join(' | ').slice(0, 120) || null;

    const noteParts = [];
    if (workerId) noteParts.push(`آيدي العامل: ${workerId}`);
    if (extraNotes) noteParts.push(extraNotes);
    const notes = noteParts.join(' — ').slice(0, 500) || null;

    const typeAr = { issue: 'صرف مواد من المستودع', receipt: 'إضافة وارد للمستودع', return: 'إرجاع مواد للمستودع' }[txType];
    const now = Date.now();
    await tx(async () => {
      for (const { item, qty } of entries) {
        await db.prepare(`
          INSERT INTO warehouse_transactions
            (item_id, tx_type, qty, tx_date, month_key, work_order_id, reference, notes, created_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(item.id, txType, qty, dateStr, monthKey, wo ? wo.id : null, reference, notes, ctx.user.username, now);
        await applyStockDelta(item.id, txType, qty);
      }

      if (wo) {
        const listText = entries.map(({ item, qty }) => `${item.description} (${qty} ${item.unit})`).join('، ');
        await db.prepare(`
          INSERT INTO wo_history (work_order_id, user_id, username, action, message, changes_json, created_at)
          VALUES (?, ?, ?, 'note', ?, ?, ?)
        `).run(
          wo.id,
          ctx.user.id,
          ctx.user.username,
          `${typeAr}${workerId ? ` [آيدي العامل: ${workerId}]` : ''}: ${listText}`,
          null,
          now
        );
      }
    });

    await audit(
      ctx.user,
      typeAr,
      'warehouse_item',
      null,
      `${reference || 'بدون مرجع'} — ${entries.length} مادة`
    );

    return {
      ok: true,
      txType,
      count: entries.length,
      workOrder: wo ? { id: wo.id, wo_number: wo.wo_number } : null,
      reference,
    };
  });
};
