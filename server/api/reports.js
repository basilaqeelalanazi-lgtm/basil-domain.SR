'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const drive = require('../drive');
const { db } = require('../../db');
const util = require('../util');
const perms = require('../permissions');
const { audit } = require('../audit');
const { cache } = require('../cache');
const departments = require('../departments');
const { buildWordReport, ARABIC_MONTHS } = require('../docxReport');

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

  async function readAttachmentBuffer(att) {
    if (!att || !att.id) return null;
    const row = await db.prepare('SELECT stored_name, data FROM attachments WHERE id = ?').get(att.id);
    if (!row) return null;
    if (row.stored_name && row.stored_name.startsWith('gdrive:')) {
      const res = await drive.download(row.stored_name.slice(7));
      return res && res.buf ? res.buf : null;
    }
    if (row.data) return Buffer.from(row.data);
    if (row.stored_name) {
      const filePath = path.join(config.UPLOADS_DIR, row.stored_name);
      if (fs.existsSync(filePath)) return fs.readFileSync(filePath);
    }
    return null;
  }

  // أرشيف هرمي: السنة ← المنشأة ← الأقسام ← الشهر
  route('GET', '/api/reports/archive', {}, async (ctx) => {
    if (!perms.canSection(ctx.user, 'word-reports')) {
      throw util.forbidden('هذه الميزة متاحة فقط لمدير ميثاق أو من لديه صلاحية تقارير Word.');
    }
    const site = siteFilter(ctx.user, ctx.query.site || '');
    const rows = await db.prepare(`
      SELECT w.id, w.site_id, s.name_ar AS site_name, w.department, w.created_at
      FROM work_orders w
      LEFT JOIN sites s ON s.id = w.site_id
      WHERE w.archived = 0${site.sql}
      ORDER BY w.created_at DESC
    `).all(...site.params);

    const hasBefore = new Set();
    const hasAfter = new Set();
    if (rows.length) {
      const chunkSize = 250;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const ids = rows.slice(i, i + chunkSize).map((r) => r.id);
        const atts = await db.prepare(`
          SELECT entity_id, category
          FROM attachments
          WHERE entity_type = 'work_order'
            AND category IN ('before', 'after')
            AND mime LIKE 'image/%'
            AND entity_id IN (${ids.map(() => '?').join(',')})
        `).all(...ids);
        for (const a of atts) {
          if (a.category === 'before') hasBefore.add(a.entity_id);
          if (a.category === 'after') hasAfter.add(a.entity_id);
        }
      }
    }

    const yearsMap = new Map();
    const monthKey = (ms) => new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 7);
    const monthLabel = (ym) => {
      const [y, m] = ym.split('-');
      return `${ARABIC_MONTHS[Number(m)] || m} ${y}`;
    };

    for (const r of rows) {
      if (!r.created_at) continue;
      const ym = monthKey(Number(r.created_at));
      const year = Number(ym.slice(0, 4));
      const sId = r.site_id || 'Unknown';
      const sName = r.site_name || sId;
      const dept = departments.canonicalDepartment(r.department) || r.department || 'غير محدد';
      const wb = hasBefore.has(r.id) ? 1 : 0;
      const wa = hasAfter.has(r.id) ? 1 : 0;

      if (!yearsMap.has(year)) {
        yearsMap.set(year, { year, totalOrders: 0, facilities: new Map() });
      }
      const yObj = yearsMap.get(year);
      yObj.totalOrders += 1;

      if (!yObj.facilities.has(sId)) {
        yObj.facilities.set(sId, { siteId: sId, siteName: sName, totalOrders: 0, months: new Map(), departments: new Map() });
      }
      const fObj = yObj.facilities.get(sId);
      fObj.totalOrders += 1;

      if (!fObj.months.has(ym)) {
        fObj.months.set(ym, { month: ym, label: monthLabel(ym), count: 0, withBefore: 0, withAfter: 0 });
      }
      const fm = fObj.months.get(ym);
      fm.count += 1;
      fm.withBefore += wb;
      fm.withAfter += wa;

      if (!fObj.departments.has(dept)) {
        fObj.departments.set(dept, { department: dept, totalOrders: 0, months: new Map() });
      }
      const dObj = fObj.departments.get(dept);
      dObj.totalOrders += 1;

      if (!dObj.months.has(ym)) {
        dObj.months.set(ym, { month: ym, label: monthLabel(ym), count: 0, withBefore: 0, withAfter: 0 });
      }
      const dm = dObj.months.get(ym);
      dm.count += 1;
      dm.withBefore += wb;
      dm.withAfter += wa;
    }

    const years = Array.from(yearsMap.values())
      .sort((a, b) => b.year - a.year)
      .map((y) => ({
        year: y.year,
        totalOrders: y.totalOrders,
        facilities: Array.from(y.facilities.values())
          .sort((a, b) => a.siteName.localeCompare(b.siteName, 'ar'))
          .map((f) => ({
            siteId: f.siteId,
            siteName: f.siteName,
            totalOrders: f.totalOrders,
            months: Array.from(f.months.values()).sort((a, b) => b.month.localeCompare(a.month)),
            departments: Array.from(f.departments.values())
              .sort((a, b) => b.totalOrders - a.totalOrders)
              .map((d) => ({
                department: d.department,
                totalOrders: d.totalOrders,
                months: Array.from(d.months.values()).sort((a, b) => b.month.localeCompare(a.month)),
              })),
          })),
      }));

    return { years, generatedAt: Date.now() };
  });

  // تصدير تقرير Word (.docx) بصور قبل وبعد (3 أوامر عمل لكل صفحة)
  route('GET', '/api/reports/monthly.docx', {}, async (ctx) => {
    if (!perms.canSection(ctx.user, 'word-reports')) {
      throw util.forbidden('هذه الميزة متاحة فقط لمدير ميثاق أو من لديه صلاحية تقارير Word.');
    }
    const report = await buildMonthlyReport(ctx.user, ctx.query.month, ctx.query.site || '', ctx.query.department || '');
    const [yearStr, monStr] = report.month.split('-');
    const yearNum = Number(yearStr);
    const monNum = Number(monStr);
    const monthName = ARABIC_MONTHS[monNum] || monStr;

    let siteName = 'جميع المنشآت';
    if (report.site) {
      const siteRow = await db.prepare('SELECT name_ar FROM sites WHERE id = ?').get(report.site);
      siteName = (siteRow && siteRow.name_ar) || report.site;
    }

    const buf = await buildWordReport({
      siteId: report.site || '',
      siteName,
      month: report.month,
      year: yearNum,
      department: report.department || '',
      orders: report.orders,
      getAttachmentBuffer: readAttachmentBuffer,
    });

    const deptLabelText = report.department ? report.department : 'جميع الأقسام';
    const fileName = `تقرير أوامر العمل - ${siteName} - ${deptLabelText} - ${monthName} ${yearNum}.docx`;
    const safeAscii = `work-orders-${report.site || 'all'}-${report.month}.docx`;

    ctx.res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
    });
    ctx.res.end(buf);
    await audit(ctx.user, 'تصدير تقرير Word', 'report', null, `${siteName} | ${deptLabelText} | ${report.month}`, ctx.ip);
  });

  // قائمة التقارير المولّدة والمحفوظة في Google Drive
  route('GET', '/api/reports/generated', {}, async (ctx) => {
    if (!perms.canSection(ctx.user, 'word-reports')) {
      throw util.forbidden('هذه الميزة متاحة فقط لمدير ميثاق أو من لديه صلاحية تقارير Word.');
    }
    const allowed = perms.allowedSites(ctx.user);
    const requestedSite = ctx.query.site || '';
    let sql = 'SELECT * FROM generated_reports WHERE 1=1';
    const params = [];
    if (requestedSite) {
      if (allowed !== null && !allowed.includes(requestedSite)) throw util.forbidden();
      sql += ' AND site_id = ?';
      params.push(requestedSite);
    } else if (allowed !== null) {
      if (!allowed.length) return { items: [], driveConfigured: drive.hasCredentials() };
      sql += ` AND (site_id IS NULL OR site_id IN (${allowed.map(() => '?').join(',')}))`;
      params.push(...allowed);
    }
    sql += ' ORDER BY year DESC, month DESC, created_at DESC';
    const items = await db.prepare(sql).all(...params);
    return { items, driveConfigured: drive.hasCredentials(), generatedAt: Date.now() };
  });

  // توليد تقرير Word جديد بناءً على صور قبل/بعد التي رفعها الفني وحفظه في Google Drive وإضافته للتقارير
  route('POST', '/api/reports/generated', {}, async (ctx) => {
    if (!perms.canSection(ctx.user, 'word-reports')) {
      throw util.forbidden('هذه الميزة متاحة فقط لمدير ميثاق أو من لديه صلاحية تقارير Word.');
    }
    const body = await ctx.json();
    const today = util.todayKey();
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;

    let dateFrom = dateRe.test(String(body.dateFrom || '')) ? String(body.dateFrom) : '';
    let dateTo = dateRe.test(String(body.dateTo || '')) ? String(body.dateTo) : '';

    // توافق خلفي مع (month / dayStart / dayEnd) إن أُرسلت
    if (!dateFrom || !dateTo) {
      const fallbackMonth = today.slice(0, 7);
      const month = /^\d{4}-\d{2}$/.test(String(body.month || '')) ? String(body.month) : fallbackMonth;
      const [yStr, mStr] = month.split('-');
      const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
      const dStart = Math.max(1, Math.min(lastDay, util.toInt(body.dayStart, 1)));
      const dEnd = Math.max(dStart, Math.min(lastDay, util.toInt(body.dayEnd, lastDay)));
      dateFrom = `${month}-${String(dStart).padStart(2, '0')}`;
      dateTo = `${month}-${String(dEnd).padStart(2, '0')}`;
    }

    if (dateFrom > dateTo) {
      const tmp = dateFrom;
      dateFrom = dateTo;
      dateTo = tmp;
    }

    const startMs = Date.parse(`${dateFrom}T00:00:00+03:00`);
    const endMs = Date.parse(`${dateTo}T23:59:59.999+03:00`);
    const yearNum = Number(dateFrom.slice(0, 4));
    const monthKey = dateFrom.slice(0, 7);
    const monNum = Number(dateFrom.slice(5, 7));
    const dayStart = Number(dateFrom.slice(8, 10));
    const dayEnd = Number(dateTo.slice(8, 10));
    const monthName = ARABIC_MONTHS[monNum] || dateFrom.slice(5, 7);

    const isFullYear = (
      dateFrom === `${yearNum}-01-01`
      && dateTo === `${yearNum}-12-31`
    );
    const isSameFullMonth = (
      !isFullYear
      && dateFrom.slice(0, 7) === dateTo.slice(0, 7)
      && dayStart === 1
      && dayEnd === new Date(yearNum, monNum, 0).getDate()
    );
    // إذا كان شهراً كاملاً: يبقى الغلاف "شهر ديسمبر 2026"
    // إذا كان سنة كاملة: يصبح الغلاف "سنة 2026"
    // إذا كان نطاقاً مخصصاً: يصبح الغلاف "من YYYY-MM-DD إلى YYYY-MM-DD" بدون كلمة "شهر"
    const coverPeriodLabel = isFullYear
      ? `سنة ${yearNum}`
      : isSameFullMonth
        ? ''
        : (dateFrom === dateTo ? `بتاريخ ${dateFrom}` : `من ${dateFrom} إلى ${dateTo}`);
    const periodLabel = isFullYear
      ? `سنة ${yearNum}`
      : isSameFullMonth
        ? `${monthName} ${yearNum}`
        : (dateFrom === dateTo ? `بتاريخ ${dateFrom}` : `من ${dateFrom} إلى ${dateTo}`);

    const requestedSite = String(body.site || '').trim();
    const requestedDept = String(body.department || '').trim();
    const site = siteFilter(ctx.user, requestedSite);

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
      WHERE w.archived = 0${site.sql} AND w.created_at BETWEEN ? AND ?
      ORDER BY w.created_at ASC
    `).all(...site.params, startMs, endMs);

    const normDept = (d) => departments.canonicalDepartment(d) || d || 'غير محدد';
    const mapped = rows.map((r) => ({ ...r, department: normDept(r.department) }));
    const deptFilter = requestedDept ? normDept(requestedDept) : '';
    const ordersInRange = deptFilter ? mapped.filter((r) => r.department === deptFilter) : mapped;

    if (!ordersInRange.length) {
      throw util.badRequest(`لا توجد أوامر عمل في الفترة (${periodLabel}).`);
    }

    const attByWo = new Map();
    const chunkSize = 200;
    for (let i = 0; i < ordersInRange.length; i += chunkSize) {
      const ids = ordersInRange.slice(i, i + chunkSize).map((r) => r.id);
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

    const orders = ordersInRange.map((r) => ({
      ...r,
      files: attByWo.get(r.id) || { wo_sheet: null, before: null, after: null, other: [] },
    }));

    let siteName = 'جميع المنشآت';
    if (requestedSite) {
      const siteRow = await db.prepare('SELECT name_ar FROM sites WHERE id = ?').get(requestedSite);
      siteName = (siteRow && siteRow.name_ar) || requestedSite;
    }

    let imagesCount = 0;
    for (const o of orders) {
      if (o.files && o.files.before && String(o.files.before.mime || '').startsWith('image/')) imagesCount += 1;
      if (o.files && o.files.after && String(o.files.after.mime || '').startsWith('image/')) imagesCount += 1;
    }

    const buf = await buildWordReport({
      siteId: requestedSite || '',
      siteName,
      month: monthKey,
      year: yearNum,
      department: deptFilter || '',
      periodLabel: coverPeriodLabel,
      orders,
      getAttachmentBuffer: readAttachmentBuffer,
    });

    const deptLabelText = deptFilter ? deptFilter : 'جميع الأقسام';
    const title = `تقرير أوامر العمل - ${siteName} - ${deptLabelText} - ${periodLabel}`;
    const fileName = `${title}.docx`;

    if (!drive.hasCredentials()) {
      throw new util.HttpError(503, 'الحفظ التلقائي غير مفعّل حالياً. تواصل مع مدير النظام.', 'drive_not_configured');
    }

    const driveFolderParts = isFullYear
      ? ['تقارير أوامر العمل', String(yearNum), siteName]
      : ['تقارير أوامر العمل', String(yearNum), siteName, monthName];
    const targetFolderId = await drive.ensureFolderPath(driveFolderParts);
    const uploaded = await drive.uploadFile({
      buffer: buf,
      name: fileName,
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      folderId: targetFolderId,
      appProperties: {
        entityType: 'generated_report',
        year: String(yearNum),
        month: monthKey,
        dateFrom,
        dateTo,
        siteId: requestedSite || 'all',
        department: deptFilter || 'all',
        createdBy: String(ctx.user.username).slice(0, 100),
      },
    });
    if (!uploaded || !uploaded.id) throw new Error('تعذر حفظ ملف التقرير. حاول مرة أخرى.');
    const driveFileId = uploaded.id;
    const driveWebLink = uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`;

    const siteIdVal = requestedSite || null;
    const deptVal = deptFilter || null;
    const now = Date.now();
    const info = await db.prepare(`
      INSERT INTO generated_reports
        (title, year, month, site_id, site_name, department, day_start, day_end, orders_count, images_count, file_name, file_size, drive_file_id, drive_web_link, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      title, yearNum, monthKey, siteIdVal, siteName, deptVal,
      dayStart, dayEnd, orders.length, imagesCount, fileName, buf.length,
      driveFileId, driveWebLink, ctx.user.username, now,
    );

    let newId = Number(info.lastInsertRowid);
    if (!newId || newId <= 0) {
      const inserted = await db.prepare('SELECT id FROM generated_reports WHERE drive_file_id = ? ORDER BY id DESC LIMIT 1').get(driveFileId);
      newId = inserted ? Number(inserted.id) : 0;
    }

    // حذف أي نسخة سابقة مطابقة لنفس (السنة + الشهر + الموقع + القسم) من التخزين السحابي ومن القائمة
    let replacedCount = 0;
    if (newId > 0) {
      const matchClauses = ['year = ?', 'month = ?', 'id <> ?', '(drive_file_id IS NULL OR drive_file_id <> ?)'];
      const matchParams = [yearNum, monthKey, newId, driveFileId];
      if (siteIdVal === null) matchClauses.push('site_id IS NULL');
      else { matchClauses.push('site_id = ?'); matchParams.push(siteIdVal); }
      if (deptVal === null) matchClauses.push('department IS NULL');
      else { matchClauses.push('department = ?'); matchParams.push(deptVal); }

      const oldRows = await db.prepare(
        `SELECT id, drive_file_id FROM generated_reports WHERE ${matchClauses.join(' AND ')}`,
      ).all(...matchParams);

      for (const old of oldRows) {
        await db.prepare('DELETE FROM generated_reports WHERE id = ?').run(old.id);
        if (old.drive_file_id && old.drive_file_id !== driveFileId) {
          try { await drive.deleteFile(old.drive_file_id); } catch (err) {
            console.error('[reports] تعذر حذف النسخة السابقة من Drive:', err.message);
          }
        }
        replacedCount += 1;
      }
    }

    const saved = newId > 0 ? await db.prepare('SELECT * FROM generated_reports WHERE id = ?').get(newId) : null;
    await audit(
      ctx.user,
      replacedCount ? 'تحديث واستبدال تقرير Word' : 'توليد وحفظ تقرير Word',
      'report',
      saved ? saved.id : null,
      `${title} (${orders.length} طلب، ${imagesCount} صورة${replacedCount ? `، استبدل ${replacedCount}` : ''})`,
      ctx.ip,
    );
    return {
      report: saved,
      replacedCount,
      message: replacedCount
        ? `تم إنشاء التقرير واستبدال النسخة السابقة بنجاح (${orders.length} أمر عمل · ${imagesCount} صورة).`
        : `تم إنشاء التقرير وحفظه بنجاح (${orders.length} أمر عمل · ${imagesCount} صورة).`,
    };
  });

  // تحميل تقرير محفوظ مباشرة من التخزين السحابي
  route('GET', '/api/reports/generated/:id/download', {}, async (ctx) => {
    if (!perms.canSection(ctx.user, 'word-reports')) {
      throw util.forbidden('هذه الميزة متاحة فقط لمدير ميثاق أو من لديه صلاحية تقارير Word.');
    }
    const row = await db.prepare('SELECT * FROM generated_reports WHERE id = ?').get(util.toInt(ctx.params.id));
    if (!row) throw util.notFound('التقرير غير موجود.');
    if (row.site_id && !perms.canSite(ctx.user, row.site_id)) throw util.forbidden();
    if (!row.drive_file_id) throw util.notFound('ملف التقرير غير متوفر.');

    const { buf } = await drive.download(row.drive_file_id);
    const safeAscii = `report-${row.id}-${row.month}.docx`;
    ctx.res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
    });
    ctx.res.end(buf);
  });

  // حذف تقرير محفوظ من القائمة ومن Google Drive
  route('DELETE', '/api/reports/generated/:id', {}, async (ctx) => {
    if (!perms.canSection(ctx.user, 'word-reports')) {
      throw util.forbidden('هذه الميزة متاحة فقط لمدير ميثاق أو من لديه صلاحية تقارير Word.');
    }
    const row = await db.prepare('SELECT * FROM generated_reports WHERE id = ?').get(util.toInt(ctx.params.id));
    if (!row) throw util.notFound('التقرير غير موجود.');
    if (row.site_id && !perms.canSite(ctx.user, row.site_id)) throw util.forbidden();

    await db.prepare('DELETE FROM generated_reports WHERE id = ?').run(row.id);
    if (row.drive_file_id) {
      try { await drive.deleteFile(row.drive_file_id); } catch (err) {
        console.error('[reports] تعذر حذف التقرير من Drive:', err.message);
      }
    }
    await audit(ctx.user, 'حذف تقرير Word محفوظ', 'report', row.id, row.title, ctx.ip);
    return { success: true, message: 'تم حذف التقرير.' };
  });
};
