'use strict';

/**
 * تكامل Google Drive:
 * الطريقة المفضلة: OAuth لحساب الشركة (الملفات تخص المستخدم وتُحسب على مساحته)
 * - GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET / GOOGLE_OAUTH_REFRESH_TOKEN
 *   أو GOOGLE_OAUTH_JSON يحتوي {client_id, client_secret, refresh_token}
 * بديل: Service Account
 * - GOOGLE_SA_JSON : محتوى مفتاح الحساب (JSON) كمتغير بيئة
 * - GOOGLE_SA_FILE : أو مسار ملف المفتاح
 * - GOOGLE_DRIVE_FOLDER_ID : معرّف المجلد الجذر
 * - GOOGLE_DRIVE_ATTACHMENTS_FOLDER_ID : مجلد رفع المرفقات (اختياري)
 * المرفقات الجديدة تُرفع إلى Drive وتُحذف منه، وليس إلى قاعدة البيانات.
 */

const fs = require('node:fs');
const crypto = require('node:crypto');
const { db } = require('../db');

const SCOPES = 'https://www.googleapis.com/auth/drive';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DEFAULT_ATTACHMENTS_FOLDER = '15QjCkOqiuoAx09u-3rm-0ciydGfDWD72';

let saCache;
let oauthCache;
let token = null;

function oauthClient() {
  if (oauthCache !== undefined) return oauthCache;
  oauthCache = null;
  let data = null;
  try {
    if (process.env.GOOGLE_OAUTH_JSON) {
      data = JSON.parse(process.env.GOOGLE_OAUTH_JSON);
    } else if (process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET && process.env.GOOGLE_OAUTH_REFRESH_TOKEN) {
      data = {
        client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
        client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
        refresh_token: process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
      };
    }
  } catch (err) {
    console.error('[drive] تعذر قراءة إعداد OAuth:', err.message);
  }
  if (data && data.client_id && data.client_secret && data.refresh_token) oauthCache = data;
  return oauthCache;
}

function serviceAccount() {
  if (saCache !== undefined) return saCache;
  saCache = null;
  try {
    if (process.env.GOOGLE_SA_JSON) {
      saCache = JSON.parse(process.env.GOOGLE_SA_JSON);
    } else if (process.env.GOOGLE_SA_FILE) {
      saCache = JSON.parse(fs.readFileSync(process.env.GOOGLE_SA_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('[drive] تعذر قراءة مفتاح الحساب:', err.message);
    saCache = null;
  }
  return saCache;
}

function folderId() {
  return process.env.GOOGLE_DRIVE_FOLDER_ID || '';
}

function attachmentsFolderId() {
  return process.env.GOOGLE_DRIVE_ATTACHMENTS_FOLDER_ID
    || process.env.GOOGLE_DRIVE_FOLDER_ID
    || DEFAULT_ATTACHMENTS_FOLDER;
}

function hasCredentials() {
  if (oauthClient()) return true;
  const sa = serviceAccount();
  return !!(sa && sa.client_email && sa.private_key);
}

function isConfigured() {
  return hasCredentials() && !!folderId();
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

async function accessToken() {
  if (token && token.expiresAt - 60 > Date.now()) return token.value;

  const oc = oauthClient();
  if (oc) {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: oc.client_id,
        client_secret: oc.client_secret,
        refresh_token: oc.refresh_token,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      const detail = data.error_description || data.error || `HTTP ${res.status}`;
      throw new Error(`فشل تجديد صلاحية Drive: ${detail}`);
    }
    token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
    return token.value;
  }

  const sa = serviceAccount();
  if (!sa) throw new Error('لم يتم ضبط بيانات اعتماد Google Drive.');

  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: SCOPES,
    aud: TOKEN_URL,
    exp: now + 3600,
    iat: now,
  }));
  const signingInput = `${header}.${claim}`;
  const signature = crypto.createSign('RSA-SHA256')
    .update(signingInput)
    .sign(String(sa.private_key).replace(/\\n/g, '\n'));
  const assertion = `${signingInput}.${b64url(signature)}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`فشل الحصول على صلاحية Drive (${res.status}): ${text.slice(0, 300)}`);
  }
  const data = await res.json();
  token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return token.value;
}

async function driveGet(pathname, { query, raw } = {}) {
  const at = await accessToken();
  const url = new URL(API + pathname);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${at}` } });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Drive API ${res.status}: ${text.slice(0, 300)}`);
  }
  return raw ? res : res.json();
}

async function listChildren(parentId) {
  const out = [];
  let pageToken = '';
  for (let guard = 0; guard < 20; guard++) {
    const query = {
      q: `'${parentId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, webViewLink)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    };
    if (pageToken) query.pageToken = pageToken;
    const data = await driveGet('/files', { query });
    out.push(...(data.files || []));
    pageToken = data.nextPageToken || '';
    if (!pageToken) break;
  }
  return out;
}

function normName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim();
}

/**
 * يمشي على المجلد الجذري: كل مجلد فرعي = مقاول باطن، وملفاته (وأي مجلدات أعمق)
 * تُنسب له. الملفات المباشرة في الجذر تُحفظ بلا مقاول.
 */
async function scan() {
  const root = folderId();
  if (!isConfigured()) {
    const err = new Error('Google Drive غير مهيأ. أضف GOOGLE_SA_JSON و GOOGLE_DRIVE_FOLDER_ID.');
    err.code = 'drive_not_configured';
    throw err;
  }

  const files = [];
  const topChildren = await listChildren(root);
  for (const child of topChildren) {
    if (child.mimeType === 'application/vnd.google-apps.folder') {
      files.push(...await scanFolder(child.id, child.name, 1));
    } else {
      files.push({ ...child, folderName: null });
    }
  }
  return files;
}

async function scanFolder(id, folderName, depth) {
  const out = [];
  const children = await listChildren(id);
  for (const child of children) {
    if (child.mimeType === 'application/vnd.google-apps.folder') {
      if (depth < 3) out.push(...await scanFolder(child.id, folderName, depth + 1));
    } else {
      out.push({ ...child, folderName });
    }
  }
  return out;
}

function contractorMatcher(contractors) {
  const index = [];
  for (const c of contractors) {
    for (const candidate of [c.name, c.company]) {
      const n = normName(candidate);
      if (n.length >= 3) index.push({ id: c.id, norm: n });
    }
  }
  index.sort((a, b) => b.norm.length - a.norm.length);
  return (folderName) => {
    const f = normName(folderName);
    if (!f) return null;
    for (const entry of index) {
      if (f.includes(entry.norm) || entry.norm.includes(f)) return entry.id;
    }
    return null;
  };
}

async function sync() {
  const contractors = await db.prepare('SELECT id, name, company FROM contractors').all();
  const match = contractorMatcher(contractors);
  const files = await scan();
  const now = Date.now();

  let linked = 0;
  const folders = new Set();
  const unmatched = new Set();

  for (const f of files) {
    let contractorId = null;
    if (f.folderName) {
      folders.add(f.folderName);
      contractorId = match(f.folderName);
      if (contractorId) linked++;
      else if (unmatched.size < 100) unmatched.add(f.folderName);
    }
    await db.prepare(`
      INSERT INTO drive_files (id, drive_parent, folder_name, name, mime, size, modified_at, web_link, contractor_id, work_order_id, synced_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
      ON CONFLICT(id) DO UPDATE SET
        drive_parent = excluded.drive_parent,
        folder_name = excluded.folder_name,
        name = excluded.name,
        mime = excluded.mime,
        size = excluded.size,
        modified_at = excluded.modified_at,
        web_link = excluded.web_link,
        contractor_id = excluded.contractor_id,
        synced_at = excluded.synced_at
    `).run(
      f.id, null, f.folderName, f.name, f.mimeType || null,
      f.size ? Number(f.size) : null,
      f.modifiedTime ? Date.parse(f.modifiedTime) : null,
      f.webViewLink || null, contractorId, now,
    );
  }

  return {
    files: files.length,
    linked,
    folders: folders.size,
    unmatchedFolders: [...unmatched],
    syncedAt: now,
  };
}

async function download(fileId) {
  const res = await driveGet(`/files/${encodeURIComponent(fileId)}`, {
    query: { alt: 'media', supportsAllDrives: 'true' },
    raw: true,
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, headers: res.headers };
}

/** رفع الملف كما هو عبر Resumable Upload بدون تقليل الجودة. */
async function uploadFile({ buffer, name, mime, appProperties, folderId: targetFolderId }) {
  if (!hasCredentials()) {
    const err = new Error('Google Drive غير مهيأ. أضف GOOGLE_SA_JSON أولاً.');
    err.code = 'drive_not_configured';
    throw err;
  }
  const at = await accessToken();
  const folder = targetFolderId || attachmentsFolderId();

  const init = await fetch(`${UPLOAD_API}/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${at}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mime || 'application/octet-stream',
      'X-Upload-Content-Length': String(buffer.length),
    },
    body: JSON.stringify({
      name,
      parents: [folder],
      mimeType: mime || 'application/octet-stream',
      appProperties: appProperties || {},
    }),
  });
  if (!init.ok) {
    const text = await init.text();
    throw new Error(`تعذر بدء الرفع إلى Drive (${init.status}): ${text.slice(0, 300)}`);
  }
  const location = init.headers.get('location');
  if (!location) throw new Error('لم يُرجع Drive رابط الرفع.');

  const put = await fetch(location, {
    method: 'PUT',
    headers: {
      'Content-Type': mime || 'application/octet-stream',
      'Content-Length': String(buffer.length),
    },
    body: buffer,
  });
  if (!put.ok) {
    const text = await put.text();
    throw new Error(`فشل رفع الملف إلى Drive (${put.status}): ${text.slice(0, 300)}`);
  }
  return put.json();
}

/** البحث عن مجلد فرعي بالاسم داخل أب محدد أو إنشاؤه عند عدم وجوده. */
async function ensureFolder(name, parentId) {
  const safeName = String(name || '').replace(/'/g, "\\'").trim();
  const res = await driveGet('/files', {
    query: {
      q: `'${parentId}' in parents and name = '${safeName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'files(id, name)',
      pageSize: '10',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    },
  });
  if (res.files && res.files.length) return res.files[0].id;

  const at = await accessToken();
  const create = await fetch(`${API}/files?supportsAllDrives=true&fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${at}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({
      name: String(name || '').trim(),
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  });
  if (!create.ok) {
    const text = await create.text();
    throw new Error(`تعذر إنشاء مجلد «${name}» في Drive (${create.status}): ${text.slice(0, 300)}`);
  }
  const created = await create.json();
  return created.id;
}

/** إنشاء/جلب مسار مجلدات متداخلة داخل Drive (مثال: ['تقارير أوامر العمل', '2026', 'مستشفى الرعاية المديدة']). */
async function ensureFolderPath(parts, rootFolderId) {
  let current = rootFolderId || attachmentsFolderId();
  for (const part of (parts || [])) {
    const label = String(part || '').trim();
    if (!label) continue;
    current = await ensureFolder(label, current);
  }
  return current;
}

async function deleteFile(fileId) {
  const at = await accessToken();
  const res = await fetch(`${API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${at}` },
  });
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(`فشل حذف الملف من Drive (${res.status}): ${text.slice(0, 300)}`);
  }
}

module.exports = {
  isConfigured,
  hasCredentials,
  sync,
  download,
  uploadFile,
  deleteFile,
  ensureFolderPath,
  folderId,
  attachmentsFolderId,
};
