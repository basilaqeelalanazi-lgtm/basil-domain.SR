'use strict';

const { db } = require('../../db');
const util = require('../util');
const drive = require('../drive');
const { audit } = require('../audit');

module.exports = (route) => {
  route('GET', '/api/drive/status', {}, async () => {
    const count = ((await db.prepare('SELECT COUNT(*) AS c FROM drive_files').get())).c;
    const last = (await db.prepare('SELECT MAX(synced_at) AS t FROM drive_files').get());
    return {
      configured: drive.isConfigured(),
      folderId: drive.folderId() || null,
      files: count,
      lastSyncAt: last && last.t ? last.t : null,
    };
  });

  route('POST', '/api/drive/sync', { action: 'drive.sync' }, async (ctx) => {
    const result = await drive.sync();
    await audit(ctx.user, 'مزامنة Google Drive', 'drive', null,
      `${result.files} ملف، ${result.folders} مجلد، ${result.linked} مرتبط`, ctx.ip);
    return {
      ...result,
      message: `تمت مزامنة ${result.files} ملف من ${result.folders} مجلد.`,
    };
  });

  route('GET', '/api/drive/files', {}, async (ctx) => {
    const where = ['1=1'];
    const params = [];
    if (ctx.query.contractorId) {
      where.push('d.contractor_id = ?');
      params.push(util.toInt(ctx.query.contractorId));
    }
    if (ctx.query.folder) {
      where.push('d.folder_name = ?');
      params.push(util.cleanStr(ctx.query.folder, 200));
    }
    const q = util.cleanStr(ctx.query.q, 200);
    if (q) {
      where.push('d.name LIKE ? ESCAPE \'\\\'');
      params.push(util.safeLike(q));
    }

    const items = (await db.prepare(`
      SELECT d.*, c.name AS contractor_name
      FROM drive_files d LEFT JOIN contractors c ON c.id = d.contractor_id
      WHERE ${where.join(' AND ')}
      ORDER BY d.modified_at DESC NULLS LAST, d.name ASC
      LIMIT 1000
    `).all(...params));

    const folders = (await db.prepare(`
      SELECT folder_name, COUNT(*) AS c FROM drive_files
      WHERE folder_name IS NOT NULL GROUP BY folder_name ORDER BY folder_name
    `).all());

    return { items, folders };
  });

  route('GET', '/api/drive/files/:id/content', {}, async (ctx) => {
    const id = String(ctx.params.id || '');
    if (!/^[\w-]+$/.test(id)) throw util.badRequest('معرّف الملف غير صحيح.');
    const row = (await db.prepare('SELECT * FROM drive_files WHERE id = ?').get(id));
    if (!row) throw util.notFound('الملف غير موجود. جرّب المزامنة أولاً.');

    if (row.mime && row.mime.startsWith('application/vnd.google-apps.')) {
      throw util.badRequest('ملفات Google الأصلية تُفتح من الرابط في Drive.');
    }

    const { buf } = await drive.download(id);
    const encoded = encodeURIComponent(row.name || 'file');
    ctx.res.writeHead(200, {
      'Content-Type': row.mime || 'application/octet-stream',
      'Content-Length': buf.length,
      'Content-Disposition': `attachment; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'private, max-age=600',
      'X-Content-Type-Options': 'nosniff',
    });
    ctx.res.end(buf);
  });
};
