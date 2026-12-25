import { getLang, deptLabel, translateTo, L } from './i18n.js';

const STORAGE_KEY = 'sraco-voice-alerts';
const LANG_LOCALE = {
  ar: 'ar-SA',
  en: 'en-US',
  ur: 'ur-PK',
  hi: 'hi-IN',
};

const AR_DIGITS = ['صفر', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];

const queue = [];
const activeHighlightIds = new Set();
const clientAudioCache = new Map();
const MAX_CLIENT_CACHE = 50;
let speaking = false;
let currentAudio = null;
let currentAbort = null;
let currentHighlightId = null;
let playbackToken = 0;
let nextTimer = null;
let voicesCache = [];

function clientCacheGet(key) {
  if (!clientAudioCache.has(key)) return null;
  const val = clientAudioCache.get(key);
  clientAudioCache.delete(key);
  clientAudioCache.set(key, val);
  return val;
}

function clientCacheSet(key, buf) {
  if (clientAudioCache.has(key)) clientAudioCache.delete(key);
  clientAudioCache.set(key, buf);
  if (clientAudioCache.size > MAX_CLIENT_CACHE) {
    const oldest = clientAudioCache.keys().next().value;
    clientAudioCache.delete(oldest);
  }
}

function loadVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  voicesCache = window.speechSynthesis.getVoices() || [];
  return voicesCache;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  loadVoices();
  if (typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }
}

export function isVoiceSupported() {
  return typeof window !== 'undefined' && (typeof Audio !== 'undefined' || 'speechSynthesis' in window);
}

export function isVoiceEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

export function isOrderSpeaking(id) {
  return activeHighlightIds.has(Number(id));
}

function syncRowHighlight(id, on) {
  const numId = Number(id);
  if (!numId || typeof document === 'undefined') return;
  document.querySelectorAll(`tr[data-id="${numId}"]`).forEach((tr) => {
    tr.classList.toggle('wo-speaking', !!on);
  });
  try {
    window.dispatchEvent(new CustomEvent('sraco:wo-speaking', { detail: { id: numId, speaking: !!on } }));
  } catch (_) { /* ignore */ }
}

function clearHighlight(id) {
  if (!id) return;
  const numId = Number(id);
  activeHighlightIds.delete(numId);
  syncRowHighlight(numId, false);
}

function clearAllHighlights() {
  for (const id of [...activeHighlightIds]) {
    clearHighlight(id);
  }
  currentHighlightId = null;
}

function stopCurrent() {
  playbackToken += 1;
  if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
  if (currentAbort) {
    try { currentAbort.abort(); } catch (_) { /* ignore */ }
    currentAbort = null;
  }
  if (currentAudio) {
    const prev = currentAudio;
    currentAudio = null;
    prev.onended = null;
    prev.onerror = null;
    try { prev.pause(); prev.currentTime = 0; } catch (_) { /* ignore */ }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch (_) { /* ignore */ }
  }
  if (currentHighlightId) {
    clearHighlight(currentHighlightId);
    currentHighlightId = null;
  }
}

export function setVoiceEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch (_) { /* ignore */ }
  if (!enabled) {
    queue.length = 0;
    speaking = false;
    stopCurrent();
    clearAllHighlights();
  }
}

export function toggleVoice() {
  const next = !isVoiceEnabled();
  setVoiceEnabled(next);
  if (next) {
    speakText(
      L(
        'تم تفعيل التنبيهات الصوتية لأوامر العمل.',
        'Voice alerts for new work orders are enabled.',
        'نئے ورک آرڈرز کے لیے صوتی اطلاعات فعال ہو گئی ہیں۔',
        'नए कार्य आदेशों के लिए वॉइस अलर्ट चालू कर दिए गए हैं।'
      ),
      { interrupt: true }
    );
  }
  return next;
}

function spellDigits(value, sep, lang = 'ar') {
  const s = String(value ?? '').trim();
  if (!s) return '';
  if (/^\d+$/.test(s)) {
    if (lang === 'ar') return s.split('').map((d) => AR_DIGITS[Number(d)] ?? d).join('، ');
    return s.split('').join(sep);
  }
  return s;
}

function pickFallbackVoice(lang) {
  const voices = voicesCache.length ? voicesCache : loadVoices();
  if (!voices.length) return null;
  const target = (LANG_LOCALE[lang] || 'ar-SA').toLowerCase();
  const short = target.slice(0, 2);
  const matching = voices.filter((v) => String(v.lang).toLowerCase().startsWith(short));
  if (!matching.length) return null;
  const maleRe = /\b(david|mark|guy|brian|andrew|christopher|george|daniel|james|alex|ryan|male|hamdan|hamed|asad|madhur)\b/i;
  const exact = matching.filter((v) => String(v.lang).toLowerCase() === target);
  return (
    exact.find((v) => maleRe.test(v.name)) ||
    matching.find((v) => maleRe.test(v.name)) ||
    exact[0] ||
    matching[0] ||
    null
  );
}

function normalizeOrder(order) {
  if (!order) return null;
  return {
    id: order.id != null ? Number(order.id) : null,
    woNumber: order.woNumber ?? order.wo_number ?? '',
    siteId: order.siteId ?? order.site_id ?? '',
    siteName: order.siteName ?? order.site_name ?? '',
    department: order.department ?? '',
    departmentEn: order.departmentEn ?? order.department_en ?? '',
    location: order.location ?? '',
    locationEn: order.locationEn ?? order.location_en ?? '',
    office: order.office ?? '',
    officeEn: order.officeEn ?? order.office_en ?? '',
    description: order.description ?? '',
    descriptionEn: order.descriptionEn ?? order.description_en ?? '',
  };
}

function buildWorkOrderScript(rawOrder, lang, { isNew = true } = {}) {
  const order = normalizeOrder(rawOrder);
  if (!order) return '';
  const sep = lang === 'ar' ? '، ' : ', ';
  const woNum = spellDigits(order.woNumber, sep, lang);
  const ext = spellDigits(lang === 'en' ? (order.locationEn || order.location) : order.location, sep, lang);
  const rawDesc = lang === 'en' ? (order.descriptionEn || order.description || '') : (order.description || '');
  const rawSite = order.siteName || order.siteId || '';
  const rawOffice = lang === 'en' ? (order.officeEn || order.office || '') : (order.office || '');
  const desc = (lang === 'ur' || lang === 'hi') ? translateTo(rawDesc, lang) : rawDesc;
  const site = (lang === 'ur' || lang === 'hi') ? translateTo(rawSite, lang) : rawSite;
  const dept = order.department ? deptLabel(order.department) : '';
  const office = (lang === 'ur' || lang === 'hi') ? translateTo(rawOffice, lang) : rawOffice;

  const parts = [];
  if (lang === 'en') {
    parts.push(isNew ? `Official alert. New work order number ${woNum}.` : `Work order number ${woNum}.`);
    if (desc) parts.push(`Description: ${desc}.`);
    if (site) parts.push(`Location: ${site}.`);
    if (dept) parts.push(`Department: ${dept}.`);
    if (ext) parts.push(`Extension: ${ext}.`);
    if (office) parts.push(`Office or unit: ${office}.`);
    if (isNew) parts.push('Please attend to this work order as soon as possible.');
  } else if (lang === 'ur') {
    parts.push(isNew ? `سرکاری اطلاع۔ نیا ورک آرڈر نمبر ${woNum}۔` : `ورک آرڈر نمبر ${woNum}۔`);
    if (desc) parts.push(`تفصیل: ${desc}۔`);
    if (site) parts.push(`مقام: ${site}۔`);
    if (dept) parts.push(`شعبہ: ${dept}۔`);
    if (ext) parts.push(`ایکسٹینشن: ${ext}۔`);
    if (office) parts.push(`آفس: ${office}۔`);
    if (isNew) parts.push('براہ کرم جلد از جلد اس ورک آرڈر کو مکمل کریں۔');
  } else if (lang === 'hi') {
    parts.push(isNew ? `आधिकारिक सूचना। नया कार्य आदेश संख्या ${woNum}।` : `कार्य आदेश संख्या ${woNum}।`);
    if (desc) parts.push(`विवरण: ${desc}।`);
    if (site) parts.push(`स्थान: ${site}।`);
    if (dept) parts.push(`विभाग: ${dept}।`);
    if (ext) parts.push(`एक्सटेंशन: ${ext}।`);
    if (office) parts.push(`कार्यालय: ${office}।`);
    if (isNew) parts.push('कृपया इस कार्य आदेश को जल्द से जल्द पूरा करें।');
  } else {
    // للأمر الجديد نفس الصياغة المعتمدة، وللقديم بدون "تنبيه رسمي" أو "جديد"
    parts.push(isNew ? `تنبيه رسمي. تم إصدار أمر عمل جديد برقم ${woNum}.` : `أمر عمل رقم ${woNum}.`);
    if (desc) parts.push(`الوصف: ${desc}.`);
    if (site) parts.push(`الموقع: ${site}.`);
    if (dept) parts.push(`القسم: ${dept}.`);
    if (ext) parts.push(`التحويلة: ${ext}.`);
    if (office) parts.push(`الوحدة: ${office}.`);
  }

  return parts.join(' ');
}

function playFallback(text, lang, done) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    done();
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = LANG_LOCALE[lang] || 'ar-SA';
  utter.rate = 0.95;
  const voice = pickFallbackVoice(lang);
  if (voice) utter.voice = voice;
  utter.onend = done;
  utter.onerror = done;
  try {
    window.speechSynthesis.speak(utter);
  } catch (_) {
    done();
  }
}

async function fetchTtsBuffer(text, lang, signal) {
  const key = `${lang}|${text}`;
  const cached = clientCacheGet(key);
  if (cached) return cached;

  const res = await fetch('/api/tts', {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF': '1',
      'X-Requested-With': 'fetch',
    },
    body: JSON.stringify({ text, lang }),
  });
  if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
  const voice = res.headers.get('X-TTS-Voice');
  if (voice) console.info('[tts] voice:', voice);
  const buf = await res.arrayBuffer();
  if (!buf || buf.byteLength < 256) throw new Error('Empty TTS audio');
  clientCacheSet(key, buf);
  return buf;
}

function bufferToDataUrl(buf) {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return `data:audio/mpeg;base64,${btoa(binary)}`;
}

async function playAudioSrc(src, myToken, onEnded) {
  if (myToken !== playbackToken) { onEnded(); return; }
  const audio = new Audio();
  audio.preload = 'auto';
  audio.src = src;
  currentAudio = audio;
  const finish = () => {
    if (currentAudio === audio) currentAudio = null;
    if (myToken !== playbackToken) return;
    onEnded();
  };
  audio.onended = finish;
  audio.onerror = finish;
  await audio.play();
}

async function playServerTts(text, lang, myToken, done) {
  let url = null;
  let settled = false;
  const controller = new AbortController();
  currentAbort = controller;
  const safeDone = () => {
    if (settled) return;
    settled = true;
    if (currentAbort === controller) currentAbort = null;
    if (url) { URL.revokeObjectURL(url); url = null; }
    done();
  };
  try {
    const buf = await fetchTtsBuffer(text, lang, controller.signal);
    if (myToken !== playbackToken) { safeDone(); return; }

    const blob = new Blob([buf], { type: 'audio/mpeg' });
    url = URL.createObjectURL(blob);
    try {
      await playAudioSrc(url, myToken, safeDone);
    } catch (playErr) {
      if (myToken !== playbackToken) { safeDone(); return; }
      if (playErr && playErr.name === 'NotSupportedError') {
        const dataUrl = bufferToDataUrl(buf);
        await playAudioSrc(dataUrl, myToken, safeDone);
      } else {
        throw playErr;
      }
    }
  } catch (err) {
    if (myToken !== playbackToken || (err && err.name === 'AbortError')) {
      safeDone();
      return;
    }
    console.warn('[tts] fallback to browser voice:', lang, err);
    currentAudio = null;
    playFallback(text, lang, safeDone);
  }
}

function flushQueue() {
  if (speaking || !queue.length) return;
  if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
  const { text, lang, highlightId } = queue.shift();
  const myToken = ++playbackToken;
  speaking = true;
  currentHighlightId = highlightId || null;
  if (currentHighlightId) {
    syncRowHighlight(currentHighlightId, true);
  }
  const done = () => {
    if (myToken !== playbackToken) return;
    const finishedId = currentHighlightId;
    currentHighlightId = null;
    if (finishedId) clearHighlight(finishedId);
    speaking = false;
    // فاصل واضح بين كل أمر عمل والذي يليه لمنع أي تداخل صوتي
    nextTimer = setTimeout(() => {
      nextTimer = null;
      flushQueue();
    }, 500);
  };
  playServerTts(text, lang, myToken, done);
}

export function speakText(text, { interrupt = false, highlightId = null } = {}) {
  if (!text) return;
  if (interrupt) {
    queue.length = 0;
    speaking = false;
    stopCurrent();
    clearAllHighlights();
  }
  queue.push({ text: String(text), lang: getLang(), highlightId: highlightId ? Number(highlightId) : null });
  flushQueue();
}

// تشغيل تلقائي لأمر عمل جديد (يلوّن الصف بالأزرق حتى ينتهي الصوت)
export function announceWorkOrder(rawOrder) {
  if (!rawOrder || !isVoiceEnabled()) return;
  const order = normalizeOrder(rawOrder);
  if (order.id && (order.id === currentHighlightId || queue.some((item) => item.highlightId === order.id))) {
    return;
  }
  const lang = getLang();
  const text = buildWorkOrderScript(order, lang, { isNew: true });
  if (!text) return;
  if (order.id) {
    activeHighlightIds.add(order.id);
    syncRowHighlight(order.id, true);
  }
  speakText(text, { highlightId: order.id });
}

// تشغيل يدوي عند ضغط المستخدم على خانة الصوت داخل أمر عمل قديم (بدون "تنبيه رسمي")
export function speakOrderNow(rawOrder) {
  if (!rawOrder) return;
  const order = normalizeOrder(rawOrder);
  const lang = getLang();
  const text = buildWorkOrderScript(order, lang, { isNew: false });
  if (!text) return;
  speakText(text, { interrupt: true, highlightId: null });
}

// تحميل مسبق صامت عند تمرير المؤشر فوق زر الصوت لتشغيل فوري عند الضغط
const prefetchInFlight = new Set();
export function prefetchOrderAudio(rawOrder) {
  if (!rawOrder) return;
  const order = normalizeOrder(rawOrder);
  const lang = getLang();
  const text = buildWorkOrderScript(order, lang, { isNew: false });
  if (!text) return;
  const key = `${lang}|${text}`;
  if (clientAudioCache.has(key) || prefetchInFlight.has(key)) return;
  prefetchInFlight.add(key);
  fetchTtsBuffer(text, lang)
    .catch(() => { /* ignore prefetch errors */ })
    .finally(() => { prefetchInFlight.delete(key); });
}
