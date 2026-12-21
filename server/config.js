'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

// قراءة ROOT/.env عند التشغيل المحلي (متغيرات البيئة الحقيقية تبقى الأولوية).
(function loadEnvFile() {
  if (process.env.NODE_ENV === 'test') return;
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
})();
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

module.exports = {
  ROOT,
  PUBLIC_DIR: path.join(ROOT, 'public'),
  DATA_DIR,
  DB_FILE: process.env.DB_FILE ? path.resolve(process.env.DB_FILE) : path.join(DATA_DIR, 'sraco.db'),
  UPLOADS_DIR: process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.join(DATA_DIR, 'uploads'),
  PORT: parseInt(process.env.PORT || '3000', 10),
  HOST: process.env.HOST || '127.0.0.1',
  SESSION_COOKIE: 'sraco_sid',
  SESSION_TTL_MS: 12 * 60 * 60 * 1000,
  SESSION_REMEMBER_MS: 30 * 24 * 60 * 60 * 1000,
  APP_VERSION: '2.0.0',
  MAX_UPLOAD: (() => {
    const mb = Number.parseInt(process.env.MAX_UPLOAD_MB || '500', 10);
    return (Number.isFinite(mb) && mb > 0 ? mb : 500) * 1024 * 1024;
  })(),
  MAX_JSON: 1024 * 1024,
  SLA_DAYS: 7,
  CONTRACT_WARN_DAYS: 30,
  DEFAULT_ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'Admin@12345',
  TRUST_PROXY: process.env.TRUST_PROXY === '1',
  IS_TEST: process.env.NODE_ENV === 'test',
};
