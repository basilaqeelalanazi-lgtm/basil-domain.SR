'use strict';

const { db } = require('../../db');
const util = require('../util');
const { audit } = require('../audit');

module.exports = (route) => {
  route('GET', '/api/activity', { action: 'activity.view' }, async (ctx) => {
    const q = ctx.query;
    const page = Math.max(1, util.toInt(q.page, 1));
    const size = util.clamp(util.toInt(q.size, 50), 1, 200);

    const where = [];
    const params = [];
    if (q.username) { where.push('username = ?'); params.push(util.cleanStr(q.username, 60)); }
    if (q.entityType) { where.push('entity_type = ?'); params.push(util.cleanStr(q.entityType, 30)); }
    if (util.isDateStr(q.from)) { where.push('at >= ?'); params.push(Date.parse(q.from + 'T00:00:00+03:00')); }
    if (util.isDateStr(q.to)) { where.push('at <= ?'); params.push(Date.parse(q.to + 'T23:59:59+03:00')); }
    const text = util.cleanStr(q.q, 100);
    if (text) {
      const like = util.safeLike(text);
      where.push(`(action LIKE ? ESCAPE '\\' OR details LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\')`);
      params.push(like, like, like, like);
    }
    const whereSql = where.length ? where.join(' AND ') : '1=1';

    const total = ((await db.prepare(`SELECT COUNT(*) AS c FROM audit_log WHERE ${whereSql}`).get(...params)).c);
    const items = (await db.prepare(`
      SELECT * FROM audit_log WHERE ${whereSql} ORDER BY at DESC, id DESC LIMIT ? OFFSET ?
    `).all(...params, size, (page - 1) * size));

    const users = ((await db.prepare(`SELECT DISTINCT username FROM audit_log WHERE username IS NOT NULL ORDER BY username`).all()).map((r) => r.username));

    return { items, total, page, size, pages: Math.max(1, Math.ceil(total / size)), users };
  });

  route('DELETE', '/api/activity', { action: 'activity.delete' }, async (ctx) => {
    const rawIds = util.cleanStr(ctx.query.ids, 2000);
    if (rawIds) {
      const ids = rawIds.split(',')
        .map((s) => util.toInt(s.trim(), 0))
        .filter((n) => n > 0)
        .slice(0, 500);
      if (!ids.length) throw util.badRequest('لم يتم تحديد أي سجل.');
      const marks = ids.map(() => '?').join(',');
      const before = (await db.prepare(`SELECT COUNT(*) AS c FROM audit_log WHERE id IN (${marks})`).get(...ids)).c;
      (await db.prepare(`DELETE FROM audit_log WHERE id IN (${marks})`).run(...ids));
      await audit(ctx.user, 'حذف سجلات نشاط', 'activity', null, `حذف ${before} سجل`, ctx.ip);
      return { success: true, message: `تم حذف ${before} سجل.` };
    }
    const before = (await db.prepare('SELECT COUNT(*) AS c FROM audit_log').get()).c;
    (await db.prepare('DELETE FROM audit_log').run());
    await audit(ctx.user, 'مسح سجل النشاط', 'activity', null, `حذف ${before} سجل`, ctx.ip);
    return { success: true, message: `تم مسح سجل النشاط (${before} سجل).` };
  });

  route('DELETE', '/api/activity/:id', { action: 'activity.delete' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const row = (await db.prepare('SELECT id FROM audit_log WHERE id = ?').get(id));
    if (!row) throw util.notFound('السجل غير موجود.');
    (await db.prepare('DELETE FROM audit_log WHERE id = ?').run(id));
    await audit(ctx.user, 'حذف سجل نشاط', 'activity', id, `سجل #${id}`, ctx.ip);
    return { success: true, message: 'تم حذف السجل.' };
  });
};
