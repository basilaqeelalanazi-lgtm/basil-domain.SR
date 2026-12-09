'use strict';

/**
 * تعبئة الوصف الإنجليزي (description_en) لأوامر العمل التي وصفها عربي والحقل الإنجليزي فارغ.
 * node scripts/backfill-description-en.js [--dry-run] [--limit=50]
 */

const { db, init, close } = require('../db');
const { translate } = require('../server/translate');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.split('=')[1]) : 0;

async function main() {
  await init();
  const rows = await db.prepare(`
    SELECT id, wo_number, description FROM work_orders
    WHERE (description_en IS NULL OR TRIM(description_en) = '')
      AND description IS NOT NULL AND description <> ''
    ORDER BY id ASC`).all();
  const target = rows
    .filter((r) => /[\u0600-\u06FF]/.test(r.description))
    .slice(0, limit > 0 ? limit : undefined);

  console.log(`[backfill] ${target.length} أمراً بحاجة إلى ترجمة${dryRun ? ' (معاينة فقط)' : ''}.`);

  let done = 0;
  let failed = 0;
  for (const row of target) {
    try {
      const res = await translate(row.description, { from: 'ar', to: 'en' });
      if (!res.text) throw new Error('ترجمة فارغة');
      if (!dryRun) {
        (await db.prepare('UPDATE work_orders SET description_en = ? WHERE id = ?').run(res.text, row.id));
      }
      done += 1;
      console.log(`  [#${row.wo_number}] ${res.text.slice(0, 90)}`);
    } catch (err) {
      failed += 1;
      console.log(`  [#${row.wo_number}] تعذر: ${err.message}`);
    }
  }

  console.log(`[backfill] تم ${done}، فشل ${failed}.`);
}

main()
  .then(() => close())
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[backfill] فشل:', err.message);
    process.exit(1);
  });
