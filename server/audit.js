'use strict';

const { db } = require('../db');

async function audit(user, action, entityType, entityId, details, ip) {
  try {
    await db.prepare(`INSERT INTO audit_log (at, username, name, action, entity_type, entity_id, details, ip)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(Date.now(), user ? user.username : null, user ? user.name : null, action,
        entityType || null, entityId === undefined || entityId === null ? null : String(entityId),
        details || null, ip || null);
  } catch (err) {
    console.error('[audit] failed:', err.message);
  }
}

module.exports = { audit };
