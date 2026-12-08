'use strict';

const crypto = require('node:crypto');

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'error';
  }
}

const badRequest = (msg) => new HttpError(400, msg, 'bad_request');
const unauthorized = (msg = 'انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.') => new HttpError(401, msg, 'unauthorized');
const forbidden = (msg = 'ليست لديك صلاحية لتنفيذ هذا الإجراء.') => new HttpError(403, msg, 'forbidden');
const notFound = (msg = 'السجل غير موجود.') => new HttpError(404, msg, 'not_found');
const conflict = (msg) => new HttpError(409, msg, 'conflict');

function sendJson(res, status, data, headers) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...(headers || {}),
  });
  res.end(body);
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8', headers) {
  const buf = Buffer.from(text);
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': buf.length,
    ...(headers || {}),
  });
  res.end(buf);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try { out[key] = decodeURIComponent(val); } catch (_) { out[key] = val; }
  }
  return out;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'حجم البيانات المرسلة كبير جداً.', 'too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, 1024 * 1024);
  if (!buf.length) return {};
  try {
    const data = JSON.parse(buf.toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad');
    return data;
  } catch (_) {
    throw badRequest('صيغة البيانات المرسلة غير صحيحة.');
  }
}

/** محلّل multipart/form-data مبسّط (الحقول النصية + الملفات). */
function parseMultipart(buffer, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!m) throw badRequest('نوع ترميز النموذج غير مدعوم.');
  const boundary = Buffer.from('--' + (m[1] || m[2]).trim());
  const fields = {};
  const files = [];

  let pos = buffer.indexOf(boundary);
  if (pos === -1) throw badRequest('بيانات النموذج غير صحيحة.');
  pos += boundary.length;

  while (pos < buffer.length) {
    if (buffer[pos] === 45 && buffer[pos + 1] === 45) break; // "--" نهاية
    if (buffer[pos] === 13 && buffer[pos + 1] === 10) pos += 2;

    const headerEnd = buffer.indexOf('\r\n\r\n', pos);
    if (headerEnd === -1) break;
    const rawHeaders = buffer.slice(pos, headerEnd).toString('utf8');
    const nextBoundary = buffer.indexOf(boundary, headerEnd + 4);
    if (nextBoundary === -1) break;

    let dataEnd = nextBoundary;
    if (buffer[dataEnd - 2] === 13 && buffer[dataEnd - 1] === 10) dataEnd -= 2;

    const data = buffer.slice(headerEnd + 4, dataEnd);
    const disposition = /content-disposition:([^\r\n]+)/i.exec(rawHeaders);
    const nameMatch = disposition && /name="([^"]*)"/i.exec(disposition[1]);
    const fileMatch = disposition && /filename="([^"]*)"/i.exec(disposition[1]);
    const typeMatch = /content-type:\s*([^\r\n]+)/i.exec(rawHeaders);
    const fieldName = nameMatch ? nameMatch[1] : '';

    if (fieldName) {
      if (fileMatch) {
        if (fileMatch[1]) {
          files.push({
            field: fieldName,
            filename: fileMatch[1],
            mime: typeMatch ? typeMatch[1].trim() : 'application/octet-stream',
            data,
          });
        }
      } else {
        fields[fieldName] = data.toString('utf8');
      }
    }

    pos = nextBoundary + boundary.length;
  }

  return { fields, files };
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket.remoteAddress || '';
}

function toInt(value, fallback = 0) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function cleanStr(value, max = 5000) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u0000/g, '').trim().slice(0, max);
}

function requireStr(value, label, max = 500) {
  const v = cleanStr(value, max);
  if (!v) throw badRequest(`الحقل «${label}» مطلوب.`);
  return v;
}

function optStr(value, max = 5000) {
  const v = cleanStr(value, max);
  return v || null;
}

function oneOf(value, allowed, label, fallback) {
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback;
    throw badRequest(`قيمة «${label}» مطلوبة.`);
  }
  if (!allowed.includes(value)) throw badRequest(`قيمة «${label}» غير صحيحة.`);
  return value;
}

function isDateStr(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'));
}

/** تاريخ اليوم بتوقيت الرياض (UTC+3 بدون توقيت صيفي). */
function todayKey(offsetDays = 0) {
  return new Date(Date.now() + 3 * 3600 * 1000 + offsetDays * 86400000).toISOString().slice(0, 10);
}

function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) lines.push(row.map(csvEscape).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

function safeLike(q) {
  return '%' + String(q).replace(/[\\%_]/g, (c) => '\\' + c) + '%';
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

module.exports = {
  HttpError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  sendJson,
  sendText,
  parseCookies,
  readBody,
  readJson,
  parseMultipart,
  clientIp,
  toInt,
  clamp,
  cleanStr,
  requireStr,
  optStr,
  oneOf,
  isDateStr,
  todayKey,
  csvEscape,
  toCsv,
  safeLike,
  randomToken,
  sha256,
  sleep,
};
