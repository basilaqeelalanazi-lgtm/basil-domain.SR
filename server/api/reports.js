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
};
