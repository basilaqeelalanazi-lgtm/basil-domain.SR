'use strict';

const { db } = require('../../db');
const util = require('../util');
const perms = require('../permissions');
const { audit } = require('../audit');
const { cache } = require('../cache');
const departments = require('../departments');

function siteFilter(user, requested, alias = 'w') {
  const allowed = perms.allowedSites(user);
  if (requested) {
    if (allowed !== null && !allowed.includes(requested)) throw util.forbidden();
    return { sql: ` AND ${alias}.site_id = ?`, params: [requested], site: requested };
  }
  if (allowed !== null) {
    if (!allowed.length) return { sql: ' AND 0', params: [], site: null };
    return { sql: ` AND ${alias}.site_id IN (${allowed.map(() => '?').join(',')})`, params: allowed, site: null };
  }
  return { sql: '', params: [], site: null };
}

async function buildReport(user, date, requestedSite) {
  const day = util.isDateStr(date) ? date : util.todayKey();
  const start = Date.parse(day + 'T00:00:00+03:00');
  const end = start + 86400000 - 1;
  const site = siteFilter(user, requestedSite);

  const base = `w.archived = 0${site.sql}`;
  const summary = await db.prepare(`
    SELECT
      SUM(CASE WHEN w.created_at BETWEEN ? AND ? THEN 1 ELSE 0 END) AS created,
      SUM(CASE WHEN w.delivered_at BETWEEN ? AND ? THEN 1 ELSE 0 END) AS delivered,
      SUM(CASE WHEN w.closed_at BETWEEN ? AND ? THEN 1 ELSE 0 END) AS closed,
      AVG(CASE WHEN w.closed_at BETWEEN ? AND ? AND w.closed_at > w.created_at THEN w.closed_at - w.created_at END) AS avgCloseMs
    FROM work_orders w WHERE ${base}
  `).get(start, end, start, end, start, end, start, end, ...site.params);

  const selectCols = `
    w.id, w.wo_number, w.site_id, s.name_ar AS site_name, w.department, w.department_en, w.location, w.location_en, w.description, w.description_en,
    w.status, w.priority, w.created_at, w.delivered_at, w.delivered_to, w.closed_at,
    c.name AS contractor_name
  `;
  const join = `FROM work_orders w LEFT JOIN sites s ON s.id = w.site_id LEFT JOIN contractors c ON c.id = w.contractor_id`;

  const created = await db.prepare(`
    SELECT ${selectCols} ${join} WHERE ${base} AND w.created_at BETWEEN ? AND ? ORDER BY w.created_at ASC LIMIT 300
  `).all(...site.params, start, end);

  const delivered = await db.prepare(`
    SELECT ${selectCols} ${join} WHERE ${base} AND w.delivered_at BETWEEN ? AND ? ORDER BY w.delivered_at ASC LIMIT 300
  `).all(...site.params, start, end);

  const closed = await db.prepare(`
    SELECT ${selectCols} ${join} WHERE ${base} AND w.closed_at BETWEEN ? AND ? ORDER BY w.closed_at ASC LIMIT 300
  `).all(...site.params, start, end);

  const previousOpen = await db.prepare(`
    SELECT ${selectCols} ${join}
    WHERE ${base} AND w.status <> 'closed' AND w.created_at < ? AND w.delivered_at IS NOT NULL
    ORDER BY w.delivered_at ASC LIMIT 200
  `).all(...site.params, start);

  const norm = (rows) => rows.map((r) => ({ ...r, department: departments.canonicalDepartment(r.department) || r.department }));

  return {
    date: day,
    site: site.site,
    summary: {
      created: summary.created || 0,
      delivered: summary.delivered || 0,
      closed: summary.closed || 0,
      avgCloseHours: summary.avgCloseMs ? Math.round((summary.avgCloseMs / 3600000) * 10) / 10 : null,
    },
    created: norm(created),
    delivered: norm(delivered),
    closed: norm(closed),
    previousOpen: norm(previousOpen),
    generatedAt: Date.now(),
  };
}

module.exports = (route) => {
  route('GET', '/api/reports/daily', {}, async (ctx) => {
    const user = ctx.user;
    const key = `report:daily:${user.role}:${(user.allowedSites || []).join(',')}:${ctx.query.date || ''}:${ctx.query.site || ''}`;
    return cache.wrap(key, 20 * 1000, () => buildReport(user, ctx.query.date, ctx.query.site || ''));
  });

  route('GET', '/api/reports/daily.csv', { action: 'export' }, async (ctx) => {
    const report = await buildReport(ctx.user, ctx.query.date, ctx.query.site || '');
    const fmt = (ms) => (ms ? new Date(ms + 3 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19) : '');

    const rows = [];
    for (const r of report.created) rows.push(['إنشاء', r.wo_number, r.site_name, r.department, r.contractor_name, r.status, fmt(r.created_at), fmt(r.delivered_at), fmt(r.closed_at), r.description]);
    for (const r of report.delivered) rows.push(['تسليم', r.wo_number, r.site_name, r.department, r.contractor_name, r.status, fmt(r.created_at), fmt(r.delivered_at), fmt(r.closed_at), `تم التسليم إلى: ${r.delivered_to || ''}`]);
    for (const r of report.closed) rows.push(['إغلاق', r.wo_number, r.site_name, r.department, r.contractor_name, r.status, fmt(r.created_at), fmt(r.delivered_at), fmt(r.closed_at), r.description]);
    for (const r of report.previousOpen) rows.push(['سابق مفتوح', r.wo_number, r.site_name, r.department, r.contractor_name, r.status, fmt(r.created_at), fmt(r.delivered_at), fmt(r.closed_at), r.description]);

    const csv = util.toCsv(
      ['نوع النشاط', 'رقم أمر العمل', 'الموقع', 'القسم', 'المقاول', 'الحالة', 'تاريخ الإنشاء', 'تاريخ التسليم', 'تاريخ الإغلاق', 'ملاحظات'],
      rows,
    );
    ctx.res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="daily-report-${report.date}.csv"`,
      'Content-Length': Buffer.byteLength(csv),
      'Cache-Control': 'no-store',
    });
    ctx.res.end(csv);
    await audit(ctx.user, 'تصدير التقرير اليومي', 'report', null, report.date, ctx.ip);
  });

  async function buildMonthlyReport(user, requestedMonth, requestedSite, requestedDept) {
    const fallbackMonth = util.todayKey().slice(0, 7);
    const month = /^\d{4}-\d{2}$/.test(String(requestedMonth || '')) ? String(requestedMonth) : fallbackMonth;
    const [yStr, mStr] = month.split('-');
    const year = Number(yStr);
    const mon = Number(mStr);
    const start = Date.parse(`${month}-01T00:00:00+03:00`);
    const nextMonth = mon === 12 ? `${year + 1}-01-01` : `${year}-${String(mon + 1).padStart(2, '0')}-01`;
    const end = Date.parse(`${nextMonth}T00:00:00+03:00`) - 1;
    const site = siteFilter(user, requestedSite);
    const base = `w.archived = 0${site.sql}`;

    const rows = await db.prepare(`
      SELECT
        w.id, w.wo_number, w.site_id, s.name_ar AS site_name,
        w.department, w.department_en, w.location, w.location_en,
        w.office, w.office_en, w.description, w.description_en,
        w.status, w.priority, w.created_at, w.delivered_at, w.delivered_to, w.closed_at,
        c.name AS contractor_name
      FROM work_orders w
      LEFT JOIN sites s ON s.id = w.site_id
      LEFT JOIN contractors c ON c.id = w.contractor_id
      WHERE ${base} AND w.created_at BETWEEN ? AND ?
      ORDER BY w.created_at ASC
    `).all(...site.params, start, end);

    const normDept = (d) => departments.canonicalDepartment(d) || d || 'غير محدد';
    const allDeptsSet = new Set();
    const mapped = rows.map((r) => {
      const dept = normDept(r.department);
      allDeptsSet.add(dept);
      return { ...r, department: dept };
    });

    const deptFilter = requestedDept ? normDept(requestedDept) : '';
    const filtered = deptFilter ? mapped.filter((r) => r.department === deptFilter) : mapped;

    const attByWo = new Map();
    if (filtered.length) {
      const chunkSize = 200;
      for (let i = 0; i < filtered.length; i += chunkSize) {
        const ids = filtered.slice(i, i + chunkSize).map((r) => r.id);
        const atts = await db.prepare(`
          SELECT id, entity_id, original_name, mime, size, uploaded_by, created_at, category
          FROM attachments
          WHERE entity_type = 'work_order' AND entity_id IN (${ids.map(() => '?').join(',')})
          ORDER BY created_at DESC, id DESC
        `).all(...ids);
        for (const a of atts) {
          if (!attByWo.has(a.entity_id)) {
            attByWo.set(a.entity_id, { wo_sheet: null, before: null, after: null, other: [] });
          }
          const bucket = attByWo.get(a.entity_id);
          if (a.category === 'wo_sheet' && !bucket.wo_sheet) bucket.wo_sheet = a;
          else if (a.category === 'before' && !bucket.before) bucket.before = a;
          else if (a.category === 'after' && !bucket.after) bucket.after = a;
          else bucket.other.push(a);
        }
      }
    }

    const deptMap = new Map();
    let totalClosed = 0;
    let totalComplete = 0;

    const orders = filtered.map((r) => {
      const files = attByWo.get(r.id) || { wo_sheet: null, before: null, after: null, other: [] };
      const slotsCount = (files.wo_sheet ? 1 : 0) + (files.before ? 1 : 0) + (files.after ? 1 : 0);
      const isComplete = slotsCount === 3;
      const isClosed = r.status === 'closed';
      if (isClosed) totalClosed++;
      if (isComplete) totalComplete++;

      if (!deptMap.has(r.department)) {
        deptMap.set(r.department, { department: r.department, total: 0, closed: 0, open: 0, complete: 0, incomplete: 0 });
      }
      const d = deptMap.get(r.department);
      d.total++;
      if (isClosed) d.closed++; else d.open++;
      if (isComplete) d.complete++; else d.incomplete++;

      return { ...r, files, slotsCount, isComplete };
    });

    const deptSummary = Array.from(deptMap.values()).sort((a, b) => b.total - a.total);
    const availableDepartments = Array.from(allDeptsSet).sort((a, b) => a.localeCompare(b, 'ar'));

    return {
      month,
      site: site.site,
      department: deptFilter || null,
      availableDepartments,
      departments: deptSummary,
      summary: {
        total: orders.length,
        closed: totalClosed,
        open: orders.length - totalClosed,
        complete: totalComplete,
        incomplete: orders.length - totalComplete,
        departmentsCount: deptSummary.length,
      },
      orders,
      generatedAt: Date.now(),
    };
  }

  route('GET', '/api/reports/monthly', {}, async (ctx) => {
    return buildMonthlyReport(ctx.user, ctx.query.month, ctx.query.site || '', ctx.query.department || '');
  });

  route('GET', '/api/reports/monthly.csv', { action: 'export' }, async (ctx) => {
    const report = await buildMonthlyReport(ctx.user, ctx.query.month, ctx.query.site || '', ctx.query.department || '');
    const fmt = (ms) => (ms ? new Date(ms + 3 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19) : '');
    const rows = report.orders.map((r) => [
      r.department,
      r.wo_number,
      r.site_name || r.site_id,
      r.location || '',
      r.contractor_name || '',
      r.status,
      fmt(r.created_at),
      fmt(r.closed_at),
      r.files.wo_sheet ? 'نعم' : 'لا',
      r.files.before ? 'نعم' : 'لا',
      r.files.after ? 'نعم' : 'لا',
      `${r.slotsCount}/3`,
      r.description || '',
    ]);
    const csv = util.toCsv(
      ['القسم', 'رقم أمر العمل', 'الموقع', 'الموقع الداخلي', 'المقاول', 'الحالة', 'تاريخ الإنشاء', 'تاريخ الإغلاق', 'ورقة أمر العمل موقعة', 'قبل', 'بعد', 'الاكتمال', 'الوصف'],
      rows,
    );
    ctx.res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="monthly-report-${report.month}.csv"`,
      'Content-Length': Buffer.byteLength(csv),
      'Cache-Control': 'no-store',
    });
    ctx.res.end(csv);
    await audit(ctx.user, 'تصدير التقرير الشهري', 'report', null, report.month, ctx.ip);
  });
};
