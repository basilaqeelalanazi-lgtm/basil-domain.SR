'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { db, tx } = require('../../db');
const util = require('../util');
const perms = require('../permissions');
const constants = require('../constants');
const sitesSvc = require('../sites');
const { audit } = require('../audit');
const { cache, invalidateData } = require('../cache');
const translation = require('../translate');
const departments = require('../departments');

const ARABIC_TEXT = /[\u0600-\u06FF]/;

// تعبئة الترجمة الإنجليزية تلقائياً في الخلفية حتى يظهر الواجهة الإنجليزية كاملة.
async function fillEnglishText(column, id, text, existingEn) {
  if (process.env.NODE_ENV === 'test') return;
  if (existingEn || !ARABIC_TEXT.test(String(text || ''))) return;
  try {
    const result = await translation.translate(text, { from: 'ar', to: 'en' });
    if (!result || !result.text) return;
    (await db.prepare(`UPDATE work_orders SET ${column} = ? WHERE id = ?`).run(result.text, id));
    invalidateData();
  } catch {
    // الترجمة اختيارية: الواجهة الإنجليزية تترجم عند العرض إن غاب الحقل.
  }
}

const FIELD_LABELS = {
  wo_number: 'رقم أمر العمل',
  site_id: 'الموقع',
  department: 'القسم',
  location: 'الموقع/التحويلة',
  office: 'المكتب/الوحدة',
  description: 'وصف المشكلة',
  description_en: 'الوصف (إنجليزي)',
  priority: 'الأولوية',
  contractor_id: 'المقاول',
  contract_id: 'العقد',
  due_date: 'تاريخ الاستحقاق',
  status: 'الحالة',
};

let ftsSupported = null;
async function ftsAvailable(ftsQuery) {
  if (ftsSupported === null) {
    try {
      (await db.prepare('SELECT rowid FROM work_orders_fts WHERE work_orders_fts MATCH ? LIMIT 1').get('test*'));
      ftsSupported = true;
    } catch (_) {
      ftsSupported = false;
    }
  }
  if (!ftsSupported) return false;
  try {
    (await db.prepare('SELECT rowid FROM work_orders_fts WHERE work_orders_fts MATCH ? LIMIT 1').get(ftsQuery));
    return true;
  } catch (_) {
    return false;
  }
}

function siteClause(user, alias = 'w') {
  const sites = perms.allowedSites(user);
  if (sites === null) return { sql: '', params: [] };
  if (!sites.length) return { sql: ' AND 0', params: [] };
  return { sql: ` AND ${alias}.site_id IN (${sites.map(() => '?').join(',')})`, params: sites };
}

async function departmentClause(value) {
  const wanted = new Set(departments.canonicalDepartmentList(value));
  if (!wanted.size) return null;
  let variants = cache.get('dept-variants:');
  if (!variants) {
    try {
      const rows = (await db.prepare("SELECT DISTINCT department AS value FROM work_orders WHERE department IS NOT NULL AND department <> ''").all());
      variants = rows.map((r) => r.value);
      cache.set('dept-variants:', variants, 60 * 1000);
    } catch (_) {
      variants = [];
    }
  }
  // A legacy row can hold a comma-joined list of departments, so match any canonical part.
  const rawList = [...new Set(variants.filter((v) => departments.canonicalDepartmentList(v).some((c) => wanted.has(c))))];
  if (!rawList.length) rawList.push(...wanted);
  return { sql: `w.department IN (${rawList.map(() => '?').join(',')})`, params: rawList };
}

async function getWo(id, user) {
  const row = (await db.prepare('SELECT * FROM work_orders WHERE id = ?').get(util.toInt(id)));
  if (!row) throw util.notFound('أمر العمل غير موجود.');
  if (!perms.canSite(user, row.site_id)) throw util.forbidden('ليست لديك صلاحية الوصول لهذا الموقع.');
  return row;
}

async function buildStatusCounts(user, filters) {
  const where = ['w.archived = 0'];
  const params = [];
  const site = siteClause(user);
  if (site.sql) { where.push(site.sql.replace(' AND ', '')); params.push(...site.params); }
  if (filters.site) { where.push('w.site_id = ?'); params.push(filters.site); }
  if (filters.department) {
    const dept = await departmentClause(filters.department);
    if (dept) { where.push(dept.sql); params.push(...dept.params); }
  }
  if (filters.contractorId) { where.push('w.contractor_id = ?'); params.push(filters.contractorId); }
  if (filters.contractId) { where.push('w.contract_id = ?'); params.push(filters.contractId); }
  if (filters.fromMs) { where.push('w.created_at >= ?'); params.push(filters.fromMs); }
  if (filters.toMs) { where.push('w.created_at <= ?'); params.push(filters.toMs); }

  const rows = (await db.prepare(`SELECT w.status, COUNT(*) AS c FROM work_orders w WHERE ${where.join(' AND ')} GROUP BY w.status`).all(...params));
  const counts = Object.fromEntries(constants.STATUS_KEYS.map((k) => [k, 0]));
  let total = 0;
  let closed = 0;
  for (const r of rows) {
    counts[r.status] = r.c;
    total += r.c;
    if (r.status === 'closed') closed += r.c;
  }
  return { ...counts, total, active: total - closed, closedTotal: closed };
}

async function buildListWhere(user, q) {
  const where = [];
  const params = [];

  if (q.archived === '1') where.push('w.archived = 1');
  else where.push('w.archived = 0');

  const site = siteClause(user);
  if (site.sql) { where.push(site.sql.replace(' AND ', '')); params.push(...site.params); }

  if (q.site) { where.push('w.site_id = ?'); params.push(q.site); }
  if (q.department) {
    const dept = await departmentClause(q.department);
    if (dept) { where.push(dept.sql); params.push(...dept.params); }
  }
  if (q.contractorId) { where.push('w.contractor_id = ?'); params.push(util.toInt(q.contractorId)); }
  if (q.contractId) { where.push('w.contract_id = ?'); params.push(util.toInt(q.contractId)); }
  if (q.priority) { where.push('w.priority = ?'); params.push(q.priority); }

  const from = util.isDateStr(q.from) ? q.from : null;
  const to = util.isDateStr(q.to) ? q.to : null;
  if (from) { where.push('w.created_at >= ?'); params.push(Date.parse(from + 'T00:00:00+03:00')); }
  if (to) { where.push('w.created_at <= ?'); params.push(Date.parse(to + 'T23:59:59+03:00')); }

  if (q.overdue === '1') {
    const today = util.todayKey();
    where.push(`w.status <> 'closed' AND ((w.due_date IS NOT NULL AND w.due_date < ?) OR (w.due_date IS NULL AND w.created_at < ?))`);
    params.push(today, Date.now() - config.SLA_DAYS * 86400000);
  } else if (q.status === 'active' || !q.status) {
    where.push(`w.status <> 'closed'`);
  } else if (q.status !== 'all') {
    const list = String(q.status).split(',').map((s) => s.trim()).filter((s) => constants.STATUS_KEYS.includes(s));
    if (list.length) {
      where.push(`w.status IN (${list.map(() => '?').join(',')})`);
      params.push(...list);
    }
  }

  const text = util.cleanStr(q.q, 200);
  if (text) {
    const like = util.safeLike(text);
    const tokens = text.split(/\s+/).filter(Boolean).slice(0, 6);
    const ftsQuery = tokens.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' AND ');
    if (await ftsAvailable(ftsQuery)) {
      const parts = [`w.id IN (SELECT rowid FROM work_orders_fts WHERE work_orders_fts MATCH ?)`];
      params.push(ftsQuery);
      if (/^\d+$/.test(text)) {
        parts.push('w.wo_number = ?');
        params.push(text);
      }
      parts.push(`w.wo_number LIKE ? ESCAPE '\\'`, `c.name LIKE ? ESCAPE '\\'`);
      params.push(like, like);
      where.push(`(${parts.join(' OR ')})`);
    } else {
      where.push(`(w.wo_number LIKE ? ESCAPE '\\' OR w.description LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')`);
      params.push(like, like, like);
    }
  }

  return { sql: where.join(' AND '), params, hasContractorJoin: true };
}

function orderClause(sort) {
  switch (sort) {
    case 'created_asc': return 'w.created_at ASC';
    case 'updated_desc': return 'w.updated_at DESC';
    case 'number_asc': return 'CAST(w.wo_number AS INTEGER) ASC, w.wo_number ASC';
    case 'number_desc': return 'CAST(w.wo_number AS INTEGER) DESC, w.wo_number DESC';
    case 'priority':
      return `CASE w.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, w.created_at DESC`;
    case 'due_asc': return 'w.due_date ASC NULLS LAST';
    default: return 'w.created_at DESC, w.id DESC';
  }
}

const SELECT_ROW = `
  SELECT w.*, s.name_ar AS site_name,
         c.name AS contractor_name, c.company AS contractor_company,
         ct.number AS contract_number,
         (SELECT COUNT(*) FROM visits v WHERE v.work_order_id = w.id) AS visits_count,
         (SELECT COUNT(*) FROM attachments a WHERE a.entity_type = 'work_order' AND a.entity_id = w.id) AS attachments_count,
         (SELECT COUNT(*) FROM notes n WHERE n.work_order_id = w.id) AS notes_count
  FROM work_orders w
  LEFT JOIN sites s ON s.id = w.site_id
  LEFT JOIN contractors c ON c.id = w.contractor_id
  LEFT JOIN contracts ct ON ct.id = w.contract_id
`;

function decorate(row) {
  if (!row) return row;
  const now = Date.now();
  const late = row.due_date
    ? row.due_date < util.todayKey()
    : row.created_at < now - config.SLA_DAYS * 86400000;
  return { ...row, is_overdue: row.status !== 'closed' && !row.archived && late ? 1 : 0 };
}

async function writeHistory(woId, user, action, details, changes) {
  (await db.prepare(`INSERT INTO wo_history (work_order_id, action, details, changes, username, name, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(woId, action, details || null, changes ? JSON.stringify(changes) : null,
      user.username, user.name, Date.now()));
}

async function validateRefs(contractorId, contractId) {
  let contractor = null;
  let contract = null;
  if (contractorId) {
    contractor = (await db.prepare('SELECT * FROM contractors WHERE id = ?').get(util.toInt(contractorId)));
    if (!contractor) throw util.badRequest('المقاول المحدد غير موجود.');
  }
  if (contractId) {
    contract = (await db.prepare('SELECT * FROM contracts WHERE id = ?').get(util.toInt(contractId)));
    if (!contract) throw util.badRequest('العقد المحدد غير موجود.');
    if (contractor && contract.contractor_id !== contractor.id) {
      throw util.badRequest('العقد لا ينتمي للمقاول المحدد.');
    }
    if (!contractor) contractor = { id: contract.contractor_id };
  }
  return { contractor, contract };
}

async function applyStatus(wo, status, user) {
  if (!constants.STATUS_KEYS.includes(status)) throw util.badRequest('حالة أمر العمل غير صحيحة.');
  if (status === 'closed' && !perms.canCloseWo(user)) {
    throw util.forbidden('ليست لديك صلاحية إغلاق أوامر العمل.');
  }
  if (wo.status === 'closed' && status !== 'closed' && !perms.canReopenWo(user)) {
    throw util.forbidden('ليست لديك صلاحية إعادة فتح أوامر العمل.');
  }
  if (status === wo.status) return false;

  const now = Date.now();
  const closedAt = status === 'closed' ? (wo.closed_at || now) : null;
  (await db.prepare('UPDATE work_orders SET status = ?, closed_at = ?, updated_at = ?, updated_by = ? WHERE id = ?')
    .run(status, closedAt, now, user.username, wo.id));

  const statusAr = constants.STATUSES.find((s) => s.key === status)?.ar || status;
  await writeHistory(wo.id, user, 'status', `تغيير الحالة إلى «${statusAr}»`, [{ field: 'status', from: wo.status, to: status }]);
  await audit(user, 'تغيير حالة أمر عمل', 'work_order', wo.id, `${wo.wo_number}: ${wo.status} → ${status}`);
  return true;
}

module.exports = (route) => {
  route('GET', '/api/work-orders', {}, async (ctx) => {
    const user = ctx.user;
    const q = ctx.query;
    const page = Math.max(1, util.toInt(q.page, 1));
    const size = util.clamp(util.toInt(q.size, 25), 1, 100);
    const filters = {
      site: q.site || '',
      department: q.department || '',
      contractorId: q.contractorId ? util.toInt(q.contractorId) : null,
      contractId: q.contractId ? util.toInt(q.contractId) : null,
      fromMs: util.isDateStr(q.from) ? Date.parse(q.from + 'T00:00:00+03:00') : null,
      toMs: util.isDateStr(q.to) ? Date.parse(q.to + 'T23:59:59+03:00') : null,
    };

    const where = await buildListWhere(user, q);
    const total = ((await db.prepare(`
      SELECT COUNT(*) AS c FROM work_orders w
      LEFT JOIN contractors c ON c.id = w.contractor_id
      WHERE ${where.sql}
    `).get(...where.params)).c);

    const rows = ((await db.prepare(`
      ${SELECT_ROW} WHERE ${where.sql}
      ORDER BY ${orderClause(q.sort)}
      LIMIT ? OFFSET ?
    `).all(...where.params, size, (page - 1) * size)).map(decorate));

    const scopeKey = `${user.role}:${(user.allowedSites || []).join(',')}`;
    const countsKey = `counts:${scopeKey}:${JSON.stringify(filters)}`;
    const statusCounts = await cache.wrap(countsKey, 15 * 1000, () => buildStatusCounts(user, filters));

    const archSite = siteClause(user);
    const archivedCount = await cache.wrap(`counts:arch:${scopeKey}`, 30 * 1000, async () =>
      (await db.prepare(`SELECT COUNT(*) AS c FROM work_orders w WHERE w.archived = 1${archSite.sql}`)
        .get(...archSite.params)).c);

    return {
      items: rows,
      total,
      page,
      size,
      pages: Math.max(1, Math.ceil(total / size)),
      statusCounts,
      archivedCount,
      filters: { ...q, page, size },
    };
  });

  route('GET', '/api/work-orders/next-number', {}, async (ctx) => {
    const site = ctx.query.site || (ctx.user.allowedSites[0] || 'Eye');
    if (!perms.canSite(ctx.user, site)) throw util.forbidden();
    const row = (await db.prepare(`
      SELECT MAX(CAST(wo_number AS INTEGER)) AS m FROM work_orders
      WHERE site_id = ? AND wo_number GLOB '[0-9]*'
    `).get(site));
    const next = (row && row.m) ? row.m + 1 : 1001;
    return { next: String(next) };
  });

  route('GET', '/api/work-orders/export', { action: 'export' }, async (ctx) => {
    const q = ctx.query;
    const where = await buildListWhere(ctx.user, { ...q, status: q.status || 'all', archived: q.archived || '0' });
    const rows = (await db.prepare(`
      ${SELECT_ROW} WHERE ${where.sql} ORDER BY ${orderClause(q.sort)} LIMIT 20000
    `).all(...where.params));

    const headers = ['رقم أمر العمل', 'الموقع', 'القسم', 'الموقع/التحويلة', 'المكتب/الوحدة', 'وصف المشكلة',
      'الحالة', 'الأولوية', 'المقاول', 'العقد', 'تاريخ الإنشاء', 'تاريخ الاستحقاق', 'تاريخ الإغلاق'];
    const statusAr = (k) => constants.STATUSES.find((s) => s.key === k)?.ar || k;
    const prioAr = (k) => constants.PRIORITIES.find((p) => p.key === k)?.ar || k;
    const csv = util.toCsv(headers, rows.map((r) => [
      r.wo_number, r.site_name, departments.canonicalDepartment(r.department) || r.department, r.location, r.office, r.description,
      statusAr(r.status), prioAr(r.priority), r.contractor_name || '', r.contract_number || '',
      new Date(r.created_at).toISOString().slice(0, 10), r.due_date || '',
      r.closed_at ? new Date(r.closed_at).toISOString().slice(0, 10) : '',
    ]));

    ctx.res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="work-orders-${util.todayKey()}.csv"`,
      'Content-Length': Buffer.byteLength(csv),
      'Cache-Control': 'no-store',
    });
    ctx.res.end(csv);
    await audit(ctx.user, 'تصدير أوامر العمل', 'work_order', null, `${rows.length} سجل`, ctx.ip);
  });

  route('GET', '/api/work-orders/:id', {}, async (ctx) => {
    const wo = await getWo(ctx.params.id, ctx.user);
    const detail = decorate((await db.prepare(`${SELECT_ROW} WHERE w.id = ?`).get(wo.id)));

    const history = (await db.prepare(`
      SELECT * FROM wo_history WHERE work_order_id = ? ORDER BY created_at DESC, id DESC LIMIT 200
    `).all(wo.id));

    const notes = (await db.prepare(`
      SELECT * FROM notes WHERE work_order_id = ? ORDER BY created_at DESC, id DESC LIMIT 200
    `).all(wo.id));

    const attachments = (await db.prepare(`
      SELECT id, original_name, mime, size, uploaded_by, created_at, category FROM attachments
      WHERE entity_type = 'work_order' AND entity_id = ?
      ORDER BY created_at DESC
    `).all(wo.id));

    const visits = (await db.prepare(`
      SELECT v.*, c.name AS contractor_name
      FROM visits v JOIN contractors c ON c.id = v.contractor_id
      WHERE v.work_order_id = ? ORDER BY v.visit_date DESC, v.id DESC
    `).all(wo.id));

    let contractor = null;
    let contract = null;
    let relatedOrders = [];
    if (wo.contractor_id) {
      contractor = (await db.prepare('SELECT * FROM contractors WHERE id = ?').get(wo.contractor_id));
      relatedOrders = (await db.prepare(`
        SELECT id, wo_number, status, site_id, created_at FROM work_orders
        WHERE contractor_id = ? AND id <> ? AND archived = 0
        ORDER BY created_at DESC LIMIT 5
      `).all(wo.contractor_id, wo.id));
    }
    if (wo.contract_id) {
      contract = (await db.prepare('SELECT c.*, ctr.name AS contractor_name FROM contracts c JOIN contractors ctr ON ctr.id = c.contractor_id WHERE c.id = ?').get(wo.contract_id));
    }

    let materials = [];
    try {
      materials = (await db.prepare(`
        SELECT t.*, i.item_code, i.description, i.locator, i.unit, i.on_hand
        FROM warehouse_transactions t
        JOIN warehouse_items i ON i.id = t.item_id
        WHERE t.work_order_id = ?
        ORDER BY t.tx_date DESC, t.id DESC
      `).all(wo.id));
    } catch (_) {
      materials = [];
    }

    return {
      order: detail,
      history,
      notes,
      attachments,
      visits,
      materials,
      contractor,
      contract,
      relatedOrders,
      permissions: perms.permissionsPayload(ctx.user),
    };
  });

  route('POST', '/api/work-orders', { action: 'wo.create' }, async (ctx) => {
    const body = await ctx.json();
    const user = ctx.user;

    const site = util.oneOf(body.siteId || body.site_id, await sitesSvc.ids(), 'الموقع');
    if (!perms.canSite(user, site)) throw util.forbidden('لا يمكنك إضافة أمر في هذا الموقع.');

    const number = util.requireStr(body.woNumber || body.wo_number, 'رقم أمر العمل', 100);
    const description = util.requireStr(body.description, 'وصف المشكلة', 5000);
    const department = departments.canonicalDepartment(util.requireStr(body.department, 'القسم', 200));
    const priority = util.oneOf(body.priority, constants.PRIORITY_KEYS, 'الأولوية', 'normal');
    let status = body.status ? util.oneOf(body.status, constants.STATUS_KEYS, 'الحالة') : 'in_progress';

    if (status !== 'in_progress' && !perms.can(user, 'wo.status')) status = 'in_progress';
    if (status === 'closed' && !perms.canCloseWo(user)) {
      throw util.forbidden('ليست لديك صلاحية إغلاق أوامر العمل.');
    }

    const contractorId = body.contractorId ? util.toInt(body.contractorId) : null;
    const contractId = body.contractId ? util.toInt(body.contractId) : null;
    const { contractor, contract } = await validateRefs(contractorId, contractId);

    const dueDate = body.dueDate ? (util.isDateStr(body.dueDate) ? body.dueDate : null) : null;
    const now = Date.now();
    const closedAt = status === 'closed' ? now : null;
    const location = util.optStr(body.location, 300);
    const office = util.optStr(body.office, 300);

    const id = await tx(async () => {
      const exists = (await db.prepare('SELECT id FROM work_orders WHERE wo_number = ? AND site_id = ?').get(number, site));
      if (exists) throw util.conflict(`رقم أمر العمل «${number}» مستخدم مسبقاً في هذا الموقع.`);

      const info = (await db.prepare(`
        INSERT INTO work_orders (wo_number, site_id, department, location, office, description, description_en,
          status, priority, contractor_id, contract_id, due_date, created_at, updated_at, closed_at, created_by, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        number, site, department, location, office,
        description, util.optStr(body.descriptionEn, 5000), status, priority,
        contractor ? contractor.id : null, contract ? contract.id : null, dueDate, now, now, closedAt,
        user.username, user.username,
      ));
      const newId = Number(info.lastInsertRowid);
      await writeHistory(newId, user, 'created', `إنشاء أمر العمل رقم ${number}`, null);
      await audit(user, 'إضافة أمر عمل', 'work_order', newId, `${number} — ${department}`);
      return newId;
    });

    invalidateData();
    fillEnglishText('description_en', id, description, util.optStr(body.descriptionEn, 5000));
    fillEnglishText('location_en', id, location, null);
    fillEnglishText('office_en', id, office, null);
    fillEnglishText('department_en', id, department, null);
    const row = decorate((await db.prepare(`${SELECT_ROW} WHERE w.id = ?`).get(id)));
    return { order: row, message: `تم إضافة أمر العمل رقم ${number} بنجاح.` };
  });

  route('PATCH', '/api/work-orders/:id', { action: 'wo.edit' }, async (ctx) => {
    const wo = await getWo(ctx.params.id, ctx.user);
    if (!perms.canSite(ctx.user, wo.site_id)) throw util.forbidden();
    const body = await ctx.json();
    const user = ctx.user;

    const updates = {};
    const changes = [];
    const translateJobs = [];

    function set(field, value) {
      if (value === undefined) return;
      updates[field] = value;
    }

    if (body.woNumber !== undefined) {
      const number = util.requireStr(body.woNumber, 'رقم أمر العمل', 100);
      if (number !== wo.wo_number) set('wo_number', number);
    }
    if (body.siteId !== undefined) {
      const site = util.oneOf(body.siteId, await sitesSvc.ids(), 'الموقع');
      if (!perms.canSite(user, site)) throw util.forbidden('لا يمكنك نقل الأمر إلى موقع غير مسموح.');
      if (site !== wo.site_id) set('site_id', site);
    }
    if (body.department !== undefined) {
      const department = departments.canonicalDepartment(util.requireStr(body.department, 'القسم', 200));
      set('department', department);
      if (department !== wo.department) {
        set('department_en', null);
        translateJobs.push({ column: 'department_en', text: department });
      }
    }
    if (body.location !== undefined) {
      const location = util.optStr(body.location, 300);
      set('location', location);
      if (location !== wo.location) {
        set('location_en', null);
        translateJobs.push({ column: 'location_en', text: location });
      }
    }
    if (body.office !== undefined) {
      const office = util.optStr(body.office, 300);
      set('office', office);
      if (office !== wo.office) {
        set('office_en', null);
        translateJobs.push({ column: 'office_en', text: office });
      }
    }
    if (body.description !== undefined) {
      const description = util.requireStr(body.description, 'وصف المشكلة', 5000);
      set('description', description);
      if (body.descriptionEn === undefined && description !== wo.description) {
        set('description_en', null);
        translateJobs.push({ column: 'description_en', text: description });
      }
    }
    if (body.descriptionEn !== undefined) set('description_en', util.optStr(body.descriptionEn, 5000));
    if (body.priority !== undefined) set('priority', util.oneOf(body.priority, constants.PRIORITY_KEYS, 'الأولوية'));
    if (body.dueDate !== undefined) {
      if (body.dueDate === null || body.dueDate === '') set('due_date', null);
      else if (util.isDateStr(body.dueDate)) set('due_date', body.dueDate);
      else throw util.badRequest('تاريخ الاستحقاق غير صحيح.');
    }
    if (body.contractorId !== undefined || body.contractId !== undefined) {
      let contractorId;
      if (body.contractorId === null) contractorId = null;
      else if (body.contractorId !== undefined) contractorId = util.toInt(body.contractorId);
      else contractorId = (body.contractId !== undefined && body.contractId !== null) ? null : wo.contractor_id;

      let contractId;
      if (body.contractId === null) contractId = null;
      else if (body.contractId !== undefined) contractId = util.toInt(body.contractId);
      else contractId = wo.contract_id;

      const refs = await validateRefs(contractorId, contractId);
      set('contractor_id', refs.contractor ? refs.contractor.id : null);
      set('contract_id', refs.contract ? refs.contract.id : null);
    }

    if (body.status !== undefined && body.status !== wo.status) {
      if (!perms.can(user, 'wo.status')) throw util.forbidden('ليست لديك صلاحية تغيير الحالة.');
      await applyStatus(wo, body.status, user);
      const fresh = (await db.prepare('SELECT * FROM work_orders WHERE id = ?').get(wo.id));
      Object.assign(wo, fresh);
    }

    if (Object.keys(updates).length) {
      if (updates.wo_number || updates.site_id) {
        const number = updates.wo_number || wo.wo_number;
        const site = updates.site_id || wo.site_id;
        const dup = (await db.prepare('SELECT id FROM work_orders WHERE wo_number = ? AND site_id = ? AND id <> ?').get(number, site, wo.id));
        if (dup) throw util.conflict(`رقم أمر العمل «${number}» مستخدم مسبقاً في هذا الموقع.`);
      }

      const fields = Object.keys(updates);
      const setSql = fields.map((f) => `${f} = ?`).join(', ');
      (await db.prepare(`UPDATE work_orders SET ${setSql}, updated_at = ?, updated_by = ? WHERE id = ?`)
        .run(...fields.map((f) => updates[f]), Date.now(), user.username, wo.id));

      for (const f of fields) {
        if (String(wo[f] ?? '') !== String(updates[f] ?? '')) {
          changes.push({ field: f, from: wo[f], to: updates[f] });
        }
      }
      if (changes.length) {
        const summary = changes.filter((c) => c.field !== 'status')
          .map((c) => FIELD_LABELS[c.field] || c.field).join('، ');
        await writeHistory(wo.id, user, 'updated', summary ? `تحديث: ${summary}` : 'تحديث بيانات الأمر', changes);
      }
      await audit(user, 'تعديل أمر عمل', 'work_order', wo.id, `${wo.wo_number}`);
      invalidateData();
    }

    for (const job of translateJobs) fillEnglishText(job.column, wo.id, job.text, null);

    const row = decorate((await db.prepare(`${SELECT_ROW} WHERE w.id = ?`).get(wo.id)));
    return { order: row, message: 'تم حفظ التعديلات.' };
  });

  route('POST', '/api/work-orders/:id/status', { action: 'wo.status' }, async (ctx) => {
    const wo = await getWo(ctx.params.id, ctx.user);
    const body = await ctx.json();
    const changed = await applyStatus(wo, body.status, ctx.user);
    if (changed) invalidateData();
    return { success: true, changed, message: changed ? 'تم تحديث الحالة.' : 'الحالة لم تتغير.' };
  });

  route('POST', '/api/work-orders/:id/deliver', { action: 'wo.deliver' }, async (ctx) => {
    const wo = await getWo(ctx.params.id, ctx.user);
    if (wo.status === 'closed') throw util.badRequest('أمر العمل مغلق. أعد فتحه أولاً إن كان الإغلاق غير صحيح.');
    const body = await ctx.json();
    const deliveredTo = util.requireStr(body.deliveredTo, 'الشخص المستلم', 120);
    const now = Date.now();

    (await db.prepare(`UPDATE work_orders SET delivered_at = ?, delivered_to = ?, delivered_by = ?, updated_at = ?, updated_by = ? WHERE id = ?`)
      .run(now, deliveredTo, ctx.user.name, now, ctx.user.username, wo.id));
    await writeHistory(wo.id, ctx.user, 'delivered', `تم التسليم إلى ${deliveredTo}`, null);
    await audit(ctx.user, 'تسليم أمر عمل', 'work_order', wo.id, `${wo.wo_number} → ${deliveredTo}`, ctx.ip);
    invalidateData();
    return { success: true, message: `تم تسليم أمر العمل رقم ${wo.wo_number}.` };
  });

  route('POST', '/api/work-orders/:id/archive', { action: 'wo.archive' }, async (ctx) => {
    const wo = await getWo(ctx.params.id, ctx.user);
    const body = await ctx.json();
    const archived = body.archived !== false;
    (await db.prepare('UPDATE work_orders SET archived = ?, updated_at = ?, updated_by = ? WHERE id = ?')
      .run(archived ? 1 : 0, Date.now(), ctx.user.username, wo.id));
    await writeHistory(wo.id, ctx.user, archived ? 'archived' : 'restored', archived ? 'أرشفة الأمر' : 'استعادة الأمر', null);
    await audit(ctx.user, archived ? 'أرشفة أمر عمل' : 'استعادة أمر عمل', 'work_order', wo.id, wo.wo_number, ctx.ip);
    invalidateData();
    return { success: true, message: archived ? 'تم أرشفة أمر العمل.' : 'تمت استعادة أمر العمل.' };
  });

  route('DELETE', '/api/work-orders/:id', { action: 'wo.delete' }, async (ctx) => {
    const wo = await getWo(ctx.params.id, ctx.user);
    const attachments = (await db.prepare(`SELECT stored_name FROM attachments WHERE entity_type = 'work_order' AND entity_id = ?`).all(wo.id));
    (await db.prepare('DELETE FROM work_orders WHERE id = ?').run(wo.id));
    for (const a of attachments) {
      try { fs.unlinkSync(path.join(config.UPLOADS_DIR, a.stored_name)); } catch (_) { /* ignore */ }
    }
    await audit(ctx.user, 'حذف أمر عمل', 'work_order', wo.id, `${wo.wo_number} — ${wo.description || ''}`, ctx.ip);
    invalidateData();
    return { success: true, message: `تم حذف أمر العمل رقم ${wo.wo_number}.` };
  });

  route('POST', '/api/work-orders/:id/notes', { action: 'wo.note' }, async (ctx) => {
    const wo = await getWo(ctx.params.id, ctx.user);
    const body = await ctx.json();
    const text = util.requireStr(body.text, 'نص الملاحظة', 3000);
    const now = Date.now();
    const info = (await db.prepare('INSERT INTO notes (work_order_id, text, username, name, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(wo.id, text, ctx.user.username, ctx.user.name, now));
    (await db.prepare('UPDATE work_orders SET updated_at = ? WHERE id = ?').run(now, wo.id));
    await writeHistory(wo.id, ctx.user, 'note', 'إضافة ملاحظة', null);
    await audit(ctx.user, 'إضافة ملاحظة', 'work_order', wo.id, wo.wo_number, ctx.ip);
    return {
      success: true,
      note: { id: Number(info.lastInsertRowid), work_order_id: wo.id, text, username: ctx.user.username, name: ctx.user.name, created_at: now },
      message: 'تم إضافة الملاحظة.',
    };
  });
};
