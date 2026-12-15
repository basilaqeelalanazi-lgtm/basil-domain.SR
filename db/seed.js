'use strict';

const { db, tx } = require('./index');
const config = require('../server/config');
const { hashPassword } = require('../server/auth');
const { SITES } = require('../server/constants');

async function seed({ adminPassword = config.DEFAULT_ADMIN_PASSWORD, quiet = false } = {}) {
  const log = (msg) => { if (!quiet) console.log(msg); };

  await tx(async () => {
    const siteCount = (await db.prepare('SELECT COUNT(*) AS c FROM sites').get()).c;
    if (!siteCount) {
      const ins = db.prepare('INSERT INTO sites (id, name_ar, name_en) VALUES (?, ?, ?)');
      for (const s of SITES) await ins.run(s.id, s.nameAr, s.nameEn);
      log('[seed] sites created');
    }

    const defaults = {
      sla_days: String(config.SLA_DAYS),
      contract_warn_days: String(config.CONTRACT_WARN_DAYS),
      app_name: 'نظام إدارة الصيانة وأوامر العمل',
    };
    const insSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(defaults)) await insSetting.run(k, v);

    const userCount = (await db.prepare('SELECT COUNT(*) AS c FROM users').get()).c;
    if (!userCount) {
      const now = Date.now();
      (await db.prepare(`INSERT INTO users (username, password_hash, name, position, role, active, allowed_sites, must_change_password, created_at, updated_at, allowed_sections)
                  VALUES (?, ?, ?, ?, 'admin', 1, 'Eye,Dhahran', 1, ?, ?, 'dashboard,work-orders,contractors,contracts,visits,reports,activity,users,import-legacy')`)
        .run('admin', hashPassword(adminPassword), 'مدير النظام', 'مدير النظام', now, now));
      log(`[seed] admin user created (username: admin)`);
      if (!config.IS_TEST) {
        log(`[seed] IMPORTANT: change the default admin password after first login.`);
      }
    }
  });
}

module.exports = { seed };

if (require.main === module) {
  const { init, close } = require('./index');
  (async () => {
    await init();
    await seed();
    await close();
    console.log('[seed] done');
  })().catch((err) => { console.error('[seed]', err.message); process.exit(1); });
}
