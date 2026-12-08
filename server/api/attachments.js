'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const { db } = require('../../db');
const util = require('../util');
const perms = require('../permissions');
const { audit } = require('../audit');

const ALLOWED = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain', 'text/csv',
  'application/zip',
]);
const EXT_BY_MIME = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif',
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'text/plain': '.txt', 'text/csv': '.csv', 'application/zip': '.zip',
};

const ENTITY_LABELS = {
  work_order: 'أمر عمل', visit: 'زيارة', contract: 'عقد', contractor: 'مقاول',
};

async function loadEntity(type, id, user) {
  if (type === 'work_order') {
    const row = (await db.prepare('SELECT * FROM work_orders WHERE id = ?').get(util.toInt(id)));
    if (!row) throw util.notFound('أمر العمل غير موجود.');
    if (!perms.canSite(user, row.site_id)) throw util.forbidden('ليست لديك صلاحية على هذا الملف.');
    return row;
  }
  if (type === 'visit') {
    const row = (await db.prepare('SELECT * FROM visits WHERE id = ?').get(util.toInt(id)));
    if (!row) throw util.notFound('الزيارة غير موجودة.');
    if (row.site_id && !perms.canSite(user, row.site_id)) throw util.forbidden('ليست لديك صلاحية على هذا الملف.');
    return row;
  }
  if (type === 'contract') {
    const row = (await db.prepare('SELECT * FROM contracts WHERE id = ?').get(util.toInt(id)));
    if (!row) throw util.notFound('العقد غير موجود.');
    return row;
  }
  if (type === 'contractor') {
    const row = (await db.prepare('SELECT * FROM contractors WHERE id = ?').get(util.toInt(id)));
    if (!row) throw util.notFound('المقاول غير موجود.');
    return row;
  }
  throw util.badRequest('نوع السجل غير صحيح.');
}

function assertCanUpload(user, type, entity) {
  if (type === 'contract') {
    if (!perms.can(user, 'contract.manage')) throw util.forbidden('إرفاق مستندات العقود متاح للمدير فقط.');
    return;
  }
  if (type === 'contractor') {
    if (!perms.can(user, 'contractor.manage')) throw util.forbidden('إرفاق مستندات المقاول متاح للمدير فقط.');
    return;
  }
  if (!perms.can(user, 'attach.upload')) throw util.forbidden('ليست لديك صلاحية رفع الملفات.');
  if (type === 'visit' && entity.site_id && !perms.canSite(user, entity.site_id)) throw util.forbidden();
}

module.exports = (route) => {
  route('POST', '/api/attachments', {}, async (ctx) => {
    const { fields, files } = await ctx.multipart();
    const type = util.cleanStr(fields.entityType, 30);
    const entityId = util.toInt(fields.entityId, 0);
    if (!ENTITY_LABELS[type]) throw util.badRequest('نوع السجل غير صحيح.');
    if (!entityId) throw util.badRequest('معرّف السجل مطلوب.');
    if (!files.length) throw util.badRequest('لم يتم اختيار أي ملف.');

    const entity = await loadEntity(type, entityId, ctx.user);
    assertCanUpload(ctx.user, type, entity);

    const created = [];
    const now = Date.now();
    for (const file of files.slice(0, 8)) {
      if (file.data.length === 0) continue;
      if (file.data.length > config.MAX_UPLOAD) {
        throw util.badRequest(`حجم الملف «${file.filename}» يتجاوز الحد المسموح (20 ميجابايت).`);
      }
      if (!ALLOWED.has(file.mime)) {
        throw util.badRequest(`نوع الملف «${file.filename}» غير مسموح. المسموح: صور، PDF، Word، Excel، نصوص، ZIP.`);
      }
      const ext = EXT_BY_MIME[file.mime] || path.extname(file.filename).toLowerCase().slice(0, 10);
      const storedName = crypto.randomBytes(18).toString('hex') + ext;

      const original = path.basename(file.filename).slice(0, 255) || 'ملف';
      const info = (await db.prepare(`
        INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(type, entityId, original, storedName, file.mime, file.data.length, ctx.user.username, now, file.data));

      created.push({
        id: Number(info.lastInsertRowid),
        entity_type: type,
        entity_id: entityId,
        original_name: original,
        mime: file.mime,
        size: file.data.length,
        uploaded_by: ctx.user.username,
        created_at: now,
      });
    }

    if (!created.length) throw util.badRequest('الملفات المرفوعة فارغة.');
    await audit(ctx.user, 'رفع مرفق', type, entityId, created.map((c) => c.original_name).join('، '), ctx.ip);
    return { attachments: created, message: `تم رفع ${created.length} ملف بنجاح.` };
  });

  route('GET', '/api/attachments/:id', {}, async (ctx) => {
    const row = (await db.prepare('SELECT * FROM attachments WHERE id = ?').get(util.toInt(ctx.params.id)));
    if (!row) throw util.notFound('الملف غير موجود.');
    await loadEntity(row.entity_type, row.entity_id, ctx.user);

    // الملفات الجديدة مخزّنة في قاعدة البيانات؛ القديمة على القرص المحلي.
    let buf = row.data ? Buffer.from(row.data) : null;
    if (!buf) {
      const filePath = path.join(config.UPLOADS_DIR, row.stored_name);
      if (!fs.existsSync(filePath)) throw util.notFound('الملف غير موجود على الخادم.');
      buf = fs.readFileSync(filePath);
    }

    const inline = ctx.query.inline === '1' && row.mime.startsWith('image/');
    const encoded = encodeURIComponent(row.original_name);
    ctx.res.writeHead(200, {
      'Content-Type': row.mime,
      'Content-Length': buf.length,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox",
    });
    ctx.res.end(buf);
  });

  route('DELETE', '/api/attachments/:id', { action: 'attach.delete' }, async (ctx) => {
    const row = (await db.prepare('SELECT * FROM attachments WHERE id = ?').get(util.toInt(ctx.params.id)));
    if (!row) throw util.notFound('الملف غير موجود.');
    await loadEntity(row.entity_type, row.entity_id, ctx.user);

    const isAdmin = ctx.user.role === perms.ROLES.ADMIN;
    if (!isAdmin && row.uploaded_by !== ctx.user.username) {
      throw util.forbidden('يمكنك حذف الملفات التي رفعتها فقط.');
    }

    (await db.prepare('DELETE FROM attachments WHERE id = ?').run(row.id));
    try { fs.unlinkSync(path.join(config.UPLOADS_DIR, row.stored_name)); } catch (_) { /* ignore */ }
    await audit(ctx.user, 'حذف مرفق', row.entity_type, row.entity_id, row.original_name, ctx.ip);
    return { success: true, message: 'تم حذف الملف.' };
  });
};
