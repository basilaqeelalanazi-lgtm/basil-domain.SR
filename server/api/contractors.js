'use strict';

const { db, tx } = require('../../db');
const util = require('../util');
const constants = require('../constants');
const sitesSvc = require('../sites');
const { audit } = require('../audit');
const { invalidateData } = require('../cache');

async function getContractor(id) {
  const row = (await db.prepare('SELECT * FROM contractors WHERE id = ?').get(util.toInt(id)));
  if (!row) throw util.notFound('المقاول غير موجود.');
  return row;
}

async function validatePayload(body, existing) {
  const name = body.name !== undefined
    ? util.requireStr(body.name, 'اسم المقاول', 200)
    : (existing ? existing.name : null);
  if (!name) throw util.badRequest('اسم المقاول مطلوب.');

  const status = body.status !== undefined
    ? util.oneOf(body.status, constants.CONTRACTOR_STATUS_KEYS, 'حالة المقاول')
    : (existing ? existing.status : 'active');

  let serviceSites = existing ? existing.service_sites : null;
  if (body.serviceSites !== undefined) {
    const raw = Array.isArray(body.serviceSites) ? body.serviceSites : String(body.serviceSites || '').split(',');
    const list = [...new Set(raw.map((s) => util.cleanStr(s, 20)).filter(Boolean))];
    const known = await sitesSvc.ids();
    if (list.some((s) => !known.includes(s))) throw util.badRequest('الموقع المحدد غير صحيح.');
    serviceSites = list.length ? `,${list.join(',')},` : null;
  }

  return {
    name,
    company: body.company !== undefined ? util.optStr(body.company, 200) : (existing ? existing.company : null),
    contact_person: body.contactPerson !== undefined ? util.optStr(body.contactPerson, 200) : (existing ? existing.contact_person : null),
    phone: body.phone !== undefined ? util.optStr(body.phone, 50) : (existing ? existing.phone : null),
    email: body.email !== undefined ? util.optStr(body.email, 150) : (existing ? existing.email : null),
    specialty: body.specialty !== undefined ? util.optStr(body.specialty, 150) : (existing ? existing.specialty : null),
    status,
    address: body.address !== undefined ? util.optStr(body.address, 300) : (existing ? existing.address : null),
    cr_number: body.crNumber !== undefined ? util.optStr(body.crNumber, 50) : (existing ? existing.cr_number : null),
    tax_number: body.taxNumber !== undefined ? util.optStr(body.taxNumber, 50) : (existing ? existing.tax_number : null),
    service_sites: serviceSites,
    notes: body.notes !== undefined ? util.optStr(body.notes, 3000) : (existing ? existing.notes : null),
  };
}

module.exports = (route) => {
  route('GET', '/api/contractors', { action: null }, async (ctx) => {
    const q = ctx.query;
    const page = Math.max(1, util.toInt(q.page, 1));
    const size = util.clamp(util.toInt(q.size, 25), 1, 100);

    const where = [];
    const params = [];
    if (q.status && q.status !== 'all') {
      where.push('c.status = ?');
      params.push(q.status);
    } else if (!q.status) {
      where.push(`c.status <> 'archived'`);
    }
    const text = util.cleanStr(q.q, 100);
    if (text) {
      const like = util.safeLike(text);
      where.push(`(c.name LIKE ? ESCAPE '\\' OR c.company LIKE ? ESCAPE '\\' OR c.contact_person LIKE ? ESCAPE '\\'
                  OR c.phone LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\' OR c.specialty LIKE ? ESCAPE '\\'
                  OR c.cr_number LIKE ? ESCAPE '\\')`);
      params.push(like, like, like, like, like, like, like);
    }
    const whereSql = where.length ? where.join(' AND ') : '1=1';

    const total = ((await db.prepare(`SELECT COUNT(*) AS c FROM contractors c WHERE ${whereSql}`).get(...params)).c);
    const items = (await db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM contracts ct WHERE ct.contractor_id = c.id AND ct.status = 'active') AS active_contracts,
        (SELECT COUNT(*) FROM contracts ct WHERE ct.contractor_id = c.id) AS contracts_count,
        (SELECT COUNT(*) FROM visits v WHERE v.contractor_id = c.id) AS visits_count,
        (SELECT COUNT(*) FROM work_orders w WHERE w.contractor_id = c.id AND w.status <> 'closed' AND w.archived = 0) AS open_orders,
        (SELECT MAX(v.visit_date) FROM visits v WHERE v.contractor_id = c.id) AS last_visit
      FROM contractors c WHERE ${whereSql}
      ORDER BY CASE c.status WHEN 'active' THEN 0 WHEN 'suspended' THEN 1 ELSE 2 END, c.name COLLATE NOCASE
      LIMIT ? OFFSET ?
    `).all(...params, size, (page - 1) * size));

    const statusCounts = { all: 0, active: 0, suspended: 0, archived: 0 };
    for (const r of (await db.prepare('SELECT status, COUNT(*) AS c FROM contractors GROUP BY status').all())) {
      statusCounts[r.status] = r.c;
      statusCounts.all += r.c;
    }

    const today = util.todayKey();
    const cc = await db.prepare(`
      SELECT COUNT(*) AS all_count,
        COALESCE(SUM(CASE WHEN status = 'active' AND (end_date IS NULL OR end_date >= ?) THEN 1 ELSE 0 END), 0) AS active_count,
        COALESCE(SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END), 0) AS archived_count,
        COALESCE(SUM(CASE WHEN end_date IS NOT NULL AND end_date < ? THEN 1 ELSE 0 END), 0) AS expired_count
      FROM contracts
    `).get(today, today);
    const contractCounts = {
      all: Number(cc.all_count) || 0,
      active: Number(cc.active_count) || 0,
      archived: Number(cc.archived_count) || 0,
      expired: Number(cc.expired_count) || 0,
    };

    return { items, total, page, size, pages: Math.max(1, Math.ceil(total / size)), counts: statusCounts, contractCounts };
  });

  route('GET', '/api/contractors/:id', {}, async (ctx) => {
    const contractor = await getContractor(ctx.params.id);

    const stats = {
      contracts: ((await db.prepare('SELECT COUNT(*) AS c FROM contracts WHERE contractor_id = ?').get(contractor.id)).c),
      activeContracts: ((await db.prepare(`SELECT COUNT(*) AS c FROM contracts WHERE contractor_id = ? AND status = 'active' AND (end_date IS NULL OR end_date >= ?)`).get(contractor.id, util.todayKey())).c),
      visits: ((await db.prepare('SELECT COUNT(*) AS c FROM visits WHERE contractor_id = ?').get(contractor.id)).c),
      orders: ((await db.prepare('SELECT COUNT(*) AS c FROM work_orders WHERE contractor_id = ?').get(contractor.id)).c),
      openOrders: ((await db.prepare(`SELECT COUNT(*) AS c FROM work_orders WHERE contractor_id = ? AND status <> 'closed' AND archived = 0`).get(contractor.id)).c),
      lastVisit: ((await db.prepare('SELECT MAX(visit_date) AS d FROM visits WHERE contractor_id = ?').get(contractor.id)).d),
      attachments: ((await db.prepare(`SELECT COUNT(*) AS c FROM attachments WHERE entity_type = 'contractor' AND entity_id = ?`).get(contractor.id)).c),
    };

    const contracts = ((await db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM attachments a WHERE a.entity_type = 'contract' AND a.entity_id = c.id) AS attachments_count
      FROM contracts c WHERE c.contractor_id = ? ORDER BY c.end_date DESC, c.id DESC
    `).all(contractor.id)).map((c) => ({
      ...c,
      days_left: c.end_date ? Math.round((Date.parse(c.end_date) - Date.parse(util.todayKey())) / 86400000) : null,
    })));

    const visits = (await db.prepare(`
      SELECT v.*, w.wo_number, ct.number AS contract_number
      FROM visits v
      LEFT JOIN work_orders w ON w.id = v.work_order_id
      LEFT JOIN contracts ct ON ct.id = v.contract_id
      WHERE v.contractor_id = ? ORDER BY v.visit_date DESC, v.id DESC LIMIT 20
    `).all(contractor.id));

    const workOrders = (await db.prepare(`
      SELECT id, wo_number, site_id, department, department_en, description, description_en, status, priority, created_at, due_date
      FROM work_orders WHERE contractor_id = ? AND archived = 0 ORDER BY created_at DESC LIMIT 20
    `).all(contractor.id));

    const attachments = (await db.prepare(`
      SELECT id, original_name, mime, size, uploaded_by, created_at FROM attachments
      WHERE entity_type = 'contractor' AND entity_id = ? ORDER BY created_at DESC
    `).all(contractor.id));

    return { contractor, stats, contracts, visits, workOrders, attachments };
  });

  route('GET', '/api/contractors/:id/activity', { action: 'activity.view' }, async (ctx) => {
    const contractor = await getContractor(ctx.params.id);
    const size = util.clamp(util.toInt(ctx.query.size, 50), 1, 200);
    const items = await db.prepare(`
      SELECT * FROM audit_log
      WHERE (entity_type = 'contractor' AND entity_id = ?)
         OR (entity_type = 'contract' AND entity_id IN (SELECT CAST(id AS TEXT) FROM contracts WHERE contractor_id = ?))
         OR (entity_type = 'visit' AND entity_id IN (SELECT CAST(id AS TEXT) FROM visits WHERE contractor_id = ?))
         OR (entity_type = 'visit_plan' AND entity_id IN (SELECT CAST(id AS TEXT) FROM visit_plans WHERE contractor_id = ?))
      ORDER BY at DESC, id DESC LIMIT ?
    `).all(String(contractor.id), contractor.id, contractor.id, contractor.id, size);
    return { items };
  });

  route('POST', '/api/contractors', { action: 'contractor.manage' }, async (ctx) => {
    const body = await ctx.json();
    const data = await validatePayload(body);
    const now = Date.now();
    const info = (await db.prepare(`
      INSERT INTO contractors (name, company, contact_person, phone, email, specialty, status, address,
        cr_number, tax_number, service_sites, notes, created_at, updated_at, created_by, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(data.name, data.company, data.contact_person, data.phone, data.email, data.specialty, data.status,
      data.address, data.cr_number, data.tax_number, data.service_sites, data.notes, now, now,
      ctx.user.username, ctx.user.username));

    const id = Number(info.lastInsertRowid);
    await audit(ctx.user, 'إضافة مقاول', 'contractor', id, data.name, ctx.ip);
    invalidateData();
    return { contractor: await getContractor(id), message: 'تم إضافة المقاول.' };
  });

  route('PATCH', '/api/contractors/:id', { action: 'contractor.manage' }, async (ctx) => {
    const existing = await getContractor(ctx.params.id);
    const body = await ctx.json();
    const data = await validatePayload(body, existing);
    (await db.prepare(`
      UPDATE contractors SET name = ?, company = ?, contact_person = ?, phone = ?, email = ?, specialty = ?,
        status = ?, address = ?, cr_number = ?, tax_number = ?, service_sites = ?, notes = ?,
        updated_at = ?, updated_by = ? WHERE id = ?
    `).run(data.name, data.company, data.contact_person, data.phone, data.email, data.specialty, data.status,
      data.address, data.cr_number, data.tax_number, data.service_sites, data.notes,
      Date.now(), ctx.user.username, existing.id));

    await audit(ctx.user, 'تعديل مقاول', 'contractor', existing.id, data.name, ctx.ip);
    invalidateData();
    return { contractor: await getContractor(existing.id), message: 'تم حفظ بيانات المقاول.' };
  });

  route('DELETE', '/api/contractors/:id', { action: 'contractor.manage' }, async (ctx) => {
    const contractor = await getContractor(ctx.params.id);
    const contracts = ((await db.prepare('SELECT COUNT(*) AS c FROM contracts WHERE contractor_id = ?').get(contractor.id)).c);
    const visits = ((await db.prepare('SELECT COUNT(*) AS c FROM visits WHERE contractor_id = ?').get(contractor.id)).c);
    const orders = ((await db.prepare('SELECT COUNT(*) AS c FROM work_orders WHERE contractor_id = ?').get(contractor.id)).c);
    if (contracts || visits || orders) {
      throw util.conflict('لا يمكن حذف مقاول مرتبط بعقود أو زيارات أو أوامر عمل. يمكنك أرشفته بدلاً من ذلك.');
    }
    const files = (await db.prepare(`SELECT stored_name FROM attachments WHERE entity_type = 'contractor' AND entity_id = ?`).all(contractor.id));
    (await db.prepare('DELETE FROM contractors WHERE id = ?').run(contractor.id));
    const fs = require('node:fs');
    const path = require('node:path');
    const config = require('../config');
    for (const f of files) {
      try { fs.unlinkSync(path.join(config.UPLOADS_DIR, f.stored_name)); } catch (_) { /* ignore */ }
    }
    await audit(ctx.user, 'حذف مقاول', 'contractor', contractor.id, contractor.name, ctx.ip);
    invalidateData();
    return { success: true, message: 'تم حذف المقاول.' };
  });
};
