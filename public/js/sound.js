import { getLang, deptLabel, L } from './i18n.js';

const STORAGE_KEY = 'sraco-voice-alerts';
const LANG_LOCALE = {
  ar: 'ar-SA',
  en: 'en-US',
  ur: 'ur-PK',
  hi: 'hi-IN',
};

const queue = [];
let speaking = false;
let voicesCache = [];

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
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function isVoiceEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

export function setVoiceEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch (_) { /* ignore */ }
  if (!enabled && isVoiceSupported()) {
    queue.length = 0;
    speaking = false;
    try { window.speechSynthesis.cancel(); } catch (_) { /* ignore */ }
  }
}

export function toggleVoice() {
  const next = !isVoiceEnabled();
  setVoiceEnabled(next);
  if (next && isVoiceSupported()) {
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

function spellDigits(value, sep) {
  const s = String(value ?? '').trim();
  if (!s) return '';
  // إذا كانت القيمة أرقاماً فقط، ننطقها خانة بخانة لوضوح أعلى
  if (/^\d+$/.test(s)) return s.split('').join(sep);
  return s;
}

function pickVoice(lang) {
  const voices = voicesCache.length ? voicesCache : loadVoices();
  if (!voices.length) return null;
  const target = (LANG_LOCALE[lang] || 'ar-SA').toLowerCase();
  const short = target.slice(0, 2);
  return (
    voices.find((v) => String(v.lang).toLowerCase() === target) ||
    voices.find((v) => String(v.lang).toLowerCase().startsWith(short)) ||
    null
  );
}

function buildWorkOrderScript(order, lang) {
  const sep = lang === 'ar' ? '، ' : ', ';
  const woNum = spellDigits(order.woNumber, sep);
  const ext = spellDigits(lang === 'en' ? (order.locationEn || order.location) : order.location, sep);
  const desc = lang === 'en' ? (order.descriptionEn || order.description || '') : (order.description || '');
  const site = order.siteName || order.siteId || '';
  const dept = order.department ? deptLabel(order.department) : '';
  const office = lang === 'en' ? (order.officeEn || order.office || '') : (order.office || '');

  const parts = [];
  if (lang === 'en') {
    parts.push(`Official alert. New work order number ${woNum}.`);
    if (desc) parts.push(`Description: ${desc}.`);
    if (site) parts.push(`Location: ${site}.`);
    if (dept) parts.push(`Department: ${dept}.`);
    if (ext) parts.push(`Extension: ${ext}.`);
    if (office) parts.push(`Office or unit: ${office}.`);
    parts.push('Please attend to this work order as soon as possible.');
  } else if (lang === 'ur') {
    parts.push(`سرکاری اطلاع۔ نیا ورک آرڈر نمبر ${woNum}۔`);
    if (desc) parts.push(`تفصیل: ${desc}۔`);
    if (site) parts.push(`مقام: ${site}۔`);
    if (dept) parts.push(`شعبہ: ${dept}۔`);
    if (ext) parts.push(`ایکسٹینشن: ${ext}۔`);
    if (office) parts.push(`آفس: ${office}۔`);
    parts.push('براہ کرم جلد از جلد اس ورک آرڈر کو مکمل کریں۔');
  } else if (lang === 'hi') {
    parts.push(`आधिकारिक सूचना। नया कार्य आदेश संख्या ${woNum}।`);
    if (desc) parts.push(`विवरण: ${desc}।`);
    if (site) parts.push(`स्थान: ${site}।`);
    if (dept) parts.push(`विभाग: ${dept}।`);
    if (ext) parts.push(`एक्सटेंशन: ${ext}।`);
    if (office) parts.push(`कार्यालय: ${office}।`);
    parts.push('कृपया इस कार्य आदेश को जल्द से जल्द पूरा करें।');
  } else {
    parts.push(`تنبيه رسمي. تم إصدار أمر عمل جديد برقم، ${woNum}.`);
    if (desc) parts.push(`الوصف: ${desc}.`);
    if (site) parts.push(`الموقع: ${site}.`);
    if (dept) parts.push(`القسم: ${dept}.`);
    if (ext) parts.push(`الموقع أو التحويلة: ${ext}.`);
    if (office) parts.push(`المكتب أو الوحدة: ${office}.`);
    parts.push('يُرجى من الفريق المختص متابعة أمر العمل ومباشرته في أقرب وقت.');
  }

  return parts.join(' ');
}

function flushQueue() {
  if (speaking || !queue.length || !isVoiceSupported()) return;
  const text = queue.shift();
  const lang = getLang();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = LANG_LOCALE[lang] || 'ar-SA';
  utter.rate = 0.95;
  utter.pitch = 1.0;

  const voice = pickVoice(lang);
  if (voice) utter.voice = voice;

  speaking = true;
  utter.onend = () => {
    speaking = false;
    setTimeout(flushQueue, 250);
  };
  utter.onerror = () => {
    speaking = false;
    setTimeout(flushQueue, 250);
  };

  try {
    window.speechSynthesis.speak(utter);
  } catch (_) {
    speaking = false;
  }
}

export function speakText(text, { interrupt = false } = {}) {
  if (!text || !isVoiceSupported()) return;
  if (interrupt) {
    queue.length = 0;
    speaking = false;
    try { window.speechSynthesis.cancel(); } catch (_) { /* ignore */ }
  }
  queue.push(String(text));
  flushQueue();
}

export function announceWorkOrder(order) {
  if (!order || !isVoiceEnabled() || !isVoiceSupported()) return;
  const lang = getLang();
  const text = buildWorkOrderScript(order, lang);
  speakText(text);
}
