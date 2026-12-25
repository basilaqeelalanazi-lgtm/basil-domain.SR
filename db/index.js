'use strict';

/**
 * طبقة قاعدة بيانات موحّدة:
 *  - محلياً (تطوير واختبارات): SQLite عبر node:sqlite.
 *  - الإنتاج: PostgreSQL في Supabase عبر DATABASE_URL.
 *
 * كل الاستدعاءات غير متزامنة (await) وتعمل داخل tx() مع قفل FIFO.
 */

const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const config = require('../server/config');

const PG_URL = process.env.DATABASE_URL || '';
const IS_PG = /^postgres(ql)?:\/\//.test(PG_URL);

const als = new AsyncLocalStorage();
let driver = null;
let initPromise = null;
let lock = Promise.resolve();

function withLock(fn) {
  const run = lock.then(fn, fn);
  lock = run.then(() => {}, () => {});
  return run;
}

function normalizeArgs(args) {
  return args.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Date) return v.getTime();
    return v;
  });
}

// ---------- SQLite المحلي (تطوير واختبارات) ----------
function makeSqliteDriver() {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  const conn = new DatabaseSync(config.DB_FILE);
  conn.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -32000;
  `);
  const stmt = (sql) => conn.prepare(sql);
  return {
    name: 'sqlite',
    all: async (sql, args) => stmt(sql).all(...args),
    get: async (sql, args) => stmt(sql).get(...args),
    run: async (sql, args) => {
      const info = stmt(sql).run(...args);
      return { changes: Number(info.changes || 0), lastInsertRowid: Number(info.lastInsertRowid || 0) };
    },
    exec: async (sql) => { conn.exec(sql); },
    begin: async () => {
      conn.exec('BEGIN IMMEDIATE');
      return {
        execute: async ({ sql, args }) => {
          const s = conn.prepare(sql);
          if (/^\s*(SELECT|WITH|PRAGMA|EXPLAIN)/i.test(sql)) {
            return { rows: s.all(...args), rowsAffected: 0, lastInsertRowid: 0 };
          }
          const info = s.run(...args);
          return { rows: [], rowsAffected: Number(info.changes || 0), lastInsertRowid: Number(info.lastInsertRowid || 0) };
        },
      };
    },
    commit: async () => { conn.exec('COMMIT'); },
    rollback: async () => { try { conn.exec('ROLLBACK'); } catch (_) { /* ignore */ } },
    close: async () => { try { conn.close(); } catch (_) { /* ignore */ } },
  };
}

// ---------- PostgreSQL / Supabase ----------
// الأعمدة الزمنية BIGINT (ms) — نحوّلها لأرقام JS بدل النصوص.
let pgTypesReady = false;
function preparePgTypes(types) {
  if (pgTypesReady) return;
  types.setTypeParser(20, (v) => (v === null ? null : Number(v)));   // int8
  types.setTypeParser(1700, (v) => (v === null ? null : Number(v))); // numeric
  pgTypesReady = true;
}

/** تحويل SQL لهجة SQLite إلى PostgreSQL: ? → $n، LIKE → ILIKE، دالات التاريخ، إلخ. */
function toPg(sql) {
  let s = String(sql);

  // مقارنات غير حساسة لحالة الأحرف
  s = s.replace(/\b([\w.]+)\s*=\s*\?\s+COLLATE\s+NOCASE\b/gi, 'LOWER($1) = LOWER(?)');
  s = s.replace(/\b([\w.]+)\s*<>\s*\?\s+COLLATE\s+NOCASE\b/gi, 'LOWER($1) <> LOWER(?)');
  s = s.replace(/\s+COLLATE\s+NOCASE\b/gi, '');

  // GLOB '[0-9]*'
  s = s.replace(/\bGLOB\s+'\[0-9\]\*'/gi, "~ '^[0-9]'");

  // date(ms / 1000, 'unixepoch', '+3 hours')
  s = s.replace(/date\(\s*([\w.]+)\s*\/\s*1000\s*,\s*'unixepoch'\s*,\s*'\+3 hours'\s*\)/gi,
    "to_char(to_timestamp($1 / 1000.0) + interval '3 hours', 'YYYY-MM-DD')");

  // CAST(julianday(a) - julianday(b) AS INTEGER) → فرق أيام
  s = s.replace(/CAST\(\s*julianday\(\s*([^()]+?)\s*\)\s*-\s*julianday\(\s*([^()]+?)\s*\)\s*AS\s+INTEGER\s*\)/gi,
    '(($1)::date - ($2)::date)');

  // CAST(text AS INTEGER) → رقم آمن (يتجاهل الأحرف)
  s = s.replace(/CAST\(\s*([\w.]+)\s+AS\s+INTEGER\s*\)/gi,
    "NULLIF(regexp_replace($1, '\\D', '', 'g'), '')::bigint");

  // INSERT OR IGNORE → ON CONFLICT DO NOTHING
  if (/INSERT\s+OR\s+IGNORE/i.test(s)) {
    s = s.replace(/INSERT\s+OR\s+IGNORE/gi, 'INSERT');
    s = s.replace(/;?\s*$/, '') + ' ON CONFLICT DO NOTHING';
  }

  // ترقيم الوسائط خارج النصوص + LIKE → ILIKE
  let out = '';
  let n = 0;
  let chunk = '';
  const flushChunk = () => {
    if (!chunk) return;
    out += chunk.replace(/\bLIKE\b/gi, 'ILIKE');
    chunk = '';
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      flushChunk();
      out += ch;
      i++;
      while (i < s.length) {
        out += s[i];
        if (s[i] === ch) {
          if (s[i + 1] === ch) { out += s[i + 1]; i += 2; continue; }
          i++;
          break;
        }
        i++;
      }
      i--;
      continue;
    }
    if (ch === '?') {
      flushChunk();
      n++;
      out += '$' + n;
      continue;
    }
    chunk += ch;
  }
  flushChunk();
  return out;
}

const ID_INSERT_RE = /^\s*INSERT\s+INTO\s+(users|work_orders|wo_history|notes|attachments|contractors|contracts|visits|legacy_archive|warehouse_items|warehouse_transactions|generated_reports)\b/i;

function pgInsertNeedsId(sql) {
  return ID_INSERT_RE.test(sql) && !/RETURNING/i.test(sql);
}

function makePgDriver() {
  const { Pool, types } = require('pg');
  preparePgTypes(types);

  let ssl = { rejectUnauthorized: false };
  try {
    const u = new URL(PG_URL);
    if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || /sslmode=disable/.test(PG_URL)) ssl = false;
  } catch (_) { /* keep default */ }

  const pool = new Pool({
    connectionString: PG_URL,
    max: Number(process.env.PG_POOL_MAX || 5),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
    ssl,
  });
  pool.on('error', (err) => console.error('[db] pool error:', err.message));

  const needsId = pgInsertNeedsId;

  return {
    name: 'pg',
    all: async (sql, args) => (await pool.query(toPg(sql), args)).rows,
    get: async (sql, args) => (await pool.query(toPg(sql), args)).rows[0],
    run: async (sql, args) => {
      const wantsId = needsId(sql);
      const text = toPg(sql) + (wantsId ? ' RETURNING id' : '');
      const res = await pool.query(text, args);
      return {
        changes: res.rowCount || 0,
        lastInsertRowid: wantsId && res.rows[0] ? Number(res.rows[0].id) : 0,
      };
    },
    exec: async (sql) => { await pool.query(sql); },
    begin: async () => {
      const client = await pool.connect();
      await client.query('BEGIN');
      return {
        execute: async ({ sql, args }) => {
          const wantsId = needsId(sql);
          const text = toPg(sql) + (wantsId ? ' RETURNING id' : '');
          const res = await client.query(text, args || []);
          return {
            rows: res.rows,
            rowsAffected: res.rowCount || 0,
            lastInsertRowid: wantsId && res.rows[0] ? Number(res.rows[0].id) : 0,
          };
        },
        __release: () => client.release(),
        __client: client,
      };
    },
    commit: async (t) => {
      try { await t.__client.query('COMMIT'); } finally { t.__release(); }
    },
    rollback: async (t) => {
      try { await t.__client.query('ROLLBACK'); } catch (_) { /* ignore */ } finally { t.__release(); }
    },
    close: async () => { await pool.end(); },
  };
}

function activeTx() {
  return als.getStore() || null;
}

async function callOn(conn, op, sql, args) {
  if (!conn) return driver[op](sql, args);
  const res = await conn.execute({ sql, args });
  if (op === 'all') return res.rows;
  if (op === 'get') return res.rows[0];
  return { changes: Number(res.rowsAffected || 0), lastInsertRowid: Number(res.lastInsertRowid || 0) };
}

const db = {
  get dialect() { return driver ? driver.name : (IS_PG ? 'pg' : 'sqlite'); },
  prepare(sql) {
    return {
      get: (...args) => callOn(activeTx(), 'get', sql, normalizeArgs(args)),
      all: (...args) => callOn(activeTx(), 'all', sql, normalizeArgs(args)),
      run: (...args) => callOn(activeTx(), 'run', sql, normalizeArgs(args)),
    };
  },
  exec(sql) {
    const t = activeTx();
    if (t) return t.execute({ sql, args: [] });
    return driver.exec(sql);
  },
};

async function tx(fn) {
  if (activeTx()) return fn();
  return withLock(async () => {
    const t = await driver.begin();
    try {
      const result = await als.run(t, () => fn());
      await driver.commit(t);
      return result;
    } catch (err) {
      await driver.rollback(t);
      throw err;
    }
  });
}

async function migrate() {
  const dir = path.join(__dirname, driver.name === 'pg' ? 'migrations-pg' : 'migrations');
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at BIGINT NOT NULL
  )`);
  const rows = await db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(rows.map((r) => r.version));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    try {
      await driver.exec(sql);
      await db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(file, Date.now());
      console.log(`[db] migration applied: ${file}`);
    } catch (err) {
      throw new Error(`Migration failed (${file}): ${err.message}`);
    }
  }
}

async function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    driver = IS_PG ? makePgDriver() : makeSqliteDriver();
    await migrate();
  })();
  return initPromise;
}

async function close() {
  if (!driver) return;
  const d = driver;
  driver = null;
  initPromise = null;
  await d.close();
}

module.exports = { db, tx, init, migrate, toPg, close, pgInsertNeedsId };

if (require.main === module) {
  init().then(() => {
    console.log(`[db] ready (${IS_PG ? 'postgres' : 'sqlite'}): ${IS_PG ? PG_URL.replace(/:[^:@/]+@/, ':***@') : config.DB_FILE}`);
  }).catch((err) => {
    console.error('[db] init failed:', err.message);
    process.exit(1);
  });
}
