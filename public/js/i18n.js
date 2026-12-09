import { DICT, PATTERNS } from './i18n-dict.js';

const LANG_KEY = 'sraco-lang';
const AR_RE = /[\u0600-\u06FF]/;
const SKIP = 'script,style,textarea,code,pre,kbd,[data-no-translate]';
const ATTRS = ['placeholder', 'title', 'aria-label'];

export function getLang() {
  return document.documentElement.lang === 'en' ? 'en' : 'ar';
}

export function isEn() {
  return getLang() === 'en';
}

export function setLang(lang) {
  try { localStorage.setItem(LANG_KEY, lang === 'en' ? 'en' : 'ar'); } catch (_) { /* ignore */ }
  location.reload();
}

function norm(s) {
  return String(s).replace(/\s+/g, ' ').trim();
}

export function translateText(text) {
  if (!isEn() || !text || !AR_RE.test(text)) return text;
  const lead = /^\s*/.exec(text)[0];
  const trail = /\s*$/.exec(text)[0];
  const core = norm(text);
  let out = DICT[core];
  if (!out) out = applyPatterns(core);
  if (!out) return text;
  return lead + out + trail;
}

export function t(text) {
  return translateText(text);
}

function applyPatterns(core) {
  for (const p of PATTERNS) {
    if (p.test) {
      if (p.test(core)) { const v = p.en(core); if (v) return v; }
    } else if (p.re.test(core)) {
      return core.replace(p.re, p.en);
    }
  }
  return null;
}

function translateAttrValue(v) {
  const core = norm(v);
  const out = DICT[core] || applyPatterns(core);
  return out || v;
}

function translateElementAttrs(el) {
  for (const attr of ATTRS) {
    const v = el.getAttribute(attr);
    if (!v || !AR_RE.test(v)) continue;
    const en = translateAttrValue(v);
    if (en !== v) el.setAttribute(attr, en);
  }
}

function translateTree(root) {
  if (!isEn() || !root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    const p = root.parentElement;
    if (!p || p.closest(SKIP)) return;
    const en = translateText(root.nodeValue);
    if (en !== root.nodeValue) root.nodeValue = en;
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE && (root.matches?.(SKIP))) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !AR_RE.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
      const p = node.parentElement;
      if (!p || p.closest(SKIP)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const en = translateText(n.nodeValue);
    if (en !== n.nodeValue) n.nodeValue = en;
  }

  const els = [root, ...root.querySelectorAll?.('[placeholder],[title],[aria-label]') || []];
  for (const el of els) if (el.nodeType === Node.ELEMENT_NODE) translateElementAttrs(el);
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
  if (observer || !isEn()) return;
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
  document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  document.title = translateText(document.title);
  translateDom(document.documentElement);
  observe();

  for (const btn of document.querySelectorAll('[data-lang-toggle]')) {
    btn.addEventListener('click', () => setLang(isEn() ? 'ar' : 'en'));
  }
}
