export function startLive(onEvent) {
  cleanup();
  stop = false;
  handler = onEvent || null;
  lastV = null;
  pollTimer = null;
  reconnectTimer = null;
  es = null;
  ac = new AbortController();

  const apply = (data) => {
    if (!data || typeof data.v !== 'number') return;
    if (lastV === null) { lastV = data.v; return; }
    if (data.v === lastV) return;
    lastV = data.v;
    if (handler) {
      try { handler(data); } catch (err) { console.error('[live]', err); }
    }
  };

  const connect = () => {
    if (stop) return;
    if (typeof EventSource === 'undefined') return;
    try {
      es = new EventSource('/api/events', { withCredentials: true });
    } catch (_) {
      es = null;
      return;
    }
    es.onmessage = (ev) => {
      try { apply(JSON.parse(ev.data)); } catch (_) { /* ignore */ }
    };
    es.onerror = () => {
      if (stop || !es) return;
      if (es.readyState === 2) {
        try { es.close(); } catch (_) { /* ignore */ }
        es = null;
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 4000);
        }
      }
    };
  };

  const poll = async () => {
    if (stop) return;
    try {
      const res = await fetch('/api/events/version', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const data = await res.json();
      apply(data);
    } catch (_) { /* offline: retry on next tick */ }
  };

  connect();
  poll();
  pollTimer = setInterval(poll, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); }, { signal: ac.signal });
  window.addEventListener('online', poll, { signal: ac.signal });
  window.addEventListener('focus', poll, { signal: ac.signal });
}

export function stopLive() {
  cleanup();
  handler = null;
}

let es = null;
let stop = true;
let lastV = null;
let handler = null;
let pollTimer = null;
let reconnectTimer = null;
let ac = null;

function cleanup() {
  stop = true;
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (ac) { try { ac.abort(); } catch (_) { /* ignore */ } ac = null; }
  if (es) { try { es.close(); } catch (_) { /* ignore */ } es = null; }
}
