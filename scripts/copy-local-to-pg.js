'use strict';

/**
 * نقل البيانات من قاعدة SQLite المحلية إلى PostgreSQL (Supabase) بدفعات سريعة.
 * ينسخ: users, work_orders, notes, wo_history — مع الحفاظ على المعرّفات وضبط التسلسلات.
 * آمن للتكرار: ON CONFLICT DO NOTHING + تخطي المستخدمين الموجودين.
 *
 * الاستخدام: node scripts/copy-local-to-pg.js [--dry-run]
 */

const path = require('node:path');
const config = require('../server/config');
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');

const ROWS_PER_BATCH = 500;
const TABLES = ['users', 'work_orders', 'notes', 'wo_history'];
const dryRun = process.argv.includes('--dry-run');

const sqlite = new DatabaseSync(config.DB_FILE, { readOnly: true });
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false },
  max: 2,
});

async function pgColumns(table) {
  const r = await pool.query(
    'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2',
    ['public', table]
  );
  return new Set(r.rows.map((x) => x.column_name));
}

async function copyTable(table) {
  const rows = sqlite.prepare(`SELECT * FROM ${table}`).all();
  if (!rows.length) return { table, local: 0, copied: 0 };

  const allowed = await pgColumns(table);
  const cols = Object.keys(rows[0]).filter((c) => allowed.has(c));

  let toCopy = rows;
  if (table === 'users') {
    const existing = await pool.query('SELECT LOWER(username) AS u FROM users');
    const taken = new Set(existing.rows.map((r) => r.u));
    toCopy = rows.filter((r) => !taken.has(String(r.username).toLowerCase()));
  }

  if (dryRun) return { table, local: rows.length, copied: toCopy.length };

  let copied = 0;
  for (let i = 0; i < toCopy.length; i += ROWS_PER_BATCH) {
    const batch = toCopy.slice(i, i + ROWS_PER_BATCH);
    const params = [];
    const tuples = batch.map((row) => {
      const marks = cols.map((c) => {
        params.push(row[c] === undefined ? null : row[c]);
        return `$${params.length}`;
      });
      return `(${marks.join(',')})`;
    });
    const sql = `INSERT INTO ${table} (${cols.join(',')}) VALUES ${tuples.join(',')} ON CONFLICT DO NOTHING`;
    const res = await pool.query(sql, params);
    copied += res.rowCount || 0;
  }
  return { table, local: rows.length, copied };
}

(async () => {
  if (!process.env.DATABASE_URL) {
    console.error('[copy] DATABASE_URL غير موجود (ضعف .env أو متغير البيئة).');
    process.exit(1);
  }
  console.log(`[copy] from SQLite ${config.DB_FILE} → PostgreSQL ${dryRun ? '(dry-run)' : ''}`);
  for (const t of TABLES) {
    const r = await copyTable(t);
    console.log(`[copy] ${r.table}: local=${r.local} ${dryRun ? 'would-copy' : 'inserted'}=${r.copied}`);
  }
  if (!dryRun) {
    for (const t of TABLES) {
      await pool.query(
        `SELECT setval(pg_get_serial_sequence('${t}','id'), COALESCE((SELECT MAX(id) FROM ${t}), 1), true)`
      );
    }
    console.log('[copy] sequences reset to MAX(id)');
  }
  sqlite.close();
  await pool.end();
})().catch((e) => { console.error('[copy] FAIL', e.message); process.exit(1); });
