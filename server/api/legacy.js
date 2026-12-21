'use strict';

const path = require('node:path');
const config = require('../config');
const util = require('../util');
const { audit } = require('../audit');
const { importCsv, TYPES } = require('../legacy-import');

module.exports = (route) => {
  route('POST', '/api/legacy/import', { action: 'legacy.import' }, async (ctx) => {
    const { fields, files } = await ctx.multipart();
    const type = util.cleanStr(fields.type, 20);
    const site = util.cleanStr(fields.site, 12);
    const source = util.cleanStr(fields.source, 200);
    const dryRun = String(fields.dryRun || '') === '1';

    if (!TYPES.has(type)) throw util.badRequest('نوع الاستيراد غير صحيح.');
    if (!files.length) throw util.badRequest('اختر ملف CSV للاستيراد.');
    const file = files[0];
    if (!file.data.length) throw util.badRequest('الملف فارغ.');
    if (file.data.length > config.MAX_UPLOAD) {
      throw util.badRequest(`حجم الملف يتجاوز الحد المسموح (${Math.round(config.MAX_UPLOAD / 1024 / 1024)} ميجابايت).`);
    }
    if (!/\.csv$/i.test(file.filename) && !/^text\/(csv|plain)$/i.test(file.mime)) {
      throw util.badRequest('الصيغة المدعومة هي CSV فقط (صدّر الشيت كـ CSV).');
    }

    let result;
    try {
      result = await importCsv({
        csvText: file.data.toString('utf8'),
        type,
        site,
        source: source || path.basename(file.filename),
        dryRun,
      });
    } catch (err) {
      throw util.badRequest(err.message || 'تعذر استيراد الملف.');
    }

    if (!dryRun) {
      await audit(ctx.user, 'استيراد بيانات قديمة', 'legacy', site || null,
        `${type} — مضاف ${result.inserted || 0}، محدث ${result.updated || 0}، متجاوز ${result.skipped || 0}`,
        ctx.ip);
    }
    return result;
  });
};
