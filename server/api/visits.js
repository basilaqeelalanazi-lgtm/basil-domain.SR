'use strict';

const { db, tx } = require('../../db');
const util = require('../util');
const perms = require('../permissions');
const constants = require('../constants');
const sitesSvc = require('../sites');
const { audit } = require('../audit');
const { invalidateData } = require('../cache');

function siteClause(user, alias = 'v') {
  const sites = perms.allowedSites(user);
  if (sites === null) return { sql: '', params: [] };
  if (!sites.length) return { sql: ' AND 0', params: [] };
  const likes = sites.map(() => `${alias}.site_ids LIKE ?`);
  return {
    sql: ` AND (${alias}.site_id IN (${sites.map(() => '?').join(',')}) OR ${likes.join(' OR ')})`,
    params: [...sites, ...sites.map((s) => `%,${s},%`)],
  };
}

function rowSiteIds(row) {
  if (!row) return [];
  if (row.site_ids) {
    const list = String(row.site_ids).split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length) return [...new Set(list)];
  }
  return row.site_id ? [row.site_id] : [];
}

const SELECT_VISIT = `
  SELECT v.*, c.name AS contractor_name, c.company AS contractor_company,
         w.wo_number, w.status AS wo_status, w.site_id AS wo_site_id,
         ct.number AS contract_number,
         (SELECT COUNT(*) FROM attachments a WHERE a.entity_type = 'visit' AND a.entity_id = v.id) AS attachments_count
  FROM visits v
  JOIN contractors c ON c.id = v.contractor_id
  LEFT JOIN work_orders w ON w.id = v.work_order_id
  LEFT JOIN contracts ct ON ct.id = v.contract_id
`;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function addMonths(dateStr, months) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad2(nm)}-${pad2(Math.min(d, lastDay))}`;
}

function occurrenceAt(plan, k) {
  return k === 0 ? String(plan.start_date).slice(0, 10) : addMonths(plan.start_date, k * plan.interval_months);
}

function planOccurrences(plan, from, to) {
  const interval = Math.max(1, Number(plan.interval_months) || 1);
  const [sy, sm] = String(plan.start_date).slice(0, 10).split('-').map(Number);
  const [fy, fm] = String(from).slice(0, 10).split('-').map(Number);
  let k = Math.max(0, Math.floor(((fy * 12 + fm) - (sy * 12 + sm)) / interval) - 1);
  const out = [];
  for (let guard = 0; guard < 600; guard++, k++) {
    const d = occurrenceAt(plan, k);
    if (d > to) break;
    if (d >= from) out.push(d);
  }
  return out;
}

function effectiveOccurrence(plan, ovMap, due) {
  const ov = ovMap.get(due);
  return {
    due,
    date: ov ? ov.visit_date : due,
    time: ov ? (ov.visit_time || null) : (plan.visit_time || null),
    overridden: !!ov,
  };
}

function effectiveNext(plan, ovMap, today) {
  // ابدأ قبل الموعد السابق بدورة كاملة حتى تُلتقط الزيارة المؤجلة إلى اليوم أو بعده
  const back = Math.max(1, Number(plan.interval_months) || 1) + 1;
  const dues = planOccurrences(plan, addMonths(today, -back), addMonths(today, 600));
  let best = null;
  for (const due of dues) {
    const e = effectiveOccurrence(plan, ovMap, due);
    if (e.date >= today && (!best || e.date < best.date)) best = e;
  }
  return best;
}

function overridesMap(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.plan_id)) map.set(r.plan_id, new Map());
    map.get(r.plan_id).set(r.due_date, r);
  }
  return map;
}

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

async function getVisit(id, user) {
  const row = (await db.prepare('SELECT * FROM visits WHERE id = ?').get(util.toInt(id)));
  if (!row) throw util.notFound('الزيارة غير موجودة.');
  const ids = rowSiteIds(row);
  if (ids.length && !ids.some((s) => perms.canSite(user, s))) throw util.forbidden('ليست لديك صلاحية الوصول لهذه الزيارة.');
  return row;
}

async function readPayload(body, user, existing) {
  const contractorId = body.contractorId !== undefined
    ? util.toInt(body.contractorId)
    : (existing ? existing.contractor_id : null);
  if (!contractorId) throw util.badRequest('يجب اختيار مقاول الباطن.');
  const contractor = (await db.prepare('SELECT * FROM contractors WHERE id = ?').get(contractorId));
  if (!contractor) throw util.badRequest('المقاول المحدد غير موجود.');

  const visitDate = body.visitDate !== undefined ? String(body.visitDate).slice(0, 10) : (existing ? existing.visit_date : '');
  if (!util.isDateStr(visitDate)) throw util.badRequest('تاريخ الزيارة غير صحيح (YYYY-MM-DD).');

  let visitTime = body.visitTime !== undefined ? util.cleanStr(body.visitTime, 10) : (existing ? existing.visit_time : '');
  if (visitTime) {
    if (!/^\d{2}:\d{2}$/.test(visitTime)) throw util.badRequest('وقت الزيارة غير صحيح (HH:MM).');
  } else {
    visitTime = null;
  }

  let workOrderId = existing ? existing.work_order_id : null;
  if (body.workOrderId !== undefined) {
    workOrderId = body.workOrderId === null || body.workOrderId === '' ? null : util.toInt(body.workOrderId);
  }
  let wo = null;
  if (workOrderId) {
    wo = (await db.prepare('SELECT * FROM work_orders WHERE id = ?').get(workOrderId));
    if (!wo) throw util.badRequest('أمر العمل المرتبط غير موجود.');
    if (!perms.canSite(user, wo.site_id)) throw util.forbidden('لا يمكنك ربط زيارة بأمر عمل خارج نطاقك.');
  }

  let contractId = existing ? existing.contract_id : null;
  if (body.contractId !== undefined) {
    contractId = body.contractId === null || body.contractId === '' ? null : util.toInt(body.contractId);
  }
  if (contractId) {
    const contract = await db.prepare('SELECT id, contractor_id FROM contracts WHERE id = ?').get(contractId);
    if (!contract) throw util.badRequest('العقد المحدد غير موجود.');
    if (Number(contract.contractor_id) !== Number(contractor.id)) {
      throw util.badRequest('العقد المحدد لا يتبع لهذا المقاول.');
    }
  } else {
    contractId = null;
  }

  let siteIds = [];
  if (body.siteIds !== undefined) {
    const raw = Array.isArray(body.siteIds) ? body.siteIds : [body.siteIds];
    siteIds = raw.map((s) => util.cleanStr(s, 20)).filter(Boolean);
  } else if (body.siteId !== undefined) {
    siteIds = [util.cleanStr(body.siteId, 20)].filter(Boolean);
  } else if (existing) {
    siteIds = rowSiteIds(existing);
  }
  siteIds = [...new Set(siteIds)];
  if (wo) siteIds = [wo.site_id, ...siteIds.filter((s) => s !== wo.site_id)];
  if (!siteIds.length) siteIds = [(user.allowedSites && user.allowedSites[0]) || 'Eye'];
  for (const sid of siteIds) {
    if (!(await sitesSvc.has(sid))) throw util.badRequest('الموقع غير صحيح.');
    if (!perms.canSite(user, sid)) throw util.forbidden('ليست لديك صلاحية على هذا الموقع.');
  }

  const status = util.oneOf(body.status, constants.VISIT_STATUS_KEYS, 'حالة الزيارة', existing ? existing.status : 'pending');

  return {
    contractor_id: contractor.id,
    work_order_id: wo ? wo.id : null,
    contract_id: contractId,
    site_id: siteIds[0],
    site_ids: `,${siteIds.join(',')},`,
    visit_date: visitDate,
    visit_time: visitTime,
    representatives: util.optStr(body.representatives, 500),
    location: util.optStr(body.location, 300),
    work_done: util.optStr(body.workDone, 5000),
    notes: util.optStr(body.notes, 5000),
    status,
  };
}

async function readPlanPayload(body, existing) {
  const contractorId = body.contractorId !== undefined
    ? util.toInt(body.contractorId) : (existing ? existing.contractor_id : 0);
  if (!contractorId) throw util.badRequest('يجب اختيار المقاول.');
  const contractor = (await db.prepare('SELECT id FROM contractors WHERE id = ?').get(contractorId));
  if (!contractor) throw util.badRequest('المقاول المحدد غير موجود.');

  const intervalMonths = body.intervalMonths !== undefined
    ? util.toInt(body.intervalMonths) : (existing ? existing.interval_months : 3);
  if (intervalMonths < 1 || intervalMonths > 24) throw util.badRequest('التكرار يجب أن يكون بين شهر و24 شهراً.');

  const startDate = body.startDate !== undefined
    ? String(body.startDate).slice(0, 10) : (existing ? existing.start_date : '');
  if (!util.isDateStr(startDate)) throw util.badRequest('تاريخ البداية غير صحيح (YYYY-MM-DD).');

  let visitTime = body.visitTime !== undefined
    ? util.cleanStr(body.visitTime, 10) : (existing ? existing.visit_time : '');
  if (visitTime) {
    if (!/^\d{2}:\d{2}$/.test(visitTime)) throw util.badRequest('وقت الزيارة غير صحيح (HH:MM).');
  } else {
    visitTime = null;
  }

  return {
    contractor_id: contractor.id,
    interval_months: intervalMonths,
    start_date: startDate,
    visit_time: visitTime,
    title: body.title !== undefined ? util.optStr(body.title, 200) : (existing ? existing.title : null),
    notes: body.notes !== undefined ? util.optStr(body.notes, 2000) : (existing ? existing.notes : null),
    active: body.active !== undefined ? (body.active ? 1 : 0) : (existing ? existing.active : 1),
  };
}

module.exports = (route) => {
  route('GET', '/api/visits', {}, async (ctx) => {
    const user = ctx.user;
    const q = ctx.query;
    const page = Math.max(1, util.toInt(q.page, 1));
    const size = util.clamp(util.toInt(q.size, 25), 1, 100);

    const where = [];
    const params = [];
    const site = siteClause(user);
    if (site.sql) { where.push(site.sql.replace(' AND ', '')); params.push(...site.params); }
    if (q.contractorId) { where.push('v.contractor_id = ?'); params.push(util.toInt(q.contractorId)); }
    if (q.workOrderId) { where.push('v.work_order_id = ?'); params.push(util.toInt(q.workOrderId)); }
    if (q.contractId) { where.push('v.contract_id = ?'); params.push(util.toInt(q.contractId)); }
    if (q.contract) {
      where.push(`ct.number LIKE ? ESCAPE '\\'`);
      params.push(util.safeLike(q.contract));
    }
    if (q.site) { where.push('(v.site_id = ? OR v.site_ids LIKE ?)'); params.push(q.site, `%,${q.site},%`); }
    if (q.status && q.status !== 'all') {
      const list = String(q.status).split(',').filter((s) => constants.VISIT_STATUS_KEYS.includes(s));
      if (list.length) { where.push(`v.status IN (${list.map(() => '?').join(',')})`); params.push(...list); }
    }
    if (util.isDateStr(q.from)) { where.push('v.visit_date >= ?'); params.push(q.from); }
    if (util.isDateStr(q.to)) { where.push('v.visit_date <= ?'); params.push(q.to); }

    const text = util.cleanStr(q.q, 200);
    if (text) {
      const like = util.safeLike(text);
      where.push(`(c.name LIKE ? ESCAPE '\\' OR v.work_done LIKE ? ESCAPE '\\' OR v.representatives LIKE ? ESCAPE '\\'
                  OR v.location LIKE ? ESCAPE '\\' OR w.wo_number LIKE ? ESCAPE '\\' OR v.notes LIKE ? ESCAPE '\\'
                  OR ct.number LIKE ? ESCAPE '\\')`);
      params.push(like, like, like, like, like, like, like);
    }

    const whereSql = where.length ? where.join(' AND ') : '1=1';
    const total = ((await db.prepare(`
      SELECT COUNT(*) AS c FROM visits v JOIN contractors c ON c.id = v.contractor_id
      LEFT JOIN work_orders w ON w.id = v.work_order_id
      LEFT JOIN contracts ct ON ct.id = v.contract_id WHERE ${whereSql}
    `).get(...params)).c);

    const items = (await db.prepare(`
      ${SELECT_VISIT} WHERE ${whereSql}
      ORDER BY v.visit_date DESC, v.id DESC LIMIT ? OFFSET ?
    `).all(...params, size, (page - 1) * size));

    const countsRows = (await db.prepare(`
      SELECT v.status, COUNT(*) AS c FROM visits v JOIN contractors c ON c.id = v.contractor_id
      LEFT JOIN work_orders w ON w.id = v.work_order_id
      LEFT JOIN contracts ct ON ct.id = v.contract_id WHERE ${whereSql} GROUP BY v.status
    `).all(...params));
    const counts = { all: 0 };
    for (const k of constants.VISIT_STATUS_KEYS) counts[k] = 0;
    for (const r of countsRows) { counts[r.status] = r.c; counts.all += r.c; }

    return { items, total, page, size, pages: Math.max(1, Math.ceil(total / size)), counts };
  });

  route('GET', '/api/visits/schedule', {}, async (ctx) => {
    const user = ctx.user;
    const q = ctx.query;
    const today = util.todayKey();
    const from = util.isDateStr(q.from) ? q.from : today;
    const to = util.isDateStr(q.to) ? q.to : null;

    const where = [`v.status = 'pending'`];
    const params = [];
    const site = siteClause(user);
    if (site.sql) { where.push(site.sql.replace(' AND ', '')); params.push(...site.params); }
    if (q.contractorId) { where.push('v.contractor_id = ?'); params.push(util.toInt(q.contractorId)); }
    if (q.site) { where.push('(v.site_id = ? OR v.site_ids LIKE ?)'); params.push(q.site, `%,${q.site},%`); }
    const baseSql = where.join(' AND ');

    const dateWhere = ['v.visit_date >= ?'];
    const dateParams = [from];
    if (to) { dateWhere.push('v.visit_date <= ?'); dateParams.push(to); }

    const items = await db.prepare(`
      ${SELECT_VISIT} WHERE ${baseSql} AND ${dateWhere.join(' AND ')}
      ORDER BY v.visit_date ASC, COALESCE(v.visit_time, '') ASC, v.id ASC LIMIT 200
    `).all(...params, ...dateParams);

    const late = await db.prepare(`
      ${SELECT_VISIT} WHERE ${baseSql} AND v.visit_date < ?
      ORDER BY v.visit_date DESC, v.id DESC LIMIT 50
    `).all(...params, today);

    const countsRow = (await db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN v.visit_date = ? THEN 1 ELSE 0 END), 0) AS today,
        COALESCE(SUM(CASE WHEN v.visit_date >= ? AND v.visit_date <= ? THEN 1 ELSE 0 END), 0) AS week,
        COALESCE(SUM(CASE WHEN v.visit_date < ? THEN 1 ELSE 0 END), 0) AS late,
        COUNT(*) AS total
      FROM visits v JOIN contractors c ON c.id = v.contractor_id
      WHERE ${baseSql}
    `).get(today, today, util.todayKey(6), today, ...params));

    return {
      items,
      late,
      counts: {
        today: Number(countsRow.today) || 0,
        week: Number(countsRow.week) || 0,
        late: Number(countsRow.late) || 0,
        total: Number(countsRow.total) || 0,
      },
    };
  });

  route('GET', '/api/visits/plans', {}, async (ctx) => {
    const today = util.todayKey();
    const months = util.clamp(util.toInt(ctx.query.months, 12), 1, 24);
    const to = addMonths(today, months);
    const rows = await db.prepare(`
      SELECT p.*, c.name AS contractor_name, c.company AS contractor_company
      FROM visit_plans p JOIN contractors c ON c.id = p.contractor_id
      ORDER BY p.active DESC, c.name ASC, p.id ASC
    `).all();
    const ovByPlan = overridesMap(await db.prepare(
      'SELECT plan_id, due_date, visit_date, visit_time FROM visit_plan_overrides'
    ).all());

    // الزيارات المجدولة أو المنجزة خلال آخر 13 شهراً تُستخدم لمعرفة المواعيد الدورية التي تمت تغطيتها
    const coveredVisits = await db.prepare(`
      SELECT contractor_id, visit_date FROM visits
      WHERE status <> 'cancelled' AND visit_date >= ? AND visit_date <= ?
    `).all(addMonths(today, -13), today);
    const servedByContractor = new Map();
    for (const v of coveredVisits) {
      const key = Number(v.contractor_id);
      if (!servedByContractor.has(key)) servedByContractor.set(key, []);
      servedByContractor.get(key).push(String(v.visit_date).slice(0, 10));
    }

    const plans = rows.map((p) => {
      const config = { interval_months: p.interval_months, start_date: p.start_date, visit_time: p.visit_time };
      const ovMap = ovByPlan.get(p.id) || new Map();
      const next = effectiveNext(config, ovMap, today);
      const occurrences = [];
      for (const due of planOccurrences(config, today, to)) {
        const e = effectiveOccurrence(config, ovMap, due);
        if (e.date >= today && e.date <= to) occurrences.push(e.date);
      }

      // المتأخر: آخر موعد دوري فات دون وجود زيارة مجدولة أو منجزة قريبة منه
      let overdue = null;
      if (Number(p.active)) {
        const createdKey = new Date(Number(p.created_at) + 3 * 3600 * 1000).toISOString().slice(0, 10);
        const lookback = addMonths(today, -12);
        const start = createdKey > lookback ? createdKey : lookback;
        const served = servedByContractor.get(Number(p.contractor_id)) || [];
        const isCovered = (e) => served.some((d) => Math.abs(daysBetween(e.date, d)) <= 7);
        const past = [];
        for (const due of planOccurrences(config, start, today)) {
          const e = effectiveOccurrence(config, ovMap, due);
          if (e.date < today) past.push(e);
        }
        const last = past[past.length - 1];
        if (last && !isCovered(last)) {
          let count = 0;
          for (let i = past.length - 1; i >= 0; i--) {
            if (isCovered(past[i])) break;
            count++;
          }
          overdue = { due: last.due, date: last.date, days: daysBetween(last.date, today), count };
        }
      }

      return {
        ...p,
        active: Number(p.active) ? 1 : 0,
        interval_months: Number(p.interval_months),
        occurrences,
        next: next ? next.date : null,
        next_due: next ? next.due : null,
        next_time: next ? next.time : null,
        next_overridden: next ? next.overridden : false,
        days_left: next ? daysBetween(today, next.date) : null,
        overdue,
      };
    });

    return { plans, today, end: to, months };
  });

  route('POST', '/api/visits/plans', { action: 'visit.create' }, async (ctx) => {
    const body = await ctx.json();
    const data = await readPlanPayload(body);
    const now = Date.now();
    const info = (await db.prepare(`
      INSERT INTO visit_plans (contractor_id, interval_months, start_date, visit_time, title, notes,
        active, created_at, updated_at, created_by, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(data.contractor_id, data.interval_months, data.start_date, data.visit_time, data.title,
      data.notes, data.active, now, now, ctx.user.username, ctx.user.username));
    const id = Number(info.lastInsertRowid);
    await audit(ctx.user, 'إضافة زيارة دورية', 'visit_plan', id,
      `مقاول #${data.contractor_id} — كل ${data.interval_months} شهر — من ${data.start_date}`, ctx.ip);
    invalidateData();
    return { id, message: 'تم إضافة الزيارة الدورية.' };
  });

  route('PATCH', '/api/visits/plans/:id', { action: 'visit.edit' }, async (ctx) => {
    const existing = (await db.prepare('SELECT * FROM visit_plans WHERE id = ?').get(util.toInt(ctx.params.id)));
    if (!existing) throw util.notFound('الزيارة الدورية غير موجودة.');
    const body = await ctx.json();
    const data = await readPlanPayload(body, existing);
    (await db.prepare(`
      UPDATE visit_plans SET contractor_id = ?, interval_months = ?, start_date = ?, visit_time = ?,
        title = ?, notes = ?, active = ?, updated_at = ?, updated_by = ?
      WHERE id = ?
    `).run(data.contractor_id, data.interval_months, data.start_date, data.visit_time, data.title,
      data.notes, data.active, Date.now(), ctx.user.username, existing.id));
    await audit(ctx.user, 'تعديل زيارة دورية', 'visit_plan', existing.id,
      `مقاول #${data.contractor_id} — كل ${data.interval_months} شهر`, ctx.ip);
    invalidateData();
    return { message: 'تم تحديث الزيارة الدورية.' };
  });

  route('DELETE', '/api/visits/plans/:id', { action: 'visit.edit' }, async (ctx) => {
    const existing = (await db.prepare('SELECT * FROM visit_plans WHERE id = ?').get(util.toInt(ctx.params.id)));
    if (!existing) throw util.notFound('الزيارة الدورية غير موجودة.');
    (await db.prepare('DELETE FROM visit_plans WHERE id = ?').run(existing.id));
    await audit(ctx.user, 'حذف زيارة دورية', 'visit_plan', existing.id,
      `مقاول #${existing.contractor_id}`, ctx.ip);
    invalidateData();
    return { success: true, message: 'تم حذف الزيارة الدورية.' };
  });

  route('POST', '/api/visits/plans/:id/overrides', { action: 'visit.edit' }, async (ctx) => {
    const plan = (await db.prepare('SELECT * FROM visit_plans WHERE id = ?').get(util.toInt(ctx.params.id)));
    if (!plan) throw util.notFound('الزيارة الدورية غير موجودة.');
    const body = await ctx.json();

    const dueDate = String(body.dueDate || '').slice(0, 10);
    if (!util.isDateStr(dueDate)) throw util.badRequest('الموعد الأصلي غير صحيح (YYYY-MM-DD).');
    if (!planOccurrences(plan, dueDate, dueDate).length) {
      throw util.badRequest('هذا الموعد ليس ضمن جدول الزيارة الدورية.');
    }
    const visitDate = String(body.visitDate || '').slice(0, 10);
    if (!util.isDateStr(visitDate)) throw util.badRequest('التاريخ الجديد غير صحيح (YYYY-MM-DD).');
    let visitTime = body.visitTime !== undefined ? util.cleanStr(body.visitTime, 10) : '';
    if (visitTime && !/^\d{2}:\d{2}$/.test(visitTime)) throw util.badRequest('الوقت غير صحيح (HH:MM).');
    if (!visitTime) visitTime = null;
    const note = util.optStr(body.note, 500);

    const now = Date.now();
    const existing = (await db.prepare(
      'SELECT id FROM visit_plan_overrides WHERE plan_id = ? AND due_date = ?'
    ).get(plan.id, dueDate));
    if (existing) {
      (await db.prepare(`
        UPDATE visit_plan_overrides SET visit_date = ?, visit_time = ?, note = ?, updated_at = ?, updated_by = ?
        WHERE id = ?
      `).run(visitDate, visitTime, note, now, ctx.user.username, existing.id));
    } else {
      (await db.prepare(`
        INSERT INTO visit_plan_overrides (plan_id, due_date, visit_date, visit_time, note,
          created_at, updated_at, created_by, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(plan.id, dueDate, visitDate, visitTime, note, now, now, ctx.user.username, ctx.user.username));
    }
    await audit(ctx.user, 'تعديل موعد زيارة دورية', 'visit_plan', plan.id,
      `${dueDate} ← ${visitDate}`, ctx.ip);
    invalidateData();
    return { success: true, message: 'تم تعديل موعد الزيارة.' };
  });

  route('DELETE', '/api/visits/plans/:id/overrides', { action: 'visit.edit' }, async (ctx) => {
    const plan = (await db.prepare('SELECT * FROM visit_plans WHERE id = ?').get(util.toInt(ctx.params.id)));
    if (!plan) throw util.notFound('الزيارة الدورية غير موجودة.');
    const dueDate = String(ctx.query.dueDate || '').slice(0, 10);
    if (!util.isDateStr(dueDate)) throw util.badRequest('الموعد الأصلي غير صحيح (YYYY-MM-DD).');
    const existing = (await db.prepare(
      'SELECT id FROM visit_plan_overrides WHERE plan_id = ? AND due_date = ?'
    ).get(plan.id, dueDate));
    if (!existing) throw util.notFound('لا يوجد تعديل على هذا الموعد.');
    (await db.prepare('DELETE FROM visit_plan_overrides WHERE id = ?').run(existing.id));
    await audit(ctx.user, 'إرجاع موعد زيارة دورية', 'visit_plan', plan.id, dueDate, ctx.ip);
    invalidateData();
    return { success: true, message: 'تم إرجاع الموعد الأصلي.' };
  });

  route('GET', '/api/visits/:id', {}, async (ctx) => {
    const visit = await getVisit(ctx.params.id, ctx.user);
    const full = (await db.prepare(`${SELECT_VISIT} WHERE v.id = ?`).get(visit.id));
    const attachments = (await db.prepare(`
      SELECT id, original_name, mime, size, uploaded_by, created_at FROM attachments
      WHERE entity_type = 'visit' AND entity_id = ? ORDER BY created_at DESC
    `).all(visit.id));
    let order = null;
    if (visit.work_order_id) {
      order = (await db.prepare('SELECT id, wo_number, status, site_id, department, description FROM work_orders WHERE id = ?').get(visit.work_order_id));
    }
    const contractor = (await db.prepare('SELECT * FROM contractors WHERE id = ?').get(visit.contractor_id));
    return { visit: full, attachments, order, contractor };
  });

  route('POST', '/api/visits', { action: 'visit.create' }, async (ctx) => {
    const body = await ctx.json();
    const data = await readPayload(body, ctx.user);
    const now = Date.now();

    const id = await tx(async () => {
      const info = (await db.prepare(`
        INSERT INTO visits (contractor_id, work_order_id, contract_id, site_id, site_ids, visit_date, visit_time, representatives,
          location, work_done, notes, status, created_at, updated_at, created_by, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(data.contractor_id, data.work_order_id, data.contract_id, data.site_id, data.site_ids, data.visit_date, data.visit_time,
        data.representatives, data.location, data.work_done, data.notes, data.status,
        now, now, ctx.user.username, ctx.user.username));
      return Number(info.lastInsertRowid);
    });

    await audit(ctx.user, 'إضافة زيارة مقاول', 'visit', id, `مقاول #${data.contractor_id} — ${data.visit_date}`, ctx.ip);
    invalidateData();
    const visit = (await db.prepare(`${SELECT_VISIT} WHERE v.id = ?`).get(id));
    return { visit, message: 'تم تسجيل الزيارة بنجاح.' };
  });

  route('PATCH', '/api/visits/:id', { action: 'visit.edit' }, async (ctx) => {
    const existing = await getVisit(ctx.params.id, ctx.user);
    const body = await ctx.json();
    const data = await readPayload(body, ctx.user, existing);

    (await db.prepare(`
      UPDATE visits SET contractor_id = ?, work_order_id = ?, contract_id = ?, site_id = ?, site_ids = ?, visit_date = ?, visit_time = ?,
        representatives = ?, location = ?, work_done = ?, notes = ?, status = ?, updated_at = ?, updated_by = ?
      WHERE id = ?
    `).run(data.contractor_id, data.work_order_id, data.contract_id, data.site_id, data.site_ids, data.visit_date, data.visit_time,
      data.representatives, data.location, data.work_done, data.notes, data.status,
      Date.now(), ctx.user.username, existing.id));

    await audit(ctx.user, 'تعديل زيارة مقاول', 'visit', existing.id, data.visit_date, ctx.ip);
    invalidateData();
    const visit = (await db.prepare(`${SELECT_VISIT} WHERE v.id = ?`).get(existing.id));
    return { visit, message: 'تم تحديث الزيارة.' };
  });

  route('DELETE', '/api/visits/:id', { action: 'visit.delete' }, async (ctx) => {
    const visit = await getVisit(ctx.params.id, ctx.user);
    const files = (await db.prepare(`SELECT stored_name FROM attachments WHERE entity_type = 'visit' AND entity_id = ?`).all(visit.id));
    (await db.prepare('DELETE FROM visits WHERE id = ?').run(visit.id));
    const fs = require('node:fs');
    const path = require('node:path');
    const config = require('../config');
    for (const f of files) {
      try { fs.unlinkSync(path.join(config.UPLOADS_DIR, f.stored_name)); } catch (_) { /* ignore */ }
    }
    await audit(ctx.user, 'حذف زيارة مقاول', 'visit', visit.id, visit.visit_date, ctx.ip);
    invalidateData();
    return { success: true, message: 'تم حذف الزيارة.' };
  });
};
