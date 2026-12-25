'use strict';

const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const util = require('../util');

// أفضل الأصوات العصبية الرسمية المجانية لكل لغة مدعومة في النظام
const VOICES = {
  ar: 'ar-AE-HamdanNeural',       // عربي خليجي رجالي رسمي (حمدان)
  en: 'en-US-BrianNeural',        // إنجليزي أمريكي رجالي سريع ومستقر (براين)
  ur: 'ur-PK-AsadNeural',         // أردو رجالي رسمي (أسد)
  hi: 'hi-IN-MadhurNeural',       // هندي رجالي رسمي (مادهور)
};

const FALLBACK_VOICES = {
  en: 'en-US-GuyNeural',
  ar: 'ar-SA-HamedNeural',
};

const MAX_TEXT = 600;
const MAX_CACHE = 40;
const audioCache = new Map();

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

async function synthesizeBuffer(text, lang) {
  const voice = VOICES[lang] || VOICES.ar;
  const key = `${voice}|${text}`;
  const cached = cacheGet(key);
  if (cached) return { buffer: cached, voice };

  let lastErr;
  const attempts = [voice, FALLBACK_VOICES[lang] || voice];
  for (let i = 0; i < attempts.length; i += 1) {
    const attemptVoice = attempts[i];
    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(attemptVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(escapeXml(text), { rate: '0%' });

      const chunks = [];
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('TTS timeout')), 12000);
        audioStream.on('data', (chunk) => chunks.push(chunk));
        audioStream.on('end', () => { clearTimeout(timer); resolve(); });
        audioStream.on('error', (err) => { clearTimeout(timer); reject(err); });
      });

      const buffer = Buffer.concat(chunks);
      if (!buffer.length) throw new Error('Empty audio stream');
      cacheSet(key, buffer);
      return { buffer, voice: attemptVoice };
    } catch (err) {
      lastErr = err;
      if (i + 1 < attempts.length) {
        await new Promise((r) => setTimeout(r, 250));
      }
    } finally {
      try { tts.close(); } catch (_) { /* ignore */ }
    }
  }
  throw lastErr;
}

module.exports = (route) => {
  route('POST', '/api/tts', { stream: true }, async (ctx) => {
    const body = await ctx.json();
    const text = String(body && body.text ? body.text : '').trim().slice(0, MAX_TEXT);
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
      console.error('[tts]', lang, err && err.message ? err.message : err);
      throw err;
    }
  });
};
