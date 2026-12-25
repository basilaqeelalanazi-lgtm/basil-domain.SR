'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const config = require('./config');
const { db, init } = require('../db');
const { seed } = require('../db/seed');
const util = require('./util');
const auth = require('./auth');
const perms = require('./permissions');
const { cache, invalidateData } = require('./cache');
const live = require('./live');

const routes = [];

function addRoute(method, pathPattern, opts, handler) {
  const segments = pathPattern.split('/').filter(Boolean);
  routes.push({ method, segments, opts: opts || {}, handler });
}

function matchRoute(method, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  for (const r of routes) {
    if (r.method !== method) continue;
    if (r.segments.length !== parts.length && !r.opts.wildcard) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < r.segments.length; i++) {
      const seg = r.segments[i];
      if (seg.startsWith(':')) {
        if (parts[i] === undefined) { ok = false; break; }
        params[seg.slice(1)] = decodeURIComponent(parts[i]);
      } else if (seg !== parts[i]) { ok = false; break; }
    }
    if (ok) return { route: r, params };
  }
  return null;
}

// تسجيل واجهات API
for (const mod of [
  './api/auth', './api/lookups', './api/sites', './api/dashboard', './api/workorders',
  './api/visits', './api/contractors', './api/contracts', './api/attachments',
  './api/users', './api/activity', './api/reports', './api/legacy', './api/drive', './api/translate',
  './api/events', './api/warehouse', './api/tts',
]) {
  require(mod)(addRoute);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const gzipCache = new Map();

function securityHeaders(extra) {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob: data:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "font-src 'self'",
      "connect-src 'self' https://clients5.google.com https://translate.googleapis.com",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
    ].join('; '),
    ...(extra || {}),
  };
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(config.PUBLIC_DIR, path.normalize(rel).replace(/^([/\\])+/, ''));

  if (!filePath.startsWith(config.PUBLIC_DIR)) {
    util.sendJson(res, 403, { error: { code: 'forbidden', message: 'ممنوع' } });
    return;
  }

  let target = filePath;
  let stat = null;
  try {
    stat = fs.statSync(target);
    if (!stat.isFile()) throw new Error('not file');
  } catch (_) {
    // SPA fallback
    target = path.join(config.PUBLIC_DIR, 'index.html');
    try { stat = fs.statSync(target); } catch (e) {
      util.sendJson(res, 404, { error: { code: 'not_found', message: 'الصفحة غير موجودة' } });
      return;
    }
  }

  const ext = path.extname(target).toLowerCase();
  const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, securityHeaders({ ETag: etag }));
    res.end();
    return;
  }

  let body = fs.readFileSync(target);
  const type = MIME[ext] || 'application/octet-stream';
  const headers = securityHeaders({
    'Content-Type': type,
    ETag: etag,
    'Cache-Control': ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=3600',
  });

  const gzipable = ['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt'].includes(ext);
  const acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (gzipable && acceptsGzip && body.length > 1024) {
    const cacheKey = `${target}:${etag}`;
    let gz = gzipCache.get(cacheKey);
    if (!gz) {
      gz = zlib.gzipSync(body);
      if (gzipCache.size > 120) gzipCache.clear();
      gzipCache.set(cacheKey, gz);
    }
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    body = gz;
  }

  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

function makeCtx(req, res, url, params, route) {
  const ctx = {
    req,
    res,
    url,
    params,
    method: req.method,
    query: Object.fromEntries(url.searchParams.entries()),
    user: null,
    ip: util.clientIp(req),
    json: () => util.readJson(req),
    multipart: async () => {
      const buf = await util.readBody(req, config.MAX_UPLOAD);
      return util.parseMultipart(buf, req.headers['content-type'] || '');
    },
  };
  return ctx;
}

async function handleApi(req, res, url) {
  const found = matchRoute(req.method, url.pathname);
  if (!found) {
    util.sendJson(res, 404, { error: { code: 'not_found', message: 'المسار غير موجود' } });
    return;
  }

  const { route, params } = found;

  // حماية CSRF: أي عملية تغيير يجب أن تحمل رأساً مخصصاً + Origin متوافق
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
    const csrf = req.headers['x-csrf'] || req.headers['x-requested-with'];
    if (csrf !== '1' && csrf !== 'fetch' && csrf !== 'XMLHttpRequest') {
      util.sendJson(res, 403, { error: { code: 'csrf', message: 'طلب غير موثوق.' } });
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        const o = new URL(origin);
        const host = req.headers.host || '';
        if (o.host !== host) {
          util.sendJson(res, 403, { error: { code: 'origin', message: 'أصل الطلب غير مسموح.' } });
          return;
        }
      } catch (_) {
        util.sendJson(res, 403, { error: { code: 'origin', message: 'أصل الطلب غير مسموح.' } });
        return;
      }
    }
  }

  const ctx = makeCtx(req, res, url, params, route);
  const cookies = util.parseCookies(req.headers.cookie);
  const token = cookies[config.SESSION_COOKIE];
  ctx.token = token;
  if (token) ctx.user = await auth.getSession(token);

  if (!route.opts.public && !ctx.user) {
    util.sendJson(res, 401, { error: { code: 'unauthorized', message: 'انتهت الجلسة. يرجى تسجيل الدخول.' } });
    return;
  }

  if (route.opts.action && !perms.can(ctx.user, route.opts.action)) {
    util.sendJson(res, 403, { error: { code: 'forbidden', message: 'ليست لديك صلاحية لتنفيذ هذا الإجراء.' } });
    return;
  }

  // تقييد الوصول حسب الدور والأقسام المسموحة (فني = أوامر العمل فقط، موظف = أقسام مختارة).
  if (!route.opts.public && ctx.user && !perms.canAccess(ctx.user, req.method, url.pathname)) {
    util.sendJson(res, 403, { error: { code: 'forbidden', message: 'ليس لديك صلاحية الوصول لهذا القسم.' } });
    return;
  }

  try {
    const result = await route.handler(ctx);
    if (!route.opts.stream) {
      if (!res.writableEnded && !res.headersSent) {
        if (result === undefined) util.sendJson(res, 204, {});
        else util.sendJson(res, 200, result);
      }
      const p = url.pathname;
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)
        && res.statusCode >= 200 && res.statusCode < 400
        && (!p.startsWith('/api/auth') || p === '/api/auth/avatar')
        && !p.startsWith('/api/translate') && !p.startsWith('/api/events') && !p.startsWith('/api/tts')) {
        invalidateData();
        const rawCid = req.headers['x-client-id'];
        const cid = typeof rawCid === 'string' ? rawCid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || null : null;
        const eventPayload = {
          path: p,
          method: req.method,
          by: ctx.user ? ctx.user.username : null,
          cid,
        };
        if (req.method === 'POST' && p === '/api/work-orders' && result && result.order) {
          const o = result.order;
          eventPayload.newOrder = {
            id: o.id,
            woNumber: o.wo_number,
            siteId: o.site_id,
            siteName: o.site_name,
            department: o.department,
            departmentEn: o.department_en,
            location: o.location,
            locationEn: o.location_en,
            office: o.office,
            officeEn: o.office_en,
            description: o.description,
            descriptionEn: o.description_en,
            priority: o.priority,
          };
        }
        live.publish(eventPayload);
      }
    }
  } catch (err) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (err instanceof util.HttpError) {
      util.sendJson(res, err.status, { error: { code: err.code, message: err.message } });
    } else if (err && (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || err.code === '23505')) {
      util.sendJson(res, 409, { error: { code: 'conflict', message: 'هذه القيمة مسجلة مسبقاً.' } });
    } else if (err && err.code === 'drive_not_configured') {
      util.sendJson(res, 400, { error: { code: 'drive_not_configured', message: err.message } });
    } else {
      console.error('[api]', req.method, url.pathname, err);
      util.sendJson(res, 500, { error: { code: 'server_error', message: 'حدث خطأ غير متوقع.' } });
    }
  }
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  res.on('finish', () => {
    if (config.IS_TEST) return;
    const ms = Date.now() - started;
    if (url.pathname.startsWith('/api') || ms > 300) {
      console.log(`${req.method} ${url.pathname} → ${res.statusCode} (${ms}ms)`);
    }
  });

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url.pathname);
    } else {
      util.sendJson(res, 405, { error: { code: 'method_not_allowed', message: 'الطريقة غير مدعومة' } });
    }
  } catch (err) {
    if (!res.writableEnded && !res.headersSent) {
      console.error('[http]', err);
      util.sendJson(res, 500, { error: { code: 'server_error', message: 'حدث خطأ غير متوقع.' } });
    } else {
      res.destroy();
    }
  }
});

async function start(port = config.PORT, host = config.HOST) {
  await init();
  await seed();
  fs.mkdirSync(config.UPLOADS_DIR, { recursive: true });
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const addr = server.address();
      console.log(`[server] SRACO running at http://${host}:${addr.port}`);
      resolve(server);
    });
  });
}

if (require.main === module) {
  start();
}

module.exports = { start, server };
