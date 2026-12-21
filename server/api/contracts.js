'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { db } = require('../../db');
const util = require('../util');
const constants = require('../constants');
const { audit } = require('../audit');
const { invalidateData } = require('../cache');

function expiryInfo(row) {
  if (row.status === 'archived') return 'archived';
  if (row.status === 'draft') return 'draft';
  if (!row.end_date) return 'active';
  const today = util.todayKey();
  if (row.end_date < today) return 'expired';
  const days = Math.round((Date.parse(row.end_date) - Date.parse(today)) / 86400000);
  if (days <= config.CONTRACT_WARN_DAYS) return 'expiring';
  return 'active';
}

async function getContract(id) {
  const row = (await db.prepare('SELECT * FROM contracts WHERE id = ?').get(util.toInt(id)));
  if (!row) throw util.notFound('العقد غير موجود.');
  return row;
}

async function validatePayload(body, existing) {
  const contractorId = body.contractorId !== undefined ? util.toInt(body.contractorId) : (existing ? existing.contractor_id : null);
  if (!contractorId) throw util.badRequest('يجب اختيار المقاول.');
  const contractor = (await db.prepare('SELECT id FROM contractors WHERE id = ?').get(contractorId));
  if (!contractor) throw util.badRequest('المقاول المحدد غير موجود.');

  const number = body.number !== undefined ? util.requireStr(body.number, 'رقم العقد', 100) : (existing ? existing.number : null);
  if (!number) throw util.badRequest('رقم العقد مطلوب.');
  const title = body.title !== undefined ? util.requireStr(body.title, 'اسم العقد', 300) : (existing ? existing.title : null);
  if (!title) throw util.badRequest('اسم العقد مطلوب.');

  const startDate = body.startDate !== undefined ? (body.startDate || null) : (existing ? existing.start_date : null);
  const endDate = body.endDate !== undefined ? (body.endDate || null) : (existing ? existing.end_date : null);
  if (startDate && !util.isDateStr(startDate)) throw util.badRequest('تاريخ بداية العقد غير صحيح.');
  if (endDate && !util.isDateStr(endDate)) throw util.badRequest('تاريخ نهاية العقد غير صحيح.');
  if (startDate && endDate && startDate > endDate) throw util.badRequest('تاريخ البداية يجب أن يسبق تاريخ النهاية.');

  let value = existing ? existing.value : null;
  if (body.value !== undefined) {
    if (body.value === null || body.value === '') value = null;
    else {
      const n = Number(body.value);
      if (!Number.isFinite(n) || n < 0) throw util.badRequest('قيمة العقد غير صحيحة.');
      value = n;
    }
  }

  return {
    contractor_id: contractorId,
    number,
    title,
    start_date: startDate,
    end_date: endDate,
    value,
    scope: body.scope !== undefined ? util.optStr(body.scope, 5000) : (existing ? existing.scope : null),
    status: body.status !== undefined
      ? util.oneOf(body.status, constants.CONTRACT_STATUS_KEYS, 'حالة العقد')
      : (existing ? existing.status : 'active'),
    notes: body.notes !== undefined ? util.optStr(body.notes, 5000) : (existing ? existing.notes : null),
  };
}

module.exports = (route) => {
  route('GET', '/api/contracts', {}, async (ctx) => {
    const q = ctx.query;
    const page = Math.max(1, util.toInt(q.page, 1));
    const size = util.clamp(util.toInt(q.size, 25), 1, 100);
    const today = util.todayKey();

    const where = [];
    const params = [];
    if (q.status && q.status !== 'all') {
      where.push('c.status = ?');
      params.push(q.status);
    } else if (!q.status) {
      where.push(`c.status <> 'archived'`);
    }
    if (q.contractorId) { where.push('c.contractor_id = ?'); params.push(util.toInt(q.contractorId)); }
    if (q.expiring === '1') {
      where.push(`c.status = 'active' AND c.end_date IS NOT NULL AND c.end_date >= ? AND c.end_date <= ?`);
      params.push(today, util.todayKey(config.CONTRACT_WARN_DAYS));
    }
    const text = util.cleanStr(q.q, 100);
    if (text) {
      const like = util.safeLike(text);
      where.push(`(c.number LIKE ? ESCAPE '\\' OR c.title LIKE ? ESCAPE '\\' OR ctr.name LIKE ? ESCAPE '\\'
                  OR c.scope LIKE ? ESCAPE '\\')`);
      params.push(like, like, like, like);
    }
    const whereSql = where.length ? where.join(' AND ') : '1=1';

    const total = ((await db.prepare(`SELECT COUNT(*) AS c FROM contracts c JOIN contractors ctr ON ctr.id = c.contractor_id WHERE ${whereSql}`)
      .get(...params)).c);

    const items = ((await db.prepare(`
      SELECT c.*, ctr.name AS contractor_name, ctr.company AS contractor_company,
        (SELECT COUNT(*) FROM work_orders w WHERE w.contract_id = c.id AND w.archived = 0) AS orders_count,
        CAST(julianday(c.end_date) - julianday(?) AS INTEGER) AS days_left
      FROM contracts c JOIN contractors ctr ON ctr.id = c.contractor_id
      WHERE ${whereSql}
      ORDER BY
        CASE WHEN c.status = 'active' AND c.end_date IS NOT NULL AND c.end_date >= ? THEN 0 ELSE 1 END,
        c.end_date ASC, c.id DESC
      LIMIT ? OFFSET ?
    `).all(today, ...params, today, size, (page - 1) * size)).map((r) => ({ ...r, expiry: expiryInfo(r) })));

    const counts = { all: 0, active: 0, draft: 0, archived: 0, expiring: 0 };
    for (const r of (await db.prepare('SELECT status, COUNT(*) AS c FROM contracts GROUP BY status').all())) {
      counts[r.status] = r.c;
      if (r.status !== 'archived') counts.all += r.c;
    }
    counts.expiring = ((await db.prepare(`SELECT COUNT(*) AS c FROM contracts
      WHERE status = 'active' AND end_date IS NOT NULL AND end_date >= ? AND end_date <= ?`)
      .get(today, util.todayKey(config.CONTRACT_WARN_DAYS))).c);

    return { items, total, page, size, pages: Math.max(1, Math.ceil(total / size)), counts };
  });

  route('GET', '/api/contracts/:id', {}, async (ctx) => {
    const contract = await getContract(ctx.params.id);
    const contractor = (await db.prepare('SELECT * FROM contractors WHERE id = ?').get(contract.contractor_id));
    const today = util.todayKey();
    const full = {
      ...contract,
      contractor_name: contractor ? contractor.name : '',
      days_left: contract.end_date ? Math.round((Date.parse(contract.end_date) - Date.parse(today)) / 86400000) : null,
      expiry: expiryInfo(contract),
    };

    const workOrders = (await db.prepare(`
      SELECT id, wo_number, site_id, department, department_en, description, description_en, status, priority, created_at, due_date
      FROM work_orders WHERE contract_id = ? AND archived = 0 ORDER BY created_at DESC LIMIT 50
    `).all(contract.id));

    const visits = (await db.prepare(`
      SELECT v.*, w.wo_number FROM visits v LEFT JOIN work_orders w ON w.id = v.work_order_id
      WHERE v.contractor_id = ?
        ${contract.start_date ? 'AND v.visit_date >= ?' : ''}
        ${contract.end_date ? 'AND v.visit_date <= ?' : ''}
      ORDER BY v.visit_date DESC LIMIT 50
    `).all(contractor.id, ...(contract.start_date ? [contract.start_date] : []), ...(contract.end_date ? [contract.end_date] : [])));

    const attachments = (await db.prepare(`
      SELECT id, original_name, mime, size, uploaded_by, created_at FROM attachments
      WHERE entity_type = 'contract' AND entity_id = ? ORDER BY created_at DESC
    `).all(contract.id));

    return { contract: full, contractor, workOrders, visits, attachments };
  });

  route('POST', '/api/contracts', { action: 'contract.manage' }, async (ctx) => {
    const body = await ctx.json();
    const data = await validatePayload(body);
    const dup = (await db.prepare('SELECT id FROM contracts WHERE number = ? COLLATE NOCASE').get(data.number));
    if (dup) throw util.conflict(`رقم العقد «${data.number}» مستخدم مسبقاً.`);

    const now = Date.now();
    const info = (await db.prepare(`
      INSERT INTO contracts (contractor_id, number, title, start_date, end_date, value, scope, status, notes,
        created_at, updated_at, created_by, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(data.contractor_id, data.number, data.title, data.start_date, data.end_date, data.value,
      data.scope, data.status, data.notes, now, now, ctx.user.username, ctx.user.username));

    const id = Number(info.lastInsertRowid);
    await audit(ctx.user, 'إضافة عقد', 'contract', id, `${data.number} — ${data.title}`, ctx.ip);
    invalidateData();
    return { contract: await getContract(id), message: 'تم إضافة العقد.' };
  });

  route('PATCH', '/api/contracts/:id', { action: 'contract.manage' }, async (ctx) => {
    const existing = await getContract(ctx.params.id);
    const body = await ctx.json();
    const data = await validatePayload(body, existing);
    const dup = (await db.prepare('SELECT id FROM contracts WHERE number = ? COLLATE NOCASE AND id <> ?').get(data.number, existing.id));
    if (dup) throw util.conflict(`رقم العقد «${data.number}» مستخدم مسبقاً.`);

    (await db.prepare(`
      UPDATE contracts SET contractor_id = ?, number = ?, title = ?, start_date = ?, end_date = ?, value = ?,
        scope = ?, status = ?, notes = ?, updated_at = ?, updated_by = ? WHERE id = ?
    `).run(data.contractor_id, data.number, data.title, data.start_date, data.end_date, data.value,
      data.scope, data.status, data.notes, Date.now(), ctx.user.username, existing.id));

    await audit(ctx.user, 'تعديل عقد', 'contract', existing.id, data.number, ctx.ip);
    invalidateData();
    return { contract: await getContract(existing.id), message: 'تم حفظ العقد.' };
  });

  route('DELETE', '/api/contracts/:id', { action: 'contract.manage' }, async (ctx) => {
    const contract = await getContract(ctx.params.id);
    const linked = ((await db.prepare('SELECT COUNT(*) AS c FROM work_orders WHERE contract_id = ?').get(contract.id)).c);
    if (linked) throw util.conflict('لا يمكن حذف عقد مرتبط بأوامر عمل. يمكنك أرشفته بدلاً من ذلك.');

    const files = (await db.prepare(`SELECT stored_name FROM attachments WHERE entity_type = 'contract' AND entity_id = ?`).all(contract.id));
    (await db.prepare('DELETE FROM contracts WHERE id = ?').run(contract.id));
    for (const f of files) {
      try { fs.unlinkSync(path.join(config.UPLOADS_DIR, f.stored_name)); } catch (_) { /* ignore */ }
    }
    await audit(ctx.user, 'حذف عقد', 'contract', contract.id, contract.number, ctx.ip);
    invalidateData();
    return { success: true, message: 'تم حذف العقد.' };
  });
};
