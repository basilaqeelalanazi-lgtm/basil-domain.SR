'use strict';

const util = require('../util');
const sitesSvc = require('../sites');
const { audit } = require('../audit');

function fail(err) {
  if (err.message === 'CODE_INVALID') throw util.badRequest('رمز الموقع يجب أن يكون بالإنجليزية (حروف/أرقام) بطول 2–20 حرفاً.');
  if (err.message === 'NAME_REQUIRED') throw util.badRequest('اسم الموقع بالعربية مطلوب.');
  if (err.message === 'CODE_TAKEN') throw util.conflict('رمز الموقع مستخدم مسبقاً.');
  if (err.message === 'NOT_FOUND') throw util.notFound('الموقع غير موجود.');
  throw err;
}

module.exports = (route) => {
  route('GET', '/api/sites', {}, async () => {
    return { sites: await sitesSvc.all() };
  });

  route('POST', '/api/sites', { action: 'user.manage' }, async (ctx) => {
    const body = await ctx.json();
    let sites;
    try {
      sites = await sitesSvc.create({
        code: util.cleanStr(body.code, 20),
        nameAr: util.cleanStr(body.nameAr, 100),
        nameEn: util.cleanStr(body.nameEn, 100),
      });
    } catch (err) { fail(err); }
    await audit(ctx.user, 'إضافة موقع', 'site', body.code, body.nameAr, ctx.ip);
    return { sites, message: 'تمت إضافة الموقع.' };
  });

  route('PATCH', '/api/sites/:id', { action: 'user.manage' }, async (ctx) => {
    const body = await ctx.json();
    let sites;
    try {
      sites = await sitesSvc.update(util.cleanStr(ctx.params.id, 20), {
        nameAr: util.cleanStr(body.nameAr, 100),
        nameEn: util.cleanStr(body.nameEn, 100),
      });
    } catch (err) { fail(err); }
    await audit(ctx.user, 'تعديل موقع', 'site', ctx.params.id, body.nameAr, ctx.ip);
    return { sites, message: 'تم حفظ بيانات الموقع.' };
  });
};
