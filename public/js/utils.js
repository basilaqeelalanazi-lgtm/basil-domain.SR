const AR_DIGITS = new Intl.NumberFormat('ar-EG-u-nu-latn');
const DATE_FMT = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: '2-digit', month: 'short', year: 'numeric' });
const DATETIME_FMT = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const WEEKDAY_FMT = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long' });

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export function icon(name, cls = '') {
  return `<svg class="icon${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

export function fmtDate(ms) {
  if (!ms) return '—';
  return DATE_FMT.format(new Date(ms));
}

export function fmtDateTime(ms) {
  if (!ms) return '—';
  return DATETIME_FMT.format(new Date(ms));
}

export function fmtDayKey(key) {
  if (!key) return '—';
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(key);
  return DATE_FMT.format(new Date(y, m - 1, d));
}

export function fmtWeekday(key) {
  if (!key) return '';
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return WEEKDAY_FMT.format(new Date(y, m - 1, d));
}

export function fmtTime(hm) {
  if (!hm) return '';
  const [h, m] = String(hm).split(':').map(Number);
  if (Number.isNaN(h)) return hm;
  const suffix = h < 12 ? 'ص' : 'م';
  const hh = h % 12 || 12;
  return `${hh}:${String(m || 0).padStart(2, '0')} ${suffix}`;
}

export function timeAgo(ms) {
  if (!ms) return '—';
  const diff = Date.now() - ms;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'الآن';
  if (mins < 60) return `قبل ${AR_DIGITS.format(mins)} دقيقة`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `قبل ${AR_DIGITS.format(hours)} ساعة`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'أمس';
  if (days < 30) return `قبل ${AR_DIGITS.format(days)} يوم`;
  const months = Math.round(days / 30);
  if (months < 12) return `قبل ${AR_DIGITS.format(months)} شهر`;
  return fmtDate(ms);
}

export function fmtNum(n) {
  if (n === null || n === undefined || n === '') return '0';
  return AR_DIGITS.format(Number(n));
}

export function fmtMoney(n) {
  if (n === null || n === undefined || n === '') return '—';
  return `${AR_DIGITS.format(Number(n))} ر.س`;
}

export function fmtBytes(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} بايت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} كيلوبايت`;
  return `${(n / 1024 / 1024).toFixed(1)} ميجابايت`;
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '؟';
  return (parts[0][0] || '') + (parts[1]?.[0] || '');
}

export function todayKey() {
  return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

export function addDaysKey(key, days) {
  const [y, m, d] = String(key).split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + days * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

export function debounce(fn, wait = 350) {
  let t = null;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function qs(sel, root = document) {
  return root.querySelector(sel);
}

export function qsa(sel, root = document) {
  return Array.from(root.querySelectorAll(sel));
}

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function formData(form) {
  const out = {};
  for (const [k, v] of new FormData(form).entries()) out[k] = v;
  return out;
}

export function emptyToNull(v) {
  return v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim();
}
