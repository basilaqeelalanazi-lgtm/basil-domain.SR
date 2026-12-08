'use strict';

/** تشغيل الـ migrations يدوياً: node db/migrate.js */
const { init } = require('./index');
init()
  .then(() => console.log('[db] migrations up to date'))
  .catch((err) => { console.error('[db]', err.message); process.exit(1); });
