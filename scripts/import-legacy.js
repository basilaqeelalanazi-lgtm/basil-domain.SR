'use strict';

/**
 * استيراد البيانات القديمة (Google Sheets CSV) — واجهة سطر الأوامر.
 *
 * node scripts/import-legacy.js "data_App/SRACO - Eye.csv" --type=orders --site=eye
 * node scripts/import-legacy.js "data_App/SRACO - Users.csv" --type=users
 * node scripts/import-legacy.js "data_App/SRACO - Notes.csv" --type=notes --site=eye
 * node scripts/import-legacy.js "data_App/SRACO - WorkOrderHistory.csv" --type=history --site=eye
 * node scripts/import-legacy.js "data_App/SRACO - AuditLog.csv" --type=audit
 * node scripts/import-legacy.js "data_App/SRACO - Eye_English.csv" --type=english --site=eye
 * node scripts/import-legacy.js "data_App/SRACO - Breaks.csv" --type=archive --source="Breaks"
 *
 * أضف --dry-run للمعاينة دون كتابة.
 */

const fs = require('node:fs');
const path = require('node:path');
const { init } = require('../db');
const { seed } = require('../db/seed');
const { importCsv, parseCsv, detectType } = require('../server/legacy-import');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const getArg = (name, def = null) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : def;
};
const hasFlag = (name) => args.includes(`--${name}`);

async function main() {
  if (!file) {
    console.error('الاستخدام: node scripts/import-legacy.js <file.csv> [--type=orders|users|notes|history|audit|english|archive] [--site=eye|dhahran] [--source=name] [--dry-run]');
    process.exit(1);
  }

  const filePath = path.resolve(file);
  if (!fs.existsSync(filePath)) {
    console.error(`[import] الملف غير موجود: ${filePath}`);
    process.exit(1);
  }

  const siteArg = getArg('site');
  const site = siteArg
    ? (/eye|عيون/i.test(siteArg) ? 'Eye' : (/dhahran|ظهران/i.test(siteArg) ? 'Dhahran' : null))
    : null;

  await init();
  await seed({ quiet: true });

  const csvText = fs.readFileSync(filePath, 'utf8');
  const rows = parseCsv(csvText);
  if (!rows.length) {
    console.error('[import] الملف فارغ.');
    process.exit(1);
  }
  const header = rows[0];
  const type = getArg('type') === 'auto' || !getArg('type') ? detectType(header) : getArg('type');
  const dryRun = hasFlag('dry-run');

  const result = await importCsv({
    csvText,
    type,
    site,
    source: getArg('source') || path.basename(filePath),
    dryRun,
  });
  console.log(`[import] ${type}${result.site ? ` / ${result.site}` : ''} ${dryRun ? '(معاينة فقط)' : ''}`);
  console.log(`[import] rows=${result.total} inserted=${result.inserted || 0} updated=${result.updated || 0} skipped=${result.skipped || 0}`);
  if (dryRun) console.log('[import] لم تتم أي كتابة بسبب --dry-run.');
}

main().catch((err) => {
  console.error(`[import] فشل: ${err.message}`);
  process.exit(1);
});
