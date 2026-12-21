'use strict';

const crypto = require('node:crypto');
const { db } = require('../db');
const { sha256, randomToken } = require('./util');
const config = require('./config');
const perms = require('./permissions');

// ---------- كلمات المرور (scrypt) ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `s1$16384$8$1$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 6 || parts[0] !== 's1') return false;
    const [, N, r, p, saltHex, hashHex] = parts;
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(String(password), salt, expected.length, {
      N: parseInt(N, 10), r: parseInt(r, 10), p: parseInt(p, 10),
    });
    return crypto.timingSafeEqual(expected, actual);
  } catch (_) {
    return false;
  }
}

// ---------- الجلسات ----------
// كاش قصير في الذاكرة لتقليل استعلامات قاعدة البيانات عند كل طلب
const sessionCache = new Map(); // hash -> { user, expiresAt }
const SESSION_CACHE_TTL = 30 * 1000;

function publicUser(row) {
  const isOwner = !!row.is_owner;
  const hasExplicit = row.allowed_sections !== null && row.allowed_sections !== undefined;
  const allowedSections = isOwner
    ? perms.SECTION_KEYS.slice()
    : (hasExplicit
      ? perms.normalizeAllowedSections(row.role, row.allowed_sections, false)
      : perms.deriveLegacySections({
        role: row.role,
        isOwner: false,
        showDashboard: !!row.show_dashboard,
        showContractors: !!row.show_contractors,
        showAdmin: !!row.show_admin,
        hiddenSections: row.hidden_sections,
      }));
  const allowedSet = new Set(allowedSections);
  const hiddenSections = isOwner ? [] : perms.SECTION_KEYS.filter((k) => !allowedSet.has(k));
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    position: row.position || '',
    role: row.role,
    isOwner,
    allowedSites: String(row.allowed_sites || '').split(',').map((s) => s.trim()).filter(Boolean),
    allowedSections,
    hiddenSections,
    mustChangePassword: !!row.must_change_password,
    lastLoginAt: row.last_login_at || null,
    avatarUpdatedAt: row.avatar_updated_at || null,
    canCreateWo: !!row.can_create_wo,
    canEditWo: !!row.can_edit_wo,
    canCloseWo: !!row.can_close_wo,
    canDeliverWo: !!row.can_deliver_wo,
    maxWoAttachments: Number(row.max_wo_attachments) || 4,
    canDeleteWoAttachments: !!row.can_delete_wo_attachments,
    canCreateUsers: isOwner || (row.role === perms.ROLES.ADMIN && !!row.can_create_users),
    canDisableUsers: isOwner || (row.role === perms.ROLES.ADMIN && !!row.can_disable_users),
    showDashboard: allowedSet.has('dashboard'),
    showContractors: allowedSet.has('contractors') || allowedSet.has('contracts') || allowedSet.has('visits'),
    showAdmin: allowedSet.has('reports') || allowedSet.has('activity') || (row.role === perms.ROLES.ADMIN && (allowedSet.has('users') || allowedSet.has('import-legacy'))),
  };
}

async function createSession(userRow, { ip, userAgent, remember }) {
  const raw = randomToken(32);
  const hash = sha256(raw);
  const now = Date.now();
  const ttl = remember ? config.SESSION_REMEMBER_MS : config.SESSION_TTL_MS;
  await db.prepare(`INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent)
              VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(hash, userRow.id, now, now + ttl, now, ip || '', String(userAgent || '').slice(0, 300));
  await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userRow.id);
  sessionCache.delete(hash);
  return { token: raw, expiresAt: now + ttl };
}

async function destroySession(rawToken) {
  if (!rawToken) return;
  const hash = sha256(rawToken);
  await db.prepare('DELETE FROM sessions WHERE id = ?').run(hash);
  sessionCache.delete(hash);
}

async function touchSession(hash, expiresAt) {
  const now = Date.now();
  await db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now, hash);
  if (expiresAt - now < 24 * 3600 * 1000) {
    const extended = now + 7 * 24 * 3600 * 1000;
    await db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(extended, hash);
  }
}

async function getSession(rawToken) {
  if (!rawToken) return null;
  const hash = sha256(rawToken);
  const cached = sessionCache.get(hash);
  if (cached && cached.expiresAt > Date.now()) return cached.user;

  const row = await db.prepare(`
    SELECT s.id AS sid, s.expires_at, u.*
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ? AND s.expires_at > ?
  `).get(hash, Date.now());

  if (!row || !row.active) {
    if (row) await db.prepare('DELETE FROM sessions WHERE id = ?').run(hash);
    sessionCache.delete(hash);
    return null;
  }

  const user = publicUser(row);
  sessionCache.set(hash, { user, expiresAt: row.expires_at });
  setTimeout(() => {
    const c = sessionCache.get(hash);
    if (c && c.expiresAt === row.expires_at) sessionCache.delete(hash);
  }, SESSION_CACHE_TTL).unref?.();

  // تحديث خفيف بحد أقصى مرة كل دقيقة
  await touchSession(hash, row.expires_at);
  return user;
}

async function invalidateUserSessions(userId) {
  await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  sessionCache.clear();
}

function clearSessionCache() {
  sessionCache.clear();
}

module.exports = {
  hashPassword,
  verifyPassword,
  publicUser,
  createSession,
  destroySession,
  getSession,
  invalidateUserSessions,
  clearSessionCache,
};
