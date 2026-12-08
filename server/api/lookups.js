'use strict';

const { db } = require('../../db');
const { cache } = require('../cache');
const util = require('../util');

module.exports = (route) => {
  route('GET', '/api/lookups', {}, async (ctx) => {
    const user = ctx.user;
    const key = `lookups:${user.role}:${(user.allowedSites || []).join(',')}`;
    return cache.wrap(key, 60 * 1000, async () => {
      const contractors = (await db.prepare(`
        SELECT id, name, company, status FROM contractors
        WHERE status <> 'archived' ORDER BY name COLLATE NOCASE
      `).all());

      const contracts = (await db.prepare(`
        SELECT c.id, c.number, c.title, c.contractor_id, c.status, c.end_date
        FROM contracts c WHERE c.status <> 'archived' ORDER BY c.number
      `).all());

      const users = ((await db.prepare(`
        SELECT name FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE
      `).all()).map((r) => r.name));

      const departments = ((await db.prepare(`
        SELECT DISTINCT department AS value FROM work_orders WHERE department IS NOT NULL AND department <> ''
      `).all()).map((r) => r.value));

      return {
        contractors,
        contracts,
        users,
        departments,
      };
    });
  });

  route('GET', '/api/sites', {}, async () => {
    return (await db.prepare('SELECT * FROM sites').all());
  });

  route('GET', '/api/health', { public: true }, async () => {
    // يلمس القاعدة عمداً: نبضة cron تمنع سكون Render وتمنع إيقاف Supabase بسبب الخمول.
    let dbUp = true;
    try {
      await db.prepare('SELECT 1 AS ok').get();
    } catch {
      dbUp = false;
    }
    return { ok: dbUp, db: dbUp ? 'up' : 'down', version: '2.0.0', time: Date.now() };
  });
};
