'use strict';

const { db } = require('../../db');
const util = require('../util');
const auth = require('../auth');
const perms = require('../permissions');
const sitesSvc = require('../sites');
const { audit } = require('../audit');
const { invalidateData } = require('../cache');

const ROLE_KEYS = Object.values(perms.ROLES);
const FLAG_KEYS = ['canCreateWo', 'canEditWo', 'canCloseWo', 'canDeliverWo', 'canDeleteWoAttachments', 'showDashboard', 'showContractors', 'showAdmin'];
const FLAG_COLUMNS = {
  canCreateWo: 'can_create_wo', canEditWo: 'can_edit_wo', canCloseWo: 'can_close_wo', canDeliverWo: 'can_deliver_wo',
  canDeleteWoAttachments: 'can_delete_wo_attachments',
  showDashboard: 'show_dashboard', showContractors: 'show_contractors', showAdmin: 'show_admin',
};
const ACTION_FLAG_KEYS = new Set(['canCreateWo', 'canEditWo', 'canCloseWo', 'canDeliverWo', 'canDeleteWoAttachments']);

async function countActiveAdmins() {
  return ((await db.prepare(`SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1`).get()).c);
}

async function validateSites(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(',');
  const known = await sitesSvc.ids();
  const clean = list.map((s) => String(s).trim()).filter((s) => known.includes(s));
  if (!clean.length) throw util.badRequest('يجب اختيار موقع واحد على الأقل للمستخدم.');
  return [...new Set(clean)].join(',');
}

function normalizeFlags(role, body, existing) {
  const sameRole = existing && existing.role === role;
  if (role === perms.ROLES.ADMIN) {
    return {
      can_create_wo: 1, can_edit_wo: 1, can_close_wo: 1, can_deliver_wo: 1,
      can_delete_wo_attachments: 1,
      show_dashboard: 1, show_contractors: 1, show_admin: 1,
    };
  }
  if (role === perms.ROLES.TECHNICIAN) {
    let canDelete = 1;
    if (body.canDeleteWoAttachments !== undefined) canDelete = body.canDeleteWoAttachments ? 1 : 0;
    else if (sameRole) canDelete = existing.can_delete_wo_attachments ? 1 : 0;
    return {
      can_create_wo: 0, can_edit_wo: 0, can_close_wo: 0, can_deliver_wo: 0,
      can_delete_wo_attachments: canDelete,
      show_dashboard: 0, show_contractors: 0, show_admin: 0,
    };
  }
  const out = {};
  for (const k of FLAG_KEYS) {
    const col = FLAG_COLUMNS[k];
    if (body[k] !== undefined) out[col] = body[k] ? 1 : 0;
    else if (sameRole) out[col] = existing[col] ? 1 : 0;
    else out[col] = ACTION_FLAG_KEYS.has(k) ? 1 : 0;
  }
  return out;
}

function normalizeMaxAttachments(role, body, existing) {
  if (role === perms.ROLES.ADMIN) return perms.MAX_WO_ATTACHMENTS;
  if (body.maxWoAttachments === undefined || body.maxWoAttachments === null || body.maxWoAttachments === '') {
    if (existing && existing.role === role && Number.isInteger(Number(existing.max_wo_attachments))) {
      return Math.min(Math.max(Number(existing.max_wo_attachments), 1), perms.MAX_WO_ATTACHMENTS_LIMIT);
    }
    return perms.MAX_WO_ATTACHMENTS;
  }
  const n = Number(body.maxWoAttachments);
  if (!Number.isInteger(n) || n < 1 || n > perms.MAX_WO_ATTACHMENTS_LIMIT) {
    throw util.badRequest(`حد الصور على أمر العمل يجب أن يكون رقماً من 1 إلى ${perms.MAX_WO_ATTACHMENTS_LIMIT}.`);
  }
  return n;
}

function normalizeHiddenSections(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(',');
  const wanted = new Set(list.map((s) => String(s).trim()).filter((s) => perms.SECTION_KEYS.includes(s)));
  return perms.SECTION_KEYS.filter((k) => wanted.has(k)).join(',');
}

module.exports = (route) => {
  route('GET', '/api/users', { action: 'user.manage' }, async () => {
    const items = (await db.prepare(`
      SELECT id, username, name, position, role, active, allowed_sites, phone, email,
             must_change_password, created_at, last_login_at, avatar_updated_at, avatar_mime,
             can_create_wo, can_edit_wo, can_close_wo, can_deliver_wo,
             max_wo_attachments, can_delete_wo_attachments,
             show_dashboard, show_contractors, show_admin, is_owner, hidden_sections
      FROM users ORDER BY active DESC, name COLLATE NOCASE
    `).all());
    return { items };
  });

  route('POST', '/api/users', { action: 'user.manage' }, async (ctx) => {
    const body = await ctx.json();
    const username = util.requireStr(body.username, 'اسم المستخدم', 60);
    if (!/^[A-Za-z0-9._-]{3,60}$/.test(username)) {
      throw util.badRequest('اسم المستخدم يجب أن يكون بالإنجليزية (حروف/أرقام) بطول 3 أحرف على الأقل.');
    }
    const name = util.requireStr(body.name, 'الاسم', 120);
    const role = util.oneOf(body.role, ROLE_KEYS, 'الدور');
    const password = String(body.password || '');
    if (password.length < 8) throw util.badRequest('كلمة المرور يجب ألا تقل عن 8 أحرف.');
    if ((await db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username))) {
      throw util.conflict('اسم المستخدم مستخدم مسبقاً.');
    }
    const now = Date.now();
    const flags = normalizeFlags(role, body, null);
    const maxWoAttachments = normalizeMaxAttachments(role, body, null);
    const hiddenSections = ctx.user.isOwner ? normalizeHiddenSections(body.hiddenSections) : '';
    const info = (await db.prepare(`
      INSERT INTO users (username, password_hash, name, position, role, active, allowed_sites, phone, email,
        must_change_password, created_at, updated_at,
        can_create_wo, can_edit_wo, can_close_wo, can_deliver_wo, max_wo_attachments, can_delete_wo_attachments,
        show_dashboard, show_contractors, show_admin, hidden_sections)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(username, auth.hashPassword(password), name, util.optStr(body.position, 120),
      role, body.active === false ? 0 : 1, await validateSites(body.allowedSites),
      util.optStr(body.phone, 50), util.optStr(body.email, 150), now, now,
      flags.can_create_wo, flags.can_edit_wo, flags.can_close_wo, flags.can_deliver_wo,
      maxWoAttachments, flags.can_delete_wo_attachments,
      flags.show_dashboard, flags.show_contractors, flags.show_admin, hiddenSections));

    await audit(ctx.user, 'إضافة مستخدم', 'user', Number(info.lastInsertRowid), `${username} (${role})`, ctx.ip);
    invalidateData();
    return { id: Number(info.lastInsertRowid), message: 'تم إضافة المستخدم.' };
  });

  route('PATCH', '/api/users/:id', { action: 'user.manage' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const existing = (await db.prepare('SELECT * FROM users WHERE id = ?').get(id));
    if (!existing) throw util.notFound('المستخدم غير موجود.');
    if (existing.is_owner) throw util.forbidden('لا يمكن تعديل حساب مدير النظام (ميثاق) المحمي.');

    const body = await ctx.json();
    const role = body.role !== undefined ? util.oneOf(body.role, ROLE_KEYS, 'الدور') : existing.role;
    const active = body.active !== undefined ? (body.active ? 1 : 0) : existing.active;
    const name = body.name !== undefined ? util.requireStr(body.name, 'الاسم', 120) : existing.name;
    const allowedSites = body.allowedSites !== undefined || body.role !== undefined
      ? await validateSites(body.allowedSites !== undefined ? body.allowedSites : existing.allowed_sites)
      : existing.allowed_sites;
    const flags = normalizeFlags(role, body, existing);
    const maxWoAttachments = normalizeMaxAttachments(role, body, existing);
    const hiddenSections = ctx.user.isOwner && body.hiddenSections !== undefined
      ? normalizeHiddenSections(body.hiddenSections)
      : (existing.hidden_sections || '');

    if (id === ctx.user.id && !active) throw util.badRequest('لا يمكنك تعطيل حسابك الحالي.');
    if (existing.role === 'admin' && (role !== 'admin' || !active)) {
      if (await countActiveAdmins() <= 1) throw util.badRequest('لا يمكن تعطيل آخر حساب مدير في النظام.');
    }

    let passwordHash = existing.password_hash;
    let mustChange = existing.must_change_password;
    if (body.password !== undefined && body.password !== '') {
      const password = String(body.password);
      if (password.length < 8) throw util.badRequest('كلمة المرور يجب ألا تقل عن 8 أحرف.');
      passwordHash = auth.hashPassword(password);
      mustChange = 1;
    }

    (await db.prepare(`
      UPDATE users SET name = ?, position = ?, role = ?, active = ?, allowed_sites = ?, phone = ?, email = ?,
        password_hash = ?, must_change_password = ?, updated_at = ?,
        can_create_wo = ?, can_edit_wo = ?, can_close_wo = ?, can_deliver_wo = ?,
        max_wo_attachments = ?, can_delete_wo_attachments = ?,
        show_dashboard = ?, show_contractors = ?, show_admin = ?, hidden_sections = ?
      WHERE id = ?
    `).run(name, body.position !== undefined ? util.optStr(body.position, 120) : existing.position,
      role, active, allowedSites,
      body.phone !== undefined ? util.optStr(body.phone, 50) : existing.phone,
      body.email !== undefined ? util.optStr(body.email, 150) : existing.email,
      passwordHash, mustChange, Date.now(),
      flags.can_create_wo, flags.can_edit_wo, flags.can_close_wo, flags.can_deliver_wo,
      maxWoAttachments, flags.can_delete_wo_attachments,
      flags.show_dashboard, flags.show_contractors, flags.show_admin, hiddenSections,
      id));

    if (!active || body.password !== undefined) await auth.invalidateUserSessions(id);
    auth.clearSessionCache();
    await audit(ctx.user, 'تعديل مستخدم', 'user', id, `${existing.username}${body.password ? ' (إعادة تعيين كلمة المرور)' : ''}`, ctx.ip);
    return { success: true, message: 'تم تحديث بيانات المستخدم.' };
  });

  route('DELETE', '/api/users/:id', { action: 'user.manage' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    if (id === ctx.user.id) throw util.badRequest('لا يمكنك حذف حسابك الحالي.');
    const existing = (await db.prepare('SELECT * FROM users WHERE id = ?').get(id));
    if (!existing) throw util.notFound('المستخدم غير موجود.');
    if (existing.is_owner) throw util.forbidden('لا يمكن حذف حساب مدير النظام (ميثاق) المحمي.');
    if (existing.role === 'admin' && existing.active && await countActiveAdmins() <= 1) {
      throw util.badRequest('لا يمكن حذف آخر حساب مدير في النظام.');
    }
    (await db.prepare('DELETE FROM users WHERE id = ?').run(id));
    await auth.invalidateUserSessions(id);
    await audit(ctx.user, 'حذف مستخدم', 'user', id, existing.username, ctx.ip);
    invalidateData();
    return { success: true, message: 'تم حذف المستخدم نهائياً.' };
  });
};
