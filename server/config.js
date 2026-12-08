'use strict';

const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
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
  MAX_UPLOAD: 20 * 1024 * 1024,
  MAX_JSON: 1024 * 1024,
  SLA_DAYS: 7,
  CONTRACT_WARN_DAYS: 30,
  DEFAULT_ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'Admin@12345',
  TRUST_PROXY: process.env.TRUST_PROXY === '1',
  IS_TEST: process.env.NODE_ENV === 'test',
};
