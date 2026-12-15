'use strict';

const clients = new Set();
let version = 1;
const HEARTBEAT_MS = 15000;
const MAX_CLIENTS = 500;
let heartbeat = null;

function ensureHeartbeat() {
  if (heartbeat) return;
  heartbeat = setInterval(() => {
    for (const res of [...clients]) {
      try {
        if (res.writableEnded || res.destroyed) { clients.delete(res); continue; }
        res.write(': ping\n\n');
      } catch (_) { clients.delete(res); }
    }
  }, HEARTBEAT_MS);
  if (heartbeat.unref) heartbeat.unref();
}

function subscribe(req, res) {
  if (clients.size >= MAX_CLIENTS) {
    res.writeHead(503, {
      'Content-Type': 'application/json; charset=utf-8',
      'Retry-After': '10',
    });
    res.end(JSON.stringify({ error: { code: 'busy', message: 'الخادم مشغول. أعد المحاولة بعد قليل.' } }));
    return;
  }
  req.setTimeout(0);
  res.setTimeout(0);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 4000\n\n');
  res.write(`id: ${version}\ndata: ${JSON.stringify({ v: version, t: Date.now(), hello: true })}\n\n`);
  clients.add(res);
  ensureHeartbeat();

  const cleanup = () => { clients.delete(res); };
  req.on('close', cleanup);
  req.on('error', cleanup);
  res.on('error', cleanup);
}

function publish(info) {
  version += 1;
  const data = { v: version, t: Date.now(), ...info };
  const payload = `id: ${version}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of [...clients]) {
    try {
      if (res.writableEnded || res.destroyed) { clients.delete(res); continue; }
      res.write(payload);
    } catch (_) { clients.delete(res); }
  }
}

function currentVersion() { return version; }

module.exports = { subscribe, publish, version: currentVersion };
