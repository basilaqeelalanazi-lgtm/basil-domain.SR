import { getLang, L } from './i18n.js';

let cachedLang = '';
let NUM_FMT = null;
let DATE_FMT = null;
let DATETIME_FMT = null;
let WEEKDAY_FMT = null;

function syncFormatters() {
  const lang = getLang();
  if (lang === cachedLang && NUM_FMT) return;
  cachedLang = lang;
  const loc = lang === 'en' ? 'en-GB' : lang === 'ur' ? 'ur-u-nu-latn' : lang === 'hi' ? 'hi-IN-u-nu-latn' : 'ar-EG-u-nu-latn';
  NUM_FMT = new Intl.NumberFormat(loc);
  DATE_FMT = new Intl.DateTimeFormat(loc, { day: '2-digit', month: 'short', year: 'numeric' });
  DATETIME_FMT = new Intl.DateTimeFormat(loc, {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  WEEKDAY_FMT = new Intl.DateTimeFormat(loc, { weekday: 'long' });
}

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
  syncFormatters();
  return DATE_FMT.format(new Date(ms));
}

export function fmtDateTime(ms) {
  if (!ms) return '—';
  syncFormatters();
  return DATETIME_FMT.format(new Date(ms));
}

export function fmtDayKey(key) {
  if (!key) return '—';
  syncFormatters();
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(key);
  return DATE_FMT.format(new Date(y, m - 1, d));
}

export function fmtWeekday(key) {
  if (!key) return '';
  syncFormatters();
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return WEEKDAY_FMT.format(new Date(y, m - 1, d));
}

export function fmtTime(hm) {
  if (!hm) return '';
  const [h, m] = String(hm).split(':').map(Number);
  if (Number.isNaN(h)) return hm;
  const hh = h % 12 || 12;
  const mm = String(m || 0).padStart(2, '0');
  if (getLang() === 'ar') return `${hh}:${mm} ${h < 12 ? 'ص' : 'م'}`;
  return `${hh}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}

export function timeAgo(ms) {
  if (!ms) return '—';
  syncFormatters();
  const n = NUM_FMT.format.bind(NUM_FMT);
  const diff = Date.now() - ms;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return L('الآن', 'Just now', 'ابھی', 'अभी');
  if (mins < 60) return L(`قبل ${n(mins)} دقيقة`, `${n(mins)} min ago`, `${n(mins)} منٹ پہلے`, `${n(mins)} मिनट पहले`);
  const hours = Math.round(mins / 60);
  if (hours < 24) return L(`قبل ${n(hours)} ساعة`, `${n(hours)} hr ago`, `${n(hours)} گھنٹے پہلے`, `${n(hours)} घंटे पहले`);
  const days = Math.round(hours / 24);
  if (days === 1) return L('أمس', 'Yesterday', 'کل', 'कल');
  if (days < 30) return L(`قبل ${n(days)} يوم`, `${n(days)} days ago`, `${n(days)} دن پہلے`, `${n(days)} दिन पहले`);
  const months = Math.round(days / 30);
  if (months < 12) {
    return L(
      `قبل ${n(months)} شهر`,
      `${n(months)} ${months === 1 ? 'month' : 'months'} ago`,
      `${n(months)} ماہ پہلے`,
      `${n(months)} महीने पहले`
    );
  }
  return fmtDate(ms);
}

export function fmtNum(n) {
  syncFormatters();
  if (n === null || n === undefined || n === '') return '0';
  return NUM_FMT.format(Number(n));
}

export function fmtMoney(n) {
  if (n === null || n === undefined || n === '') return '—';
  syncFormatters();
  const v = NUM_FMT.format(Number(n));
  return L(`${v} ر.س`, `SAR ${v}`, `${v} ریال`, `SAR ${v}`);
}

export function fmtBytes(n) {
  if (!n && n !== 0) return '';
  syncFormatters();
  if (n < 1024) return L(`${NUM_FMT.format(n)} بايت`, `${NUM_FMT.format(n)} B`, `${NUM_FMT.format(n)} بائٹ`, `${NUM_FMT.format(n)} B`);
  if (n < 1024 * 1024) {
    return L(
      `${(n / 1024).toFixed(0)} كيلوبايت`,
      `${NUM_FMT.format(Math.round(n / 1024))} KB`,
      `${(n / 1024).toFixed(0)} کیلوبائٹ`,
      `${NUM_FMT.format(Math.round(n / 1024))} KB`
    );
  }
  return L(
    `${(n / 1024 / 1024).toFixed(1)} ميجابايت`,
    `${(n / 1024 / 1024).toFixed(1)} MB`,
    `${(n / 1024 / 1024).toFixed(1)} میگابائٹ`,
    `${(n / 1024 / 1024).toFixed(1)} MB`
  );
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return L('؟', '?', '؟', '?');
  return (parts[0][0] || '') + (parts[1]?.[0] || '');
}

export function avatarHtml(user, cls = '') {
  const c = `avatar${cls ? ' ' + cls : ''}`;
  const u = user || {};
  if (u.avatarUpdatedAt) {
    return `<div class="${c} has-img" data-no-translate><img src="/api/avatar/${encodeURIComponent(u.id)}?v=${encodeURIComponent(u.avatarUpdatedAt)}" alt=""></div>`;
  }
  return `<div class="${c}" data-no-translate>${esc(initials(u.name))}</div>`;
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
