'use strict';

/**
 * نسخة احتياطية متسقة من قاعدة SQLite أثناء التشغيل (VACUUM INTO).
 * الاستخدام:
 *   npm run backup            # إلى backups/sraco-<timestamp>.db
 *   node scripts/backup.js D:\Backups
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../server/config');
const { db } = require('../db');

const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(config.ROOT, 'backups');
fs.mkdirSync(targetDir, { recursive: true });

const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
const dest = path.join(targetDir, `sraco-${stamp}.db`);

const quoted = dest.replace(/'/g, "''");
db.exec(`VACUUM INTO '${quoted}'`);

const size = fs.statSync(dest).size;
console.log(`[backup] created: ${dest}`);
console.log(`[backup] size: ${(size / 1024 / 1024).toFixed(1)} MB`);

db.close();
