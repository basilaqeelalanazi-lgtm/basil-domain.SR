'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { db } = require('../../db');
const util = require('../util');
const perms = require('../permissions');
const drive = require('../drive');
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

const ENTITY_LABELS = {
  work_order: 'أمر عمل', visit: 'زيارة', contract: 'عقد', contractor: 'مقاول',
};

const WO_CATEGORIES = new Set(['wo_sheet', 'before', 'after']);
const WO_CATEGORY_LABELS = {
  wo_sheet: 'ورقة أمر العمل موقعة',
  before: 'قبل',
  after: 'بعد',
};

const ENTITY_SECTIONS = {
  work_order: 'work-orders', visit: 'visits', contract: 'contracts', contractor: 'contractors',
};

async function loadEntity(type, id, user) {
  const sec = ENTITY_SECTIONS[type];
  if (!sec) throw util.badRequest('نوع السجل غير صحيح.');
  if (!perms.canSection(user, sec)) {
    throw util.forbidden('ليس لديك صلاحية الوصول لهذا الملف.');
  }
  if (user.role === perms.ROLES.TECHNICIAN && type !== 'work_order') {
    throw util.forbidden('ليس لديك صلاحية الوصول لهذا الملف.');
  }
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
  if (user.role === perms.ROLES.TECHNICIAN && type !== 'work_order') {
    throw util.forbidden('يمكنك إرفاق الملفات بأوامر العمل فقط.');
  }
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
    const rawCat = util.cleanStr(fields.category, 30);
    const category = (type === 'work_order' && rawCat && WO_CATEGORIES.has(rawCat)) ? rawCat : null;
    const replaceSlot = Boolean(category && fields.replace === '1');
    if (!ENTITY_LABELS[type]) throw util.badRequest('نوع السجل غير صحيح.');
    if (!entityId) throw util.badRequest('معرّف السجل مطلوب.');
    if (rawCat && type === 'work_order' && !WO_CATEGORIES.has(rawCat)) {
      throw util.badRequest('تصنيف المرفق غير صحيح.');
    }
    if (!files.length) throw util.badRequest('لم يتم اختيار أي ملف.');

    const entity = await loadEntity(type, entityId, ctx.user);
    assertCanUpload(ctx.user, type, entity);

    const created = [];
    const now = Date.now();
    const useDrive = drive.hasCredentials();
    const pending = [];

    for (const file of files) {
      if (file.data.length === 0) continue;
      if (!ALLOWED.has(file.mime)) {
        throw util.badRequest(`نوع الملف «${file.filename}» غير مسموح. المسموح: صور، PDF، Word، Excel، نصوص، ZIP.`);
      }
      pending.push({
        file,
        original: path.basename(file.filename).slice(0, 255) || 'ملف',
      });
    }
    if (!pending.length) throw util.badRequest('الملفات المرفوعة فارغة.');

    let existingInSlot = [];
    if (category) {
      existingInSlot = await db.prepare(
        `SELECT * FROM attachments WHERE entity_type = 'work_order' AND entity_id = ? AND category = ?`,
      ).all(entityId, category);
    }

    if (type === 'work_order' && ctx.user.role !== perms.ROLES.ADMIN) {
      const limit = perms.workOrderAttachmentLimit(ctx.user);
      const totalExisting = (await db.prepare(`SELECT COUNT(*) AS c FROM attachments WHERE entity_type = 'work_order' AND entity_id = ?`).get(entityId)).c;
      const effectiveExisting = replaceSlot ? Math.max(0, totalExisting - existingInSlot.length) : totalExisting;
      if (limit > 0 && effectiveExisting + pending.length > limit) {
        throw util.badRequest(`الحد الأقصى لمرفقات أمر العمل ${limit} مرفقات.`);
      }
    }

    if (!useDrive) {
      throw new util.HttpError(503, 'تخزين المرفقات على Google Drive غير مُفعّل حالياً. تواصل مع مدير النظام.', 'drive_not_configured');
    }

    const uploadedIds = [];
    try {
      await Promise.all(pending.map(async (item) => {
        const up = await drive.uploadFile({
          buffer: item.file.data,
          name: item.original,
          mime: item.file.mime,
          appProperties: {
            entityType: type,
            entityId: String(entityId),
            uploadedBy: String(ctx.user.username).slice(0, 100),
            ...(category ? { category } : {}),
          },
        });
        if (!up || !up.id) throw new Error('لم يُرجع Drive معرّف الملف.');
        uploadedIds.push(up.id);
        item.storedName = `gdrive:${up.id}`;
      }));
    } catch (err) {
      for (const id of uploadedIds) {
        try { await drive.deleteFile(id); } catch (_) { /* best effort */ }
      }
      throw new util.HttpError(502, `تعذر رفع الملفات إلى Google Drive: ${err.message}`, 'drive_upload_failed');
    }

    if (replaceSlot && existingInSlot.length) {
      for (const old of existingInSlot) {
        await db.prepare('DELETE FROM attachments WHERE id = ?').run(old.id);
        if (old.stored_name && old.stored_name.startsWith('gdrive:')) {
          try { await drive.deleteFile(old.stored_name.slice(7)); } catch (err) {
            console.error('[attachments] تعذر حذف الملف السابق من Drive:', err.message);
          }
        } else if (old.stored_name) {
          try { fs.unlinkSync(path.join(config.UPLOADS_DIR, old.stored_name)); } catch (_) { /* ignore */ }
        }
      }
    }

    for (const item of pending) {
      const info = (await db.prepare(`
        INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data, category)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(type, entityId, item.original, item.storedName, item.file.mime, item.file.data.length, ctx.user.username, now, null, category));

      created.push({
        id: Number(info.lastInsertRowid),
        entity_type: type,
        entity_id: entityId,
        original_name: item.original,
        mime: item.file.mime,
        size: item.file.data.length,
        uploaded_by: ctx.user.username,
        created_at: now,
        category,
        storage: 'drive',
      });
    }

    const catNote = category ? ` (${WO_CATEGORY_LABELS[category]})` : '';
    await audit(ctx.user, 'رفع مرفق', type, entityId, created.map((c) => c.original_name).join('، ') + catNote, ctx.ip);
    return {
      attachments: created,
      storage: 'drive',
      message: category
        ? `تم رفع «${WO_CATEGORY_LABELS[category]}» بنجاح.`
        : `تم رفع ${created.length} ملف إلى Google Drive.`,
    };
  });

  route('POST', '/api/attachments/link-drive', {}, async (ctx) => {
    const body = await ctx.json();
    const type = util.cleanStr(body.entityType, 30) || 'work_order';
    const entityId = util.toInt(body.entityId, 0);
    const driveFileId = util.cleanStr(body.driveFileId, 200);
    const rawCat = util.cleanStr(body.category, 30);
    const category = (type === 'work_order' && rawCat && WO_CATEGORIES.has(rawCat)) ? rawCat : null;
    const replaceSlot = Boolean(category && body.replace !== false);

    if (type !== 'work_order') throw util.badRequest('الربط من Google Drive متاح لأوامر العمل فقط.');
    if (!entityId) throw util.badRequest('معرّف أمر العمل مطلوب.');
    if (!driveFileId || !/^[\w-]+$/.test(driveFileId)) throw util.badRequest('معرّف ملف Google Drive غير صحيح.');
    if (!category) throw util.badRequest('تصنيف الخانة غير صحيح.');

    const entity = await loadEntity(type, entityId, ctx.user);
    assertCanUpload(ctx.user, type, entity);

    const driveRow = await db.prepare('SELECT * FROM drive_files WHERE id = ?').get(driveFileId);
    if (!driveRow) throw util.notFound('الملف غير موجود في فهرس Google Drive. جرّب المزامنة أولاً.');
    if (driveRow.mime && driveRow.mime.startsWith('application/vnd.google-apps.')) {
      throw util.badRequest('ملفات Google الأصلية (مستندات/جداول) لا يمكن ربطها كصورة أو PDF.');
    }

    const storedName = `gdrive:${driveRow.id}`;
    const existingByStored = await db.prepare('SELECT * FROM attachments WHERE stored_name = ?').get(storedName);
    if (existingByStored) {
      if (existingByStored.entity_type === type && Number(existingByStored.entity_id) === entityId) {
        if (replaceSlot) {
          await db.prepare(
            `DELETE FROM attachments WHERE entity_type = 'work_order' AND entity_id = ? AND category = ? AND id <> ?`,
          ).run(entityId, category, existingByStored.id);
        }
        await db.prepare('UPDATE attachments SET category = ? WHERE id = ?').run(category, existingByStored.id);
        await audit(ctx.user, 'ربط مرفق من Drive', type, entityId, `${driveRow.name} (${WO_CATEGORY_LABELS[category]})`, ctx.ip);
        return {
          attachment: { ...existingByStored, category, storage: 'drive' },
          message: `تم ربط «${driveRow.name}» في خانة «${WO_CATEGORY_LABELS[category]}».`,
        };
      }
      throw util.badRequest('هذا الملف مرتبط بالفعل بسجل آخر.');
    }

    const existingInSlot = await db.prepare(
      `SELECT * FROM attachments WHERE entity_type = 'work_order' AND entity_id = ? AND category = ?`,
    ).all(entityId, category);

    if (ctx.user.role !== perms.ROLES.ADMIN) {
      const limit = perms.workOrderAttachmentLimit(ctx.user);
      const totalExisting = (await db.prepare(`SELECT COUNT(*) AS c FROM attachments WHERE entity_type = 'work_order' AND entity_id = ?`).get(entityId)).c;
      const effectiveExisting = replaceSlot ? Math.max(0, totalExisting - existingInSlot.length) : totalExisting;
      if (limit > 0 && effectiveExisting + 1 > limit) {
        throw util.badRequest(`الحد الأقصى لمرفقات أمر العمل ${limit} مرفقات.`);
      }
    }

    if (replaceSlot && existingInSlot.length) {
      for (const old of existingInSlot) {
        await db.prepare('DELETE FROM attachments WHERE id = ?').run(old.id);
      }
    }

    const now = Date.now();
    const info = await db.prepare(`
      INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data, category)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      type,
      entityId,
      String(driveRow.name || 'drive-file').slice(0, 255),
      storedName,
      driveRow.mime || 'application/octet-stream',
      driveRow.size ? Number(driveRow.size) : 0,
      ctx.user.username,
      now,
      null,
      category,
    );

    const attachment = {
      id: Number(info.lastInsertRowid),
      entity_type: type,
      entity_id: entityId,
      original_name: driveRow.name,
      mime: driveRow.mime || 'application/octet-stream',
      size: driveRow.size ? Number(driveRow.size) : 0,
      uploaded_by: ctx.user.username,
      created_at: now,
      category,
      storage: 'drive',
    };

    await audit(ctx.user, 'ربط مرفق من Drive', type, entityId, `${driveRow.name} (${WO_CATEGORY_LABELS[category]})`, ctx.ip);
    return {
      attachment,
      message: `تم ربط «${driveRow.name}» في خانة «${WO_CATEGORY_LABELS[category]}».`,
    };
  });

  route('GET', '/api/attachments/:id', {}, async (ctx) => {
    const row = (await db.prepare('SELECT * FROM attachments WHERE id = ?').get(util.toInt(ctx.params.id)));
    if (!row) throw util.notFound('الملف غير موجود.');
    await loadEntity(row.entity_type, row.entity_id, ctx.user);

    // ملفات Drive الجديدة، ثم ملفات قاعدة البيانات، ثم الملفات القديمة على القرص.
    let buf = null;
    if (row.stored_name && row.stored_name.startsWith('gdrive:')) {
      const result = await drive.download(row.stored_name.slice(7));
      buf = result.buf;
    } else if (row.data) {
      buf = Buffer.from(row.data);
    }
    if (!buf) {
      const filePath = path.join(config.UPLOADS_DIR, row.stored_name);
      if (!fs.existsSync(filePath)) throw util.notFound('الملف غير موجود على الخادم.');
      buf = fs.readFileSync(filePath);
    }

    const inline = ctx.query.inline === '1'
      && (row.mime.startsWith('image/') || row.mime === 'application/pdf');
    const encoded = encodeURIComponent(row.original_name);
    ctx.res.writeHead(200, {
      'Content-Type': row.mime,
      'Content-Length': buf.length,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': row.mime === 'application/pdf'
        ? "default-src 'none'"
        : "default-src 'none'; img-src 'self'; sandbox",
    });
    ctx.res.end(buf);
  });

  route('DELETE', '/api/attachments/:id', {}, async (ctx) => {
    const row = (await db.prepare('SELECT * FROM attachments WHERE id = ?').get(util.toInt(ctx.params.id)));
    if (!row) throw util.notFound('الملف غير موجود.');
    await loadEntity(row.entity_type, row.entity_id, ctx.user);

    const isAdmin = ctx.user.role === perms.ROLES.ADMIN;
    if (row.entity_type === 'work_order' && !isAdmin && !ctx.user.canDeleteWoAttachments) {
      throw util.forbidden('ليست لديك صلاحية حذف الصور على أوامر العمل.');
    }
    if (!isAdmin && row.uploaded_by !== ctx.user.username) {
      throw util.forbidden('يمكنك حذف الملفات التي رفعتها فقط.');
    }

    (await db.prepare('DELETE FROM attachments WHERE id = ?').run(row.id));
    if (row.stored_name && row.stored_name.startsWith('gdrive:')) {
      try { await drive.deleteFile(row.stored_name.slice(7)); } catch (err) {
        console.error('[attachments] تعذر حذف الملف من Drive:', err.message);
      }
    } else {
      try { fs.unlinkSync(path.join(config.UPLOADS_DIR, row.stored_name)); } catch (_) { /* ignore */ }
    }
    await audit(ctx.user, 'حذف مرفق', row.entity_type, row.entity_id, row.original_name, ctx.ip);
    return { success: true, message: 'تم حذف الملف.' };
  });
};
