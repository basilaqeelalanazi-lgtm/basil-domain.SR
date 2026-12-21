'use strict';

const config = require('../config');
const { db } = require('../../db');
const util = require('../util');
const perms = require('../permissions');
const constants = require('../constants');
const { cache } = require('../cache');

function dayKey(ms) {
  return new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function parsePeriod(query) {
  const today = util.todayKey();
  let to = util.isDateStr(query.to) ? query.to : today;
  let from = util.isDateStr(query.from) ? query.from : null;
  if (!from) {
    const days = util.clamp(util.toInt(query.days, 30), 1, 365);
    from = new Date(Date.parse(to + 'T00:00:00Z') - (days - 1) * 86400000).toISOString().slice(0, 10);
  }
  if (Date.parse(from) > Date.parse(to)) [from, to] = [to, from];
  const fromMs = Date.parse(from + 'T00:00:00+03:00');
  const toMs = Date.parse(to + 'T23:59:59+03:00');
  return { from, to, fromMs, toMs };
}

function siteClause(user, alias = 'w') {
  const sites = perms.allowedSites(user);
  if (sites === null) return { sql: '', params: [] };
  if (!sites.length) return { sql: ' AND 0', params: [] };
  return { sql: ` AND ${alias}.site_id IN (${sites.map(() => '?').join(',')})`, params: sites };
}

function visitSiteClause(user) {
  const sites = perms.allowedSites(user);
  if (sites === null) return { sql: '', params: [] };
  if (!sites.length) return { sql: ' AND 0', params: [] };
  const likes = sites.map(() => 'v.site_ids LIKE ?');
  return {
    sql: ` AND (v.site_id IN (${sites.map(() => '?').join(',')}) OR ${likes.join(' OR ')})`,
    params: [...sites, ...sites.map((s) => `%,${s},%`)],
  };
}

module.exports = (route) => {
  route('GET', '/api/dashboard', {}, async (ctx) => {
    const user = ctx.user;
    const period = parsePeriod(ctx.query);
    const site = siteClause(user, 'w');
    const vSite = visitSiteClause(user);
    const key = `dash:${user.role}:${(user.allowedSites || []).join(',')}:${period.from}:${period.to}`;

    return cache.wrap(key, 10 * 1000, async () => {
      const now = Date.now();
      const today = util.todayKey();
      const slaMs = config.SLA_DAYS * 86400000;

      const baseWhere = `w.archived = 0${site.sql}`;

      const counts = (await db.prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN w.status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress,
          SUM(CASE WHEN w.status = 'waiting_parts' THEN 1 ELSE 0 END) AS waiting_parts,
          SUM(CASE WHEN w.status = 'waiting_contractor' THEN 1 ELSE 0 END) AS waiting_contractor,
          SUM(CASE WHEN w.status = 'closed' THEN 1 ELSE 0 END) AS closed
        FROM work_orders w WHERE ${baseWhere}
      `).get(...site.params));

      const overdue = ((await db.prepare(`
        SELECT COUNT(*) AS c FROM work_orders w
        WHERE ${baseWhere} AND w.status <> 'closed'
          AND ((w.due_date IS NOT NULL AND w.due_date < ?) OR (w.due_date IS NULL AND w.created_at < ?))
      `).get(...site.params, today, now - slaMs)).c);

      const periodStats = (await db.prepare(`
        SELECT
          SUM(CASE WHEN w.created_at BETWEEN ? AND ? THEN 1 ELSE 0 END) AS created,
          SUM(CASE WHEN w.closed_at BETWEEN ? AND ? THEN 1 ELSE 0 END) AS closed,
          SUM(CASE WHEN w.delivered_at BETWEEN ? AND ? THEN 1 ELSE 0 END) AS delivered
        FROM work_orders w WHERE ${baseWhere}
      `).get(period.fromMs, period.toMs, period.fromMs, period.toMs, period.fromMs, period.toMs, ...site.params));

      const avgClose = ((await db.prepare(`
        SELECT AVG(w.closed_at - w.created_at) AS ms FROM work_orders w
        WHERE ${baseWhere} AND w.closed_at BETWEEN ? AND ? AND w.closed_at > w.created_at
      `).get(...site.params, period.fromMs, period.toMs)).ms);

      const visitsCount = ((await db.prepare(`
        SELECT COUNT(*) AS c FROM visits v
        WHERE v.visit_date BETWEEN ? AND ?
        ${vSite.sql}
      `).get(period.from, period.to, ...vSite.params)).c);

      const contractorsActive = ((await db.prepare(`
        SELECT COUNT(*) AS c FROM contractors WHERE status = 'active'
      `).get()).c);

      const contractsActive = ((await db.prepare(`
        SELECT COUNT(*) AS c FROM contracts
        WHERE status = 'active' AND (end_date IS NULL OR end_date >= ?)
      `).get(today)).c);
      const contractsExpiring = ((await db.prepare(`
        SELECT COUNT(*) AS c FROM contracts
        WHERE status = 'active' AND end_date IS NOT NULL AND end_date >= ? AND end_date <= ?
      `).get(today, util.todayKey(config.CONTRACT_WARN_DAYS))).c);

      const statusBreakdown = constants.STATUSES.map((s) => ({
        status: s.key,
        label: s.ar,
        tone: s.tone,
        count: counts[s.key] || 0,
      }));

      // اتجاه الإنشاء والإغلاق اليومي
      const trendDays = [];
      const fromDate = new Date(period.fromMs);
      const toDate = new Date(period.toMs);
      const totalDays = Math.min(92, Math.floor((toDate - fromDate) / 86400000) + 1);
      const start = new Date(toDate.getTime() - (totalDays - 1) * 86400000);
      for (let i = 0; i < totalDays; i++) {
        trendDays.push(dayKey(start.getTime() + i * 86400000));
      }

      const createdRows = (await db.prepare(`
        SELECT date(w.created_at / 1000, 'unixepoch', '+3 hours') AS day, COUNT(*) AS c
        FROM work_orders w
        WHERE ${baseWhere} AND w.created_at BETWEEN ? AND ?
        GROUP BY day
      `).all(...site.params, start.getTime(), period.toMs));
      const closedRows = (await db.prepare(`
        SELECT date(w.closed_at / 1000, 'unixepoch', '+3 hours') AS day, COUNT(*) AS c
        FROM work_orders w
        WHERE ${baseWhere} AND w.closed_at BETWEEN ? AND ?
        GROUP BY day
      `).all(...site.params, start.getTime(), period.toMs));
      const createdMap = new Map(createdRows.map((r) => [r.day, r.c]));
      const closedMap = new Map(closedRows.map((r) => [r.day, r.c]));
      const trend = trendDays.map((d) => ({
        date: d,
        created: createdMap.get(d) || 0,
        closed: closedMap.get(d) || 0,
      }));

      // زيارات آخر 8 أسابيع
      const visitsTrend = [];
      const weekStart = new Date(Date.parse(today + 'T00:00:00Z') - 6 * 86400000);
      for (let i = 7; i >= 0; i--) {
        const s = new Date(weekStart.getTime() - i * 7 * 86400000);
        const e = new Date(s.getTime() + 6 * 86400000);
        const sKey = s.toISOString().slice(0, 10);
        const eKey = e.toISOString().slice(0, 10);
        const c = ((await db.prepare(`
          SELECT COUNT(*) AS c FROM visits v
          WHERE v.visit_date BETWEEN ? AND ?${vSite.sql}
        `).get(sKey, eKey, ...vSite.params)).c);
        visitsTrend.push({ weekStart: sKey, weekEnd: eKey, count: c });
      }

      const recentOrders = (await db.prepare(`
        SELECT w.id, w.wo_number, w.site_id, w.department, w.department_en, w.description, w.description_en, w.status, w.priority,
               w.created_at, w.due_date, w.contractor_id, c.name AS contractor_name
        FROM work_orders w LEFT JOIN contractors c ON c.id = w.contractor_id
        WHERE ${baseWhere}
        ORDER BY w.created_at DESC LIMIT 6
      `).all(...site.params));

      const recentVisits = (await db.prepare(`
        SELECT v.id, v.visit_date, v.visit_time, v.status, v.work_done, v.contractor_id,
               c.name AS contractor_name, w.wo_number, w.id AS wo_id
        FROM visits v JOIN contractors c ON c.id = v.contractor_id
        LEFT JOIN work_orders w ON w.id = v.work_order_id
        WHERE 1=1${vSite.sql}
        ORDER BY v.visit_date DESC, v.id DESC LIMIT 5
      `).all(...vSite.params));

      const recentActivity = (await db.prepare(`
        SELECT h.id, h.action, h.details, h.username, h.name, h.created_at,
               w.wo_number, w.id AS wo_id
        FROM wo_history h JOIN work_orders w ON w.id = h.work_order_id
        WHERE ${site.sql ? baseWhere : '1=1'}
        ORDER BY h.created_at DESC LIMIT 8
      `).all(...site.params));

      const expiringContracts = (await db.prepare(`
        SELECT c.id, c.number, c.title, c.end_date, c.value, c.status,
               ctr.id AS contractor_id, ctr.name AS contractor_name,
               CAST(julianday(c.end_date) - julianday(?) AS INTEGER) AS days_left
        FROM contracts c JOIN contractors ctr ON ctr.id = c.contractor_id
        WHERE c.status = 'active' AND c.end_date IS NOT NULL AND c.end_date >= ? AND c.end_date <= ?
        ORDER BY c.end_date ASC LIMIT 6
      `).all(today, today, util.todayKey(config.CONTRACT_WARN_DAYS)));

      return {
        period,
        kpis: {
          total: counts.total || 0,
          inProgress: counts.in_progress || 0,
          waitingParts: counts.waiting_parts || 0,
          waitingContractor: counts.waiting_contractor || 0,
          closed: counts.closed || 0,
          overdue,
          createdInPeriod: periodStats.created || 0,
          closedInPeriod: periodStats.closed || 0,
          deliveredInPeriod: periodStats.delivered || 0,
          visitsInPeriod: visitsCount,
          contractorsActive,
          contractsActive,
          contractsExpiring,
          avgCloseHours: avgClose ? Math.round((avgClose / 3600000) * 10) / 10 : null,
        },
        statusBreakdown,
        trend,
        visitsTrend,
        expiringContracts,
        recentOrders,
        recentVisits,
        recentActivity,
        generatedAt: now,
      };
    });
  });
};
