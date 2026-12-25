'use strict';

const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const util = require('../util');

// الأصوات العصبية الرسمية المعتمدة لكل لغة مدعومة في النظام
const VOICES = {
  ar: 'ar-AE-HamdanNeural',              // عربي خليجي رجالي رسمي (حمدان)
  en: 'en-US-AndrewNeural',              // إنجليزي أمريكي رجالي رسمي ومستقر (أندرو)
  ur: 'ur-PK-AsadNeural',                // أردو رجالي رسمي (أسد)
  hi: 'hi-IN-MadhurNeural',              // هندي رجالي رسمي (مادهور)
};

const MAX_TEXT = 600;
const MAX_CACHE = 80;
const MAX_ATTEMPTS = 3;
const CONNECT_TIMEOUT_MS = 6000;
const SYNTH_TIMEOUT_MS = 12000;

const audioCache = new Map();
const inFlight = new Map();
// إبقاء اتصال WebSocket دافئاً لكل صوت لتفادي تأخير المصافحة عند كل ضغطة
const warmClients = new Map();

function sanitizeText(str) {
  return String(str || '')
    // إزالة محارف التحكم غير الصالحة في XML 1.0 حتى لا يرفض الخادم SSML
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function cacheGet(key) {
  if (!audioCache.has(key)) return null;
  const val = audioCache.get(key);
  audioCache.delete(key);
  audioCache.set(key, val);
  return val;
}

function cacheSet(key, buf) {
  if (audioCache.has(key)) audioCache.delete(key);
  audioCache.set(key, buf);
  if (audioCache.size > MAX_CACHE) {
    const oldest = audioCache.keys().next().value;
    audioCache.delete(oldest);
  }
}

function isValidMp3(buf) {
  if (!buf || buf.length < 256) return false;
  // MP3 قد يبدأ بـ ID3 أو إطار MPEG sync (0xFF 0xE0..0xFF)
  const b0 = buf[0];
  const b1 = buf[1];
  const isId3 = b0 === 0x49 && b1 === 0x44 && buf[2] === 0x33;
  const isFrame = b0 === 0xff && (b1 & 0xe0) === 0xe0;
  return isId3 || isFrame;
}

function dropWarmClient(voice, client) {
  if (warmClients.get(voice) === client) {
    warmClients.delete(voice);
  }
  try { client.close(); } catch (_) { /* ignore */ }
}

async function getWarmClient(voice) {
  const existing = warmClients.get(voice);
  if (existing) return existing;
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: CONNECT_TIMEOUT_MS,
    synthesisTimeoutMs: SYNTH_TIMEOUT_MS,
  });
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  warmClients.set(voice, tts);
  return tts;
}

async function synthesizeOnce(text, voice) {
  const tts = await getWarmClient(voice);
  try {
    const { audioStream } = tts.toStream(escapeXml(text));
    const chunks = [];
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('TTS timeout')), SYNTH_TIMEOUT_MS);
      audioStream.on('data', (chunk) => chunks.push(chunk));
      audioStream.on('end', () => { clearTimeout(timer); resolve(); });
      audioStream.on('error', (err) => { clearTimeout(timer); reject(err); });
    });

    const buffer = Buffer.concat(chunks);
    if (!isValidMp3(buffer)) {
      throw new Error(`Invalid or empty MP3 stream (${buffer.length} bytes)`);
    }
    return buffer;
  } catch (err) {
    // عند أي خطأ، أعد بناء الاتصال الدافئ لهذا الصوت في المحاولة التالية
    dropWarmClient(voice, tts);
    throw err;
  }
}

async function synthesizeBuffer(text, lang) {
  const voice = VOICES[lang] || VOICES.ar;
  const key = `${voice}|${text}`;
  const cached = cacheGet(key);
  if (cached) return { buffer: cached, voice };

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const job = (async () => {
    let lastErr;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        const buffer = await synthesizeOnce(text, voice);
        cacheSet(key, buffer);
        return { buffer, voice };
      } catch (err) {
        lastErr = err;
        console.warn('[tts] attempt', attempt, '/', MAX_ATTEMPTS, 'failed for', voice, '-', err && err.message ? err.message : err);
        if (attempt < MAX_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, attempt * 150));
        }
      }
    }
    throw lastErr;
  })();

  inFlight.set(key, job);
  try {
    return await job;
  } finally {
    inFlight.delete(key);
  }
}

module.exports = (route) => {
  route('POST', '/api/tts', { stream: true }, async (ctx) => {
    const body = await ctx.json();
    const text = sanitizeText(body && body.text ? body.text : '');
    const rawLang = String(body && body.lang ? body.lang : 'ar').toLowerCase();
    const lang = VOICES[rawLang] ? rawLang : 'ar';

    if (!text) throw util.badRequest('النص مطلوب لتوليد الصوت.');

    try {
      const { buffer, voice } = await synthesizeBuffer(text, lang);
      ctx.res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': buffer.length,
        'Cache-Control': 'no-store',
        'X-TTS-Voice': voice,
      });
      ctx.res.end(buffer);
    } catch (err) {
      console.error('[tts]', lang, VOICES[lang], err && err.message ? err.message : err);
      throw err;
    }
  });
};
