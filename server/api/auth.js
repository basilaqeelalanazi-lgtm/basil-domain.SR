'use strict';

const config = require('../config');
const { db } = require('../../db');
const auth = require('../auth');
const perms = require('../permissions');
const util = require('../util');
const constants = require('../constants');
const sitesSvc = require('../sites');
const { audit } = require('../audit');
const { cache } = require('../cache');

const loginAttempts = new Map(); // ip|username -> { fails, blockedUntil }
const MAX_AVATAR = 4 * 1024 * 1024;

function detectImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47
    && buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function checkRateLimit(key) {
  const now = Date.now();
  const rec = loginAttempts.get(key);
  if (rec && rec.blockedUntil > now) {
    const minutes = Math.ceil((rec.blockedUntil - now) / 60000);
    throw new util.HttpError(429, `محاولات دخول كثيرة. حاول بعد ${minutes} دقيقة.`, 'rate_limited');
  }
  if (loginAttempts.size > 5000) loginAttempts.clear();
}

function noteFailure(key) {
  const rec = loginAttempts.get(key) || { fails: 0, blockedUntil: 0 };
  rec.fails += 1;
  if (rec.fails >= 6) {
    rec.blockedUntil = Date.now() + 10 * 60 * 1000;
    rec.fails = 0;
  }
  loginAttempts.set(key, rec);
}

function cookieValue(req, token, maxAgeSeconds) {
  const parts = [
    `${config.SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  const proto = req.headers['x-forwarded-proto'] || '';
  if (proto === 'https') parts.push('Secure');
  return parts.join('; ');
}

async function metaPayload() {
  const sites = await sitesSvc.all();
  return cache.wrap('meta:v2', 3600 * 1000, () => ({
    appName: 'نظام إدارة الصيانة وأوامر العمل',
    version: config.APP_VERSION,
    today: util.todayKey(),
    roles: perms.ROLE_LABELS,
    sites,
    statuses: constants.STATUSES,
    priorities: constants.PRIORITIES,
    visitStatuses: constants.VISIT_STATUSES,
    contractorStatuses: constants.CONTRACTOR_STATUSES,
    contractStatuses: constants.CONTRACT_STATUSES,
    departments: constants.DEPARTMENTS,
    slaDays: config.SLA_DAYS,
    contractWarnDays: config.CONTRACT_WARN_DAYS,
  }));
}

async function sessionPayload(user) {
  return {
    user,
    permissions: perms.permissionsPayload(user),
    roleLabel: user.isOwner ? 'مدير النظام (ميثاق)' : perms.ROLE_LABELS[user.role] || user.role,
    meta: await metaPayload(),
  };
}

module.exports = (route) => {
  route('POST', '/api/auth/login', { public: true }, async (ctx) => {
    const body = await ctx.json();
    const username = util.cleanStr(body.username, 100);
    const password = String(body.password || '');
    if (!username || !password) throw util.badRequest('اسم المستخدم وكلمة المرور مطلوبان.');

    const key = `${ctx.ip}|${username.toLowerCase()}`;
    checkRateLimit(key);

    const row = (await db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username));
    const ok = row && row.active && auth.verifyPassword(password, row.password_hash);
    if (!ok) {
      noteFailure(key);
      throw new util.HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة.', 'invalid_credentials');
    }
    loginAttempts.delete(key);

    const remember = body.remember !== false;
    const session = await auth.createSession(row, {
      ip: ctx.ip,
      userAgent: ctx.req.headers['user-agent'],
      remember,
    });

    ctx.res.setHeader('Set-Cookie', cookieValue(ctx.req, session.token,
      Math.floor((session.expiresAt - Date.now()) / 1000)));

    const user = auth.publicUser((await db.prepare('SELECT * FROM users WHERE id = ?').get(row.id)));
    await audit(user, 'تسجيل دخول', 'user', user.id, null, ctx.ip);
    return sessionPayload(user);
  });

  route('POST', '/api/auth/logout', {}, async (ctx) => {
    if (ctx.token) {
      const user = ctx.user;
      await auth.destroySession(ctx.token);
      ctx.res.setHeader('Set-Cookie', `${config.SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
      await audit(user, 'تسجيل خروج', 'user', user.id, null, ctx.ip);
    }
    return { success: true };
  });

  route('GET', '/api/auth/me', {}, async (ctx) => {
    return sessionPayload(ctx.user);
  });

  route('POST', '/api/auth/password', {}, async (ctx) => {
    const body = await ctx.json();
    const oldPassword = String(body.oldPassword || '');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 8) throw util.badRequest('كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف.');
    if (newPassword === oldPassword) throw util.badRequest('كلمة المرور الجديدة يجب أن تختلف عن القديمة.');

    const row = (await db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id));
    if (!auth.verifyPassword(oldPassword, row.password_hash)) {
      throw util.badRequest('كلمة المرور الحالية غير صحيحة.');
    }

    const now = Date.now();
    (await db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?')
      .run(auth.hashPassword(newPassword), now, row.id));

    // إبطال بقية الجلسات مع الإبقاء على الجلسة الحالية
    const currentHash = util.sha256(ctx.token);
    (await db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(row.id, currentHash));

    await audit(ctx.user, 'تغيير كلمة المرور', 'user', row.id, null, ctx.ip);
    return { success: true, message: 'تم تغيير كلمة المرور بنجاح.' };
  });

  route('POST', '/api/auth/avatar', {}, async (ctx) => {
    const { files } = await ctx.multipart();
    const file = files.find((f) => f.field === 'file') || files[0];
    if (!file || !file.data || !file.data.length) throw util.badRequest('لم يتم اختيار صورة.');
    if (file.data.length > MAX_AVATAR) throw util.badRequest('حجم الصورة يتجاوز الحد المسموح (4 ميجابايت).');
    const mime = detectImageMime(file.data);
    if (!mime) throw util.badRequest('صيغة الصورة غير مدعومة (المسموح: PNG أو JPG أو WebP).');

    const now = Date.now();
    (await db.prepare('UPDATE users SET avatar_mime = ?, avatar_data = ?, avatar_updated_at = ?, updated_at = ? WHERE id = ?')
      .run(mime, file.data, now, now, ctx.user.id));
    auth.clearSessionCache();
    await audit(ctx.user, 'تحديث الصورة الشخصية', 'user', ctx.user.id, null, ctx.ip);
    const updated = (await db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id));
    return { user: auth.publicUser(updated), message: 'تم تحديث الصورة الشخصية.' };
  });

  route('DELETE', '/api/auth/avatar', {}, async (ctx) => {
    const now = Date.now();
    (await db.prepare('UPDATE users SET avatar_mime = NULL, avatar_data = NULL, avatar_updated_at = NULL, updated_at = ? WHERE id = ?')
      .run(now, ctx.user.id));
    auth.clearSessionCache();
    await audit(ctx.user, 'إزالة الصورة الشخصية', 'user', ctx.user.id, null, ctx.ip);
    const updated = (await db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id));
    return { user: auth.publicUser(updated), message: 'تمت إزالة الصورة الشخصية.' };
  });

  route('GET', '/api/avatar/:id', {}, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const row = (await db.prepare('SELECT id, avatar_mime, avatar_data FROM users WHERE id = ?').get(id));
    if (!row || !row.avatar_data) throw util.notFound('الصورة غير موجودة.');
    const buf = Buffer.from(row.avatar_data);
    ctx.res.writeHead(200, {
      'Content-Type': row.avatar_mime || 'image/jpeg',
      'Content-Length': buf.length,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    ctx.res.end(buf);
  });
};
