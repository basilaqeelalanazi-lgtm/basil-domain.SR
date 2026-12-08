'use strict';

/** تشغيل الـ migrations يدوياً: node db/migrate.js */
require('./index').migrate();
console.log('[db] migrations up to date');
