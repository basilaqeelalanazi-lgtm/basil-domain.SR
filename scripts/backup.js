'use strict';

/**
 * نسخة احتياطية متسقة أثناء التشغيل.
 * SQLite: VACUUM INTO.
 * PostgreSQL (Supabase): استخدم لوحة Supabase → Database → Backups،
 * أو pg_dump إن توفر محلياً.
 *
 * الاستخدام:
 *   npm run backup            # إلى backups/sraco-<timestamp>.db
 *   node scripts/backup.js D:\Backups
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../server/config');
const { db, init, close } = require('../db');

(async () => {
  await init();
  if (db.dialect === 'pg') {
    console.error('[backup] قاعدة PostgreSQL: خُذ النسخة من Supabase → Database → Backups، أو استخدم pg_dump.');
    await close();
    process.exit(1);
  }

  const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(config.ROOT, 'backups');
  fs.mkdirSync(targetDir, { recursive: true });

  const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
  const dest = path.join(targetDir, `sraco-${stamp}.db`);

  const quoted = dest.replace(/'/g, "''");
  await db.exec(`VACUUM INTO '${quoted}'`);
  await close();

  const size = fs.statSync(dest).size;
  console.log(`[backup] created: ${dest}`);
  console.log(`[backup] size: ${(size / 1024 / 1024).toFixed(1)} MB`);
})().catch((err) => { console.error('[backup]', err.message); process.exit(1); });
