import { translateText, L } from './i18n.js';

export class ApiError extends Error {
  constructor(message, status, code, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

let unauthorizedHandler = null;
export function onUnauthorized(fn) { unauthorizedHandler = fn; }

export const CLIENT_ID = (() => {
  try { return crypto.randomUUID().replace(/-/g, '').slice(0, 24); } catch (_) {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
})();

async function parseBody(res) {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return null;
  try { return await res.json(); } catch (_) { return null; }
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET' && method !== 'HEAD') {
    headers['x-csrf'] = '1';
    headers['x-client-id'] = CLIENT_ID;
  }
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin', cache: 'no-store' });
  } catch (_) {
    throw new ApiError(translateText('تعذر الاتصال بالخادم. تحقق من الشبكة ثم أعد المحاولة.'), 0, 'network');
  }

  const data = await parseBody(res);

  if (res.status === 401) {
    if (unauthorizedHandler) unauthorizedHandler();
    throw new ApiError(translateText(data?.error?.message || 'انتهت الجلسة. يرجى تسجيل الدخول.'), 401, 'unauthorized');
  }
  if (!res.ok) {
    const fallback = res.status === 502
      ? L(
        'الخادم غير متاح مؤقتًا (502). حدّث الصفحة بعد قليل؛ إذا تكرر الخطأ فتحقق من سجل تشغيل الخدمة.',
        'The server is temporarily unavailable (502). Reload shortly; if it persists, check the service logs.',
        'سرور عارضی طور پر دستیاب نہیں (502)۔ کچھ دیر بعد صفحہ تازہ کریں؛ مسئلہ برقرار رہے تو سروس لاگز دیکھیں۔',
        'सर्वर अस्थायी रूप से उपलब्ध नहीं है (502)। थोड़ी देर बाद पेज रीफ़्रेश करें; समस्या बनी रहे तो सेवा लॉग देखें।'
      )
      : L(
        `تعذر إتمام العملية (${res.status}).`,
        `The operation could not be completed (${res.status}).`,
        `کارروائی مکمل نہیں ہو سکی (${res.status})۔`,
        `कार्रवाई पूरी नहीं हो सकी (${res.status})।`
      );
    throw new ApiError(translateText(data?.error?.message || fallback), res.status, data?.error?.code || 'error', data);
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body: body ?? {} }),
  patch: (path, body) => request(path, { method: 'PATCH', body: body ?? {} }),
  put: (path, body) => request(path, { method: 'PUT', body: body ?? {} }),
  del: (path) => request(path, { method: 'DELETE', body: {} }),
};

async function multipartRequest(pathname, fd, fallbackMessage) {
  let res;
  try {
    res = await fetch(pathname, {
      method: 'POST',
      headers: { 'x-csrf': '1', 'x-client-id': CLIENT_ID },
      body: fd,
      credentials: 'same-origin',
    });
  } catch (_) {
    throw new ApiError(translateText('تعذر الاتصال بالخادم أثناء رفع الملف.'), 0, 'network');
  }
  const data = await parseBody(res);
  if (res.status === 401) {
    if (unauthorizedHandler) unauthorizedHandler();
    throw new ApiError(translateText('انتهت الجلسة. يرجى تسجيل الدخول.'), 401, 'unauthorized');
  }
  if (!res.ok) {
    throw new ApiError(translateText(data?.error?.message || fallbackMessage), res.status, data?.error?.code || 'error', data);
  }
  return data;
}

export async function uploadAttachments(entityType, entityId, files) {
  const fd = new FormData();
  fd.append('entityType', entityType);
  fd.append('entityId', String(entityId));
  for (const f of files) fd.append('files', f, f.name);
  return multipartRequest('/api/attachments', fd, 'تعذر رفع الملفات.');
}

export async function uploadLegacyImport(formData) {
  return multipartRequest('/api/legacy/import', formData, 'تعذر استيراد الملف.');
}

export async function uploadHrMaster(formData, projectNumber) {
  const query = projectNumber ? `?project=${encodeURIComponent(projectNumber)}` : '';
  return multipartRequest(`/api/hr/master/preview${query}`, formData, 'تعذر رفع ملف MASTER DATA.');
}

export async function uploadAvatar(formData) {
  return multipartRequest('/api/auth/avatar', formData, 'تعذر رفع الصورة.');
}

let lookupsCache = null;
let lookupsAt = 0;
const LOOKUPS_TTL = 30 * 1000;

export async function loadLookups(force = false) {
  if (!force && lookupsCache && Date.now() - lookupsAt < LOOKUPS_TTL) return lookupsCache;
  lookupsCache = await api.get('/api/lookups');
  lookupsAt = Date.now();
  return lookupsCache;
}

export function clearLookups() { lookupsCache = null; lookupsAt = 0; }

export function qstring(params) {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : '';
}

export function download(path) {
  const a = document.createElement('a');
  a.href = path;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
