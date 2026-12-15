'use strict';

const util = require('../util');
const { translate, translateMany, TARGETS, SOURCES } = require('../translate');

const hits = new Map();
function rateLimit(username) {
  const now = Date.now();
  const entry = hits.get(username) || { start: now, count: 0 };
  if (now - entry.start > 60 * 1000) { entry.start = now; entry.count = 0; }
  entry.count++;
  hits.set(username, entry);
  if (entry.count > 60) throw new util.HttpError(429, 'طلبات ترجمة كثيرة — انتظر دقيقة ثم أعد المحاولة.', 'rate_limited');
}

const MAX_BATCH = 60;
const MAX_BATCH_CHARS = 20000;

module.exports = (route) => {
  route('POST', '/api/translate', {}, async (ctx) => {
    rateLimit(ctx.user.username);
    const body = await ctx.json();
    const to = util.oneOf(body.to || 'en', [...TARGETS], 'لغة الترجمة');
    const from = util.oneOf(body.from || 'auto', [...SOURCES], 'لغة المصدر');

    if (Array.isArray(body.texts)) {
      if (body.texts.length > MAX_BATCH) {
        throw util.badRequest(`الحد الأقصى ${MAX_BATCH} نصاً في الطلب الواحد.`);
      }
      const texts = body.texts.map((t) => util.cleanStr(t, 5000));
      const total = texts.reduce((n, t) => n + t.length, 0);
      if (total > MAX_BATCH_CHARS) throw util.badRequest('إجمالي النصوص يتجاوز الحد المسموح.');
      const translations = await translateMany(texts, { from, to });
      return { translations, target: to };
    }

    const text = util.cleanStr(body.text, 5000);
    if (!text) throw util.badRequest('النص المطلوب ترجمته مطلوب.');
    try {
      const result = await translate(text, { from, to });
      return { translated: result.text, target: to, provider: result.provider, cached: result.cached };
    } catch (err) {
      console.error('[translate]', err.message);
      throw new util.HttpError(502, err.message || 'تعذر الاتصال بخدمة الترجمة.', 'translate_failed');
    }
  });
};
