'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('../server/config');

fs.mkdirSync(config.DATA_DIR, { recursive: true });

const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(config.DB_FILE);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -32000;
`);

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function migrate() {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`);

  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(file, Date.now());
      db.exec('COMMIT');
      console.log(`[db] migration applied: ${file}`);
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Migration failed (${file}): ${err.message}`);
    }
  }
}

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  }
}

migrate();

if (require.main === module) {
  console.log(`[db] ready: ${config.DB_FILE}`);
}

module.exports = { db, tx, migrate };
