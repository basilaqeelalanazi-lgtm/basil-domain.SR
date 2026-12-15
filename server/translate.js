'use strict';

/**
 * خدمة ترجمة مجانية (بلا مفاتيح) للعرض فقط.
 * لا تُحفظ أي ترجمة في قاعدة البيانات — مجرد ذاكرة مؤقتة داخل الخادم.
 * المزوّد الأساسي: Google Translate (gtx) — والبديل: MyMemory.
 */

const crypto = require('node:crypto');
const glossary = require('./translate-glossary');

const TARGETS = new Set(['en', 'ar', 'ur', 'hi', 'tl', 'ml', 'bn', 'ne', 'id', 'fr', 'tr', 'es', 'fa']);
const SOURCES = new Set(['auto', 'ar', 'en']);
const MAX_CHARS = 5000;
const MEMO_TTL_MS = 24 * 60 * 60 * 1000;
const MEMO_MAX = 3000;
const memo = new Map();

function memoGet(key) {
  const hit = memo.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > MEMO_TTL_MS) { memo.delete(key); return null; }
  return hit.value;
}

function memoSet(key, value) {
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(key, { value, at: Date.now() });
}

function cacheKey(text, from, to) {
  return crypto.createHash('sha256').update(`${from}|${to}|${text}`).digest('hex');
}

function splitText(text, size) {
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

async function viaGoogle(text, from, to) {
  const out = [];
  for (const chunk of splitText(text, 1500)) {
    const url = 'https://translate.googleapis.com/translate_a/single'
      + `?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encodeURIComponent(chunk)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!res.ok) throw new Error(`gtx ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data?.[0])) throw new Error('gtx shape');
    out.push(data[0].map((seg) => seg[0]).join(''));
  }
  return { text: out.join(' ').replace(/\s+/g, ' ').trim(), provider: 'google' };
}

const URDU_RE = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06AF\u06A9\u06BA\u06BE\u06C1\u06CC\u06D2]/;
const LATIN_RE = /[A-Za-z]/;

function autoSource(text) {
  if (URDU_RE.test(text)) return 'ur';
  if (LATIN_RE.test(text)) return 'en';
  return 'ar';
}

async function viaMyMemory(text, from, to) {
  const out = [];
  for (const chunk of splitText(text, 200)) {
    const src = from === 'auto' ? autoSource(chunk) : from;
    const url = 'https://api.mymemory.translated.net/get'
      + `?q=${encodeURIComponent(chunk)}&langpair=${src}|${to}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!res.ok) throw new Error(`mymemory ${res.status}`);
    const data = await res.json();
    const translated = data?.responseData?.translatedText;
    if (!translated) throw new Error('mymemory empty');
    out.push(translated);
  }
  return { text: out.join(' ').replace(/\s+/g, ' ').trim(), provider: 'mymemory' };
}

async function fetchTranslation(text, from, to) {
  const errors = [];
  for (const provider of [viaGoogle, viaMyMemory]) {
    try {
      return await provider(text, from, to);
    } catch (err) {
      errors.push(err.message);
    }
  }
  throw new Error(`تعذر الوصول إلى خدمة الترجمة (${errors.join(' / ')}).`);
}

async function translate(text, { from = 'auto', to = 'en' } = {}) {
  let source = String(text == null ? '' : text).trim();
  if (!source) return { text: '', provider: 'none', cached: false };
  if (source.length > MAX_CHARS) source = source.slice(0, MAX_CHARS);
  if (!SOURCES.has(from)) from = 'auto';
  if (!TARGETS.has(to)) to = 'en';

  if (to === 'en') {
    const fixed = glossary.lookup(source);
    if (fixed) return { text: fixed, provider: 'glossary', cached: false };
  }

  const key = cacheKey(source, from, to);
  const memoHit = memoGet(key);
  if (memoHit) return { text: memoHit.text, provider: memoHit.provider, cached: true };

  const result = await fetchTranslation(source, from, to);
  if (to === 'en') result.text = glossary.postprocess(result.text);
  memoSet(key, result);
  return { text: result.text, provider: result.provider, cached: false };
}

async function translateMany(texts, opts = {}) {
  const out = new Array(texts.length);
  let idx = 0;
  async function worker() {
    while (idx < texts.length) {
      const i = idx++;
      try {
        const r = await translate(texts[i], opts);
        out[i] = r.text;
      } catch (_) {
        out[i] = texts[i];
      }
    }
  }
  const n = Math.min(4, texts.length);
  await Promise.all(Array.from({ length: n }, () => worker()));
  return out;
}

module.exports = { translate, translateMany, TARGETS, SOURCES };
