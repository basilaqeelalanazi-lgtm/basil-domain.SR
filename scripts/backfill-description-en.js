'use strict';

/**
 * تعبئة الترجمات الإنجليزية لحقول أمر العمل (الوصف، القسم، الموقع/التحويلة، المكتب/الوحدة)
 * حيث يكون النص عربياً.
 * node scripts/backfill-description-en.js [--dry-run] [--limit=50] [--force] [--only=location,office,department] [--delay=800]
 *
 * --force: إعادة توليد الترجمة حتى لو كانت موجودة (لتصحيح الترجمات القديمة).
 * --delay: انتظار بالمللي ثانية بين الطلبات الخارجية لتجنب 429.
 */

const { db, init, close } = require('../db');
const { translate } = require('../server/translate');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.split('=')[1]) : 0;
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.split('=')[1].split(',').map((s) => `${s.trim()}_en`)) : null;
const delayArg = args.find((a) => a.startsWith('--delay='));
const delay = delayArg ? Number(delayArg.split('=')[1]) : 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FIELDS = [
  { en: 'description_en', src: 'description' },
  { en: 'department_en', src: 'department' },
  { en: 'location_en', src: 'location' },
  { en: 'office_en', src: 'office' },
].filter((f) => !only || only.has(f.en));

async function main() {
  await init();
  const seen = new Map();

  for (const field of FIELDS) {
    const condition = force
      ? `${field.src} IS NOT NULL AND ${field.src} <> ''`
      : `(${field.en} IS NULL OR TRIM(${field.en}) = '') AND ${field.src} IS NOT NULL AND ${field.src} <> ''`;
    const rows = await db.prepare(`
      SELECT id, wo_number, ${field.src} AS src FROM work_orders
      WHERE ${condition}
      ORDER BY id ASC`).all();
    const target = rows
      .filter((r) => /[\u0600-\u06FF]/.test(r.src))
      .slice(0, limit > 0 ? limit : undefined);

    console.log(`[${field.en}] ${target.length} قيمة بحاجة إلى ترجمة${dryRun ? ' (معاينة فقط)' : ''}.`);

    let done = 0;
    let failed = 0;
    for (const row of target) {
      try {
        let text = seen.get(row.src);
        if (text === undefined) {
          if (delay) await sleep(delay);
          const res = await translate(row.src, { from: 'ar', to: 'en' });
          if (!res.text) throw new Error('ترجمة فارغة');
          text = res.text;
          seen.set(row.src, text);
        }
        if (!dryRun) {
          (await db.prepare(`UPDATE work_orders SET ${field.en} = ? WHERE id = ?`).run(text, row.id));
        }
        done += 1;
        console.log(`  [#${row.wo_number}] ${row.src.slice(0, 60)} → ${text.slice(0, 70)}`);
      } catch (err) {
        failed += 1;
        console.log(`  [#${row.wo_number}] تعذر: ${err.message}`);
      }
    }
    console.log(`[${field.en}] تم ${done}، فشل ${failed}.`);
  }
}

main()
  .then(() => close())
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[backfill] فشل:', err.message);
    process.exit(1);
  });
