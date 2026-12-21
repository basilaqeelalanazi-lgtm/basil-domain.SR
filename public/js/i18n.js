import { DICT, PATTERNS, canonicalDepartment, canonicalDepartmentList, departmentLabel, buildDepartmentOptions } from './i18n-dict.js';
import { DICT_UR } from './i18n-ur.js';
import { SERVER_EN, SERVER_UR, SERVER_HI } from './i18n-server.js';
import { DICT_HI } from './i18n-hi.js';

const LANG_KEY = 'sraco-lang';
export const LANGS = ['ar', 'en', 'ur', 'hi'];
const AR_RE = /[\u0600-\u06FF]/;
// Arabic-only letters (Urdu uses ک ی ہ ے etc. instead) — used to spot untranslated Arabic inside Urdu output
const AR_ONLY_RE = /[\u0629\u0643\u0647\u0649\u064A]/;
// Urdu-specific letters — text containing them is already Urdu and must not be re-translated
const URD_RE = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06AF\u06A9\u06BA\u06BE\u06C1\u06CC\u06D2\u06D3]/;
const LATIN_RE = /[A-Za-z]/;
const SKIP = 'script,style,textarea,code,pre,kbd,[data-no-translate]';
const ATTRS = ['placeholder', 'title', 'aria-label'];
const EN_ALL = { ...SERVER_EN, ...DICT };
const UR_ALL = { ...SERVER_UR, ...DICT_UR };
const HI_ALL = { ...SERVER_HI, ...DICT_HI };
const DICTS = { en: EN_ALL, ur: UR_ALL, hi: HI_ALL };

export function getLang() {
  const l = document.documentElement.lang;
  return l === 'en' ? 'en' : l === 'ur' ? 'ur' : l === 'hi' ? 'hi' : 'ar';
}

export function isEn() {
  return getLang() === 'en';
}

export function isUr() {
  return getLang() === 'ur';
}

export function isHi() {
  return getLang() === 'hi';
}

export { canonicalDepartment, canonicalDepartmentList, buildDepartmentOptions };

/** Department label for the current UI language — plain Arabic name in Arabic mode. */
export function deptLabel(raw) {
  return departmentLabel(raw, getLang());
}

export function setLang(lang) {
  const next = LANGS.includes(lang) ? lang : 'ar';
  try { localStorage.setItem(LANG_KEY, next); } catch (_) { /* ignore */ }
  location.reload();
}

export function L(ar, en, ur, hi) {
  const l = getLang();
  return l === 'en' ? en : l === 'ur' ? ur : l === 'hi' ? (hi != null ? hi : ar) : ar;
}

export function dataText(ar, en) {
  return getLang() === 'en' ? (en || ar || '') : (ar || '');
}

function norm(s) {
  return String(s).replace(/\s+/g, ' ').trim();
}

function applyPatterns(core, lang) {
  for (const p of PATTERNS) {
    const tr = p[lang];
    if (!tr) continue;
    if (typeof tr === 'function') {
      if (p.test && p.test(core)) { const v = tr(core); if (v) return v; }
    } else if (p.re.test(core)) {
      return core.replace(p.re, tr);
    }
  }
  return null;
}

export function translateTo(text, lang) {
  if (lang === 'ar' || !text || !AR_RE.test(text)) return text;
  const lead = /^\s*/.exec(text)[0];
  const trail = /\s*$/.exec(text)[0];
  const core = norm(text);
  if (!core) return text;
  let out = (DICTS[lang] && DICTS[lang][core]) || (lang === 'ur' ? EN_ALL[core] : null);
  if (!out) out = applyPatterns(core, lang);
  if (!out && lang === 'ur') out = applyPatterns(core, 'en');
  if (!out) return text;
  return lead + out + trail;
}

export function translateText(text) {
  return translateTo(text, getLang());
}

export function t(text) {
  return translateText(text);
}

/* ---------------- Automatic fallback translation (any text, any language) ---------------- */

const AUTO_KEY = 'sraco-auto-tr';
let autoCache = null;
let saveTimer = null;

function autoMap() {
  if (autoCache) return autoCache;
  try { autoCache = JSON.parse(localStorage.getItem(AUTO_KEY) || '{}') || {}; } catch (_) { autoCache = {}; }
  return autoCache;
}

function autoKey(lang, core) {
  return `${lang}|${core}`;
}

function persistAuto() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const map = autoMap();
      const keys = Object.keys(map);
      if (keys.length > 4000) for (const k of keys.slice(0, keys.length - 4000)) delete map[k];
      localStorage.setItem(AUTO_KEY, JSON.stringify(map));
    } catch (_) { /* ignore */ }
  }, 600);
}

function autoEligible(raw, lang) {
  if (AR_RE.test(raw)) {
    if (!/[\u0621-\u064A\u066E-\u06D3]/.test(raw)) return false; // punctuation/digits only
    if (lang === 'en') return true; // Arabic or Urdu → English
    if (lang === 'ar') return URD_RE.test(raw); // Urdu → Arabic (Arabic text stays as typed)
    if (lang === 'ur') return !URD_RE.test(raw); // Arabic → Urdu (Urdu text stays as typed)
    if (lang === 'hi') return true; // Arabic → Hindi
    return false;
  }
  if (lang === 'en') return false; // Latin text is already English
  if (!LATIN_RE.test(raw)) return false;
  const trimmed = raw.trim();
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  if (words === 1 && /^[\w.@/-]+$/.test(trimmed) && !trimmed.includes(' ')) {
    // single tokens (usernames, codes, WO numbers) are not prose
    return trimmed.length >= 20;
  }
  return (words >= 2 && trimmed.length >= 8) || trimmed.length >= 20;
}

const autoPending = new Map();
let autoTimer = null;
let autoInflight = false;

function queueAuto(node, lang, core, lead, trail) {
  const key = autoKey(lang, core);
  let entry = autoPending.get(key);
  if (!entry) { entry = { lang, core, items: [] }; autoPending.set(key, entry); }
  if (!entry.items.some((it) => it.node === node)) entry.items.push({ node, lead, trail });
  if (!autoTimer) autoTimer = setTimeout(flushAuto, 80);
}

function applyAuto(it, core, translated) {
  const node = it.node;
  if (!node.isConnected) return;
  if (norm(node.nodeValue) !== core) return;
  node.nodeValue = it.lead + translated + it.trail;
}

function commitAuto(lang, entries, list) {
  const map = autoMap();
  entries.forEach((e, i) => {
    const tr = typeof list[i] === 'string' ? list[i].trim() : '';
    if (tr && tr !== e.core) {
      map[autoKey(lang, e.core)] = tr;
      for (const it of e.items) applyAuto(it, e.core, tr);
    } else {
      delete map[autoKey(lang, e.core)];
    }
  });
  persistAuto();
}

function splitDirect(text, size) {
  const parts = [];
  let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf(' ', size);
    if (cut < size * 0.5) cut = size;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

async function directG5(text, lang) {
  const url = 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex'
    + `&sl=auto&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('g5 ' + res.status);
  const data = await res.json();
  const first = Array.isArray(data) ? data[0] : null;
  if (typeof first === 'string') return first;
  if (Array.isArray(first) && typeof first[0] === 'string') return first[0];
  if (Array.isArray(first)) {
    return first.map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('');
  }
  throw new Error('g5 shape');
}

async function directGtx(text, lang) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx'
    + `&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('gtx ' + res.status);
  const data = await res.json();
  if (!Array.isArray(data?.[0])) throw new Error('gtx shape');
  return data[0].map((seg) => seg[0]).join('');
}

async function translateDirect(text, lang) {
  const out = [];
  for (const chunk of splitDirect(text, 1200)) {
    let piece = null;
    for (const fn of [directG5, directGtx]) {
      try {
        const r = String((await fn(chunk, lang)) || '').trim();
        if (r) { piece = r; break; }
      } catch (_) { /* try next provider */ }
    }
    if (piece == null) return null;
    out.push(piece);
  }
  return out.join(' ');
}

async function translateDirectBatch(entries, lang) {
  const results = new Array(entries.length).fill(null);
  let idx = 0;
  async function worker() {
    while (idx < entries.length) {
      const i = idx++;
      results[i] = await translateDirect(entries[i].core, lang);
    }
  }
  const n = Math.min(4, entries.length);
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}

async function serverTranslate(texts, lang) {
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-csrf': '1' },
      credentials: 'same-origin',
      body: JSON.stringify({ texts, to: lang }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data?.translations) ? data.translations : null;
  } catch (_) {
    return null;
  }
}

async function flushAuto() {
  autoTimer = null;
  if (autoInflight || !autoPending.size) return;
  const batch = Array.from(autoPending.values()).slice(0, 40);
  for (const e of batch) autoPending.delete(autoKey(e.lang, e.core));

  const groups = new Map();
  for (const e of batch) {
    if (!groups.has(e.lang)) groups.set(e.lang, []);
    groups.get(e.lang).push(e);
  }

  autoInflight = true;
  const tasks = [];
  for (const [lang, entries] of groups) {
    tasks.push((async () => {
      const direct = await translateDirectBatch(entries, lang);
      const missing = [];
      direct.forEach((tr, i) => {
        if (tr && tr !== entries[i].core) commitAuto(lang, [entries[i]], [tr]);
        else missing.push(entries[i]);
      });
      if (!missing.length) return;
      const list = await serverTranslate(missing.map((e) => e.core), lang);
      if (list) commitAuto(lang, missing, list);
    })());
  }
  Promise.allSettled(tasks).then(() => {
    autoInflight = false;
    if (autoPending.size && !autoTimer) autoTimer = setTimeout(flushAuto, 60);
  });
}

/* ---------------- DOM walking ---------------- */

function translateAttrValue(v, lang) {
  if (lang === 'ar') return v;
  const core = norm(v);
  const out = (DICTS[lang] && DICTS[lang][core]) || (lang === 'ur' ? EN_ALL[core] : null) || applyPatterns(core, lang) || (lang === 'ur' ? applyPatterns(core, 'en') : null);
  return out || v;
}

function translateElementAttrs(el, lang) {
  if (lang === 'ar') return;
  for (const attr of ATTRS) {
    const v = el.getAttribute(attr);
    if (!v || !AR_RE.test(v)) continue;
    const out = translateAttrValue(v, lang);
    if (out !== v) el.setAttribute(attr, out);
  }
}

function processTextNode(node, lang) {
  if (!node || !node.isConnected) return;
  const p = node.parentElement;
  if (!p || p.closest(SKIP)) return;
  const raw = node.nodeValue;
  if (!raw || !autoEligible(raw, lang)) return;
  if (lang === 'ur' && URD_RE.test(raw)) return;
  const lead = /^\s*/.exec(raw)[0];
  const trail = /\s*$/.exec(raw)[0];
  const core = norm(raw);
  if (!core) return;

  if (lang !== 'ar') {
    const out = translateTo(raw, lang);
    if (out !== raw) {
      node.nodeValue = out;
      if (lang === 'ur' ? !AR_ONLY_RE.test(out) : !AR_RE.test(out)) return;
      // residual Arabic left in a translated string (e.g., a person's name) — hand it to auto translation
      const olead = /^\s*/.exec(out)[0];
      const otrail = /\s*$/.exec(out)[0];
      const ocore = norm(out);
      if (!ocore) return;
      const okey = autoKey(lang, ocore);
      const omap = autoMap();
      if (omap[okey]) {
        node.nodeValue = olead + omap[okey] + otrail;
      } else {
        queueAuto(node, lang, ocore, olead, otrail);
      }
      return;
    }
  }

  const key = autoKey(lang, core);
  const map = autoMap();
  const hit = map[key];
  if (hit) {
    node.nodeValue = lead + hit + trail;
    return;
  }
  queueAuto(node, lang, core, lead, trail);
}

function translateTree(root) {
  if (!root) return;
  const lang = getLang();
  if (lang === 'ar' && root.nodeType === Node.ELEMENT_NODE && root.matches?.(SKIP)) return;
  if (root.nodeType === Node.TEXT_NODE) { processTextNode(root, lang); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE && root.matches?.(SKIP)) return;

  const acceptTest = (v) => {
    if (!v) return false;
    return autoEligible(v, lang);
  };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!acceptTest(node.nodeValue)) return NodeFilter.FILTER_REJECT;
      const p = node.parentElement;
      if (!p || p.closest(SKIP)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) processTextNode(n, lang);

  if (lang !== 'ar') {
    const els = [root, ...(root.querySelectorAll?.('[placeholder],[title],[aria-label]') || [])];
    for (const el of els) if (el.nodeType === Node.ELEMENT_NODE) translateElementAttrs(el, lang);
  }
}

let observer = null;
let queued = new Set();
let scheduled = false;

function flush() {
  scheduled = false;
  const batch = queued;
  queued = new Set();
  for (const node of batch) {
    if (node.isConnected) translateTree(node);
  }
}

export function translateDom(root = document.body) {
  translateTree(root);
}

function observe() {
  if (observer) return;
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') {
        for (const n of r.addedNodes) if (n.nodeType === Node.ELEMENT_NODE || n.nodeType === Node.TEXT_NODE) queued.add(n);
      }
    }
    if (queued.size && !scheduled) {
      scheduled = true;
      queueMicrotask(flush);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

export function initI18n() {
  const lang = getLang();
  document.documentElement.lang = lang;
  document.documentElement.dir = (lang === 'en' || lang === 'hi') ? 'ltr' : 'rtl';
  document.title = translateText(document.title);
  translateDom(document.documentElement);
  observe();

  for (const btn of document.querySelectorAll('[data-lang-set]')) {
    const active = btn.dataset.langSet === lang;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.addEventListener('click', () => {
      if (btn.dataset.langSet !== getLang()) setLang(btn.dataset.langSet);
    });
  }
  for (const btn of document.querySelectorAll('[data-lang-toggle]')) {
    btn.addEventListener('click', () => setLang(isEn() ? 'ar' : 'en'));
  }
}
