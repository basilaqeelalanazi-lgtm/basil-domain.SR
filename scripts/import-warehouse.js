'use strict';

/**
 * استيراد أصناف وحركات المستودع إلى قاعدة البيانات (SQLite أو PostgreSQL).
 * يدعم:
 *   - node scripts/import-warehouse.js                      (يقرأ data/warehouse_seed.json)
 *   - node scripts/import-warehouse.js path/to/MRT.xlsx     (يقرأ ملف إكسل MRT مباشرة)
 *   - إضافة --force لمسح بيانات المستودع وإعادة الاستيراد من جديد.
 */

const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');
const { db, tx, init, close } = require('../db');

function toNum(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? n : 0;
}

function parseExcel(filePath, monthKey = '2026-12') {
  const wb = XLSX.readFile(filePath);

  // 1. Units from cleaning issue sheet
  const unitsMap = new Map();
  const clName = wb.SheetNames.find((n) => /CLEANING/i.test(n));
  if (clName) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[clName], { header: 1, defval: null });
    for (let r = 7; r < rows.length; r++) {
      const code = rows[r]?.[1];
      const unit = rows[r]?.[4];
      if (code != null && unit != null) {
        const c = String(code).trim();
        const u = String(unit).trim().toUpperCase();
        if (c && u) unitsMap.set(c, u);
      }
    }
  }

  // 2. MAIN SUMMARY
  const mainName = wb.SheetNames.find((n) => /MAIN SUMMARY/i.test(n)) || wb.SheetNames[0];
  const mainRows = XLSX.utils.sheet_to_json(wb.Sheets[mainName], { header: 1, defval: null });
  const items = [];
  for (let r = 5; r < mainRows.length; r++) {
    const row = mainRows[r] || [];
    const sn = row[0];
    const loc = row[1];
    const code = row[2];
    const desc = row[3];
    if (code == null && desc == null) continue;
    const codeStr = code != null ? String(code).trim() : '';
    const descStr = desc != null ? String(desc).trim() : '';
    if (!codeStr && !descStr) continue;
    if (/^(TOTAL|GRAND TOTAL)$/i.test(descStr)) continue;
    items.push({
      sn: Number.isFinite(Number(sn)) ? Number(sn) : items.length + 1,
      loc: loc != null ? String(loc).trim() : '',
      code: codeStr,
      desc: descStr,
      unit: unitsMap.get(codeStr) || 'PC',
      open: toNum(row[4]),
      rec: toNum(row[5]),
      iss: toNum(row[6]),
      onh: toNum(row[7]),
    });
  }

  const snToIdx = new Map(items.map((it, i) => [it.sn, i]));
  const codeDescToIdx = new Map(items.map((it, i) => [`${it.code}||${it.desc.toUpperCase()}`, i]));
  const codeToIdxs = new Map();
  items.forEach((it, i) => {
    const arr = codeToIdxs.get(it.code) || [];
    arr.push(i);
    codeToIdxs.set(it.code, arr);
  });

  const transactions = [];

  // 3. RECEIVE daily sheet
  const recName = wb.SheetNames.find((n) => /^RECEIVE$/i.test(n.trim()));
  const recSumByIdx = new Map();
  if (recName) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[recName], { header: 1, defval: null });
    for (let r = 4; r < rows.length; r++) {
      const row = rows[r] || [];
      const sn = row[0];
      const code = row[1];
      if (code == null) continue;
      const codeStr = String(code).trim();
      const descStr = String(row[2] || '').trim();
      const daily = [];
      for (let d = 1; d <= 31; d++) {
        const val = toNum(row[2 + d]);
        if (val > 0) daily.push([d, val]);
      }
      if (!daily.length) continue;
      let idx = codeDescToIdx.get(`${codeStr}||${descStr.toUpperCase()}`);
      if (idx === undefined) {
        const cidxs = codeToIdxs.get(codeStr) || [];
        if (cidxs.length === 1) idx = cidxs[0];
        else if (snToIdx.has(Number(sn))) idx = snToIdx.get(Number(sn));
      }
      if (idx === undefined) continue;
      const remark = String(row[35] || '').trim() || null;
      for (const [d, val] of daily) {
        transactions.push({
          idx,
          type: 'receipt',
          qty: val,
          date: `${monthKey}-${String(d).padStart(2, '0')}`,
          note: remark,
        });
        recSumByIdx.set(idx, (recSumByIdx.get(idx) || 0) + val);
      }
    }
  }
  items.forEach((it, i) => {
    const diff = it.rec - (recSumByIdx.get(i) || 0);
    if (diff > 0.001) {
      transactions.push({
        idx: i,
        type: 'receipt',
        qty: diff,
        date: `${monthKey}-01`,
        note: 'Imported from MAIN SUMMARY',
      });
    }
  });

  // 4. ISSUE daily sheet
  const issName = wb.SheetNames.find((n) => /^ISSUE$/i.test(n.trim()));
  if (issName) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[issName], { header: 1, defval: null });
    for (let r = 4; r < rows.length; r++) {
      const row = rows[r] || [];
      const sn = Number(row[0]);
      if (row[1] == null || !snToIdx.has(sn)) continue;
      const idx = snToIdx.get(sn);
      const remark = String(row[35] || '').trim() || null;
      for (let d = 1; d <= 31; d++) {
        const val = toNum(row[2 + d]);
        if (val > 0) {
          transactions.push({
            idx,
            type: 'issue',
            qty: val,
            date: `${monthKey}-${String(d).padStart(2, '0')}`,
            note: remark,
          });
        }
      }
    }
  }

  return { month: monthKey, items, transactions };
}

async function run() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const fileArg = args.find((a) => !a.startsWith('--'));
  const monthArg = args.find((a) => a.startsWith('--month='))?.split('=')[1] || '2026-12';

  await init();

  const existingCount = Number((await db.prepare('SELECT COUNT(*) AS c FROM warehouse_items').get()).c || 0);
  if (existingCount > 0 && !force) {
    console.log(`[warehouse] already has ${existingCount} items. Use --force to re-import.`);
    await close();
    return;
  }

  let payload;
  if (fileArg) {
    const abs = path.resolve(fileArg);
    console.log(`[warehouse] reading Excel: ${abs}`);
    payload = parseExcel(abs, monthArg);
  } else {
    const seedPath = path.join(__dirname, '..', 'data', 'warehouse_seed.json');
    if (!fs.existsSync(seedPath)) {
      throw new Error(`Missing seed file: ${seedPath}`);
    }
    payload = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  }

  const now = Date.now();
  await tx(async () => {
    if (force) {
      await db.prepare('DELETE FROM warehouse_transactions').run();
      await db.prepare('DELETE FROM warehouse_items').run();
    }

    const insItem = db.prepare(`
      INSERT INTO warehouse_items
        (sn, locator, item_code, description, unit, open_balance, min_stock, on_hand, notes, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, 1, ?, ?)
    `);
    const ids = [];
    for (const it of payload.items) {
      const info = await insItem.run(
        it.sn,
        it.loc || null,
        it.code || null,
        it.desc,
        it.unit || 'PC',
        Number(it.open || 0),
        Number(it.onh || 0),
        now,
        now
      );
      ids.push(info.lastInsertRowid);
    }

    const insTx = db.prepare(`
      INSERT INTO warehouse_transactions
        (item_id, tx_type, qty, tx_date, month_key, work_order_id, reference, notes, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, 'MRT-DEC-2026', ?, 'import', ?)
    `);
    for (const t of payload.transactions) {
      const itemId = ids[t.idx];
      if (!itemId) continue;
      await insTx.run(
        itemId,
        t.type,
        Number(t.qty || 0),
        t.date,
        String(t.date || '').slice(0, 7),
        t.note || null,
        now
      );
    }
  });

  console.log(`[warehouse] imported ${payload.items.length} items and ${payload.transactions.length} transactions (month ${payload.month}).`);
  await close();
}

run().catch((err) => {
  console.error('[warehouse] import failed:', err);
  process.exit(1);
});
