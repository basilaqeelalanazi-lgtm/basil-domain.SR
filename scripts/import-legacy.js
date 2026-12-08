'use strict';

/**
 * استيراد البيانات القديمة (Google Sheets) من ملفات CSV مُصدَّرة.
 *
 * الأنواع المدعومة:
 *   node scripts/import-legacy.js orders-eye.csv --type=workorders --site=eye
 *   node scripts/import-legacy.js orders-dhahran.csv --type=workorders --site=dhahran
 *   node scripts/import-legacy.js users.csv --type=users
 *   node scripts/import-legacy.js history.csv --type=history
 *
 * - لا يحذف أي بيانات موجودة، ويتجاهل المكرر (نفس رقم الطلب + الموقع).
 * - يحافظ على النص الأصلي للحالة القديمة في legacy_status.
 * - كلمات مرور المستخدمين تُهشَّر ولا تُحفظ كنص صريح.
 * - أضف --dry-run للمعاينة دون كتابة.
 */

const fs = require('node:fs');
const path = require('node:path');
const { db, tx } = require('../db');
const { seed } = require('../db/seed');
const { hashPassword } = require('../server/auth');

seed({ quiet: true });

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const getArg = (name, def = null) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : def;
};
const hasFlag = (name) => args.includes(`--${name}`);
const DRY = hasFlag('dry-run');
const TYPE = String(getArg('type', 'auto')).toLowerCase();
const SITE_ARG = getArg('site');

if (!file) {
  console.error('الاستخدام: node scripts/import-legacy.js <file.csv> [--type=workorders|users|history] [--site=eye|dhahran] [--dry-run]');
  process.exit(1);
}

const raw = fs.readFileSync(path.resolve(file), 'utf8');

function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

const rows = parseCsv(raw);
if (!rows.length) {
  console.error('[import] الملف فارغ.');
  process.exit(1);
}

const header = rows[0].map((h) => String(h).trim());
const body = rows.slice(1);
const norm = (s) => String(s || '').trim().toLowerCase();
const arDigits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

function detectType() {
  const hs = header.map(norm).join('|');
  if (/اسم المستخدم|username/.test(hs)) return 'users';
  if (/الإجراء|action/.test(hs) && /الصفحة|page/.test(hs)) return 'history';
  if (/رقم الطلب|request/.test(hs)) return 'workorders';
  if (header.length >= 6) return 'workorders';
  return 'users';
}
const kind = TYPE === 'auto' ? detectType() : TYPE;

function findCol(tests) {
  for (let i = 0; i < header.length; i++) {
    const h = norm(header[i]);
    if (tests.some((t) => (t instanceof RegExp ? t.test(h) : h === t))) return i;
  }
  return -1;
}

/** تواريخ Riyadh (+3) من: dd/MM/yyyy hh:mm AM، yyyy-mm-dd hh:mm، أو رقم Excel */
function parseLegacyDate(value) {
  let s = arDigits(String(value == null ? '' : value)).trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) return Math.round((n - 25569) * 86400000 - 3 * 3600000);
    if (n > 1e12) return Math.round(n);
  }
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T\-]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?)?/i);
  if (m) {
    let h = Number(m[4] || 0);
    const ap = (m[7] || '').toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), h - 3, Number(m[5] || 0), Number(m[6] || 0));
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0) - 3, Number(m[5] || 0), Number(m[6] || 0));
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function mapLegacyStatus(value) {
  const s = arDigits(String(value || ''));
  if (!s.trim()) return 'open';
  if (s.includes('مغلقة') || /closed/i.test(s)) return 'closed';
  if (/قطع\s*غيار|spare/i.test(s)) return 'waiting_parts';
  if (/تحتاج\s*موارد|need\s*request/i.test(s)) return 'waiting_parts';
  if (/تحت\s*الاجراء|تحت\s*الإجراء|in\s*progress/i.test(s)) return 'in_progress';
  return 'open';
}

function siteFromText(text) {
  const s = norm(text);
  if (/eye|عيون/.test(s)) return 'Eye';
  if (/dhahran|ظهران/.test(s)) return 'Dhahran';
  return null;
}

const explicitSite = SITE_ARG ? siteFromText(SITE_ARG) : null;
const fileSite = siteFromText(path.basename(file));
const thisSite = explicitSite || fileSite;

let inserted = 0;
let skipped = 0;

if (kind === 'workorders') {
  if (!thisSite) {
    console.error('[import] حدد الموقع: --site=eye أو --site=dhahran (لم يُستدل عليه من اسم الملف).');
    process.exit(1);
  }

  const cDate = findCol([/تاريخ/]);
  const cDescEn = findCol([/english|إنجليزي|انجليزي/]);
  const cDesc = findCol([/وصف المشكلة|المشكلة|problem/]);
  const cNumber = findCol([/رقم الطلب|رقم أمر|request\s*(no|number)/]);
  const cStatus = findCol([/الحالة|status/]);
  const cDept = findCol([/^القسم$|department/]);
  const cCol4 = findCol([/اسم القسم|المكتب|office/]);
  const cCol3 = findCol([/الموقع|التحويلة|location|extension/]);
  const hasHeaders = [cNumber, cStatus, cDesc].filter((i) => i >= 0).length >= 2;

  if (!hasHeaders) console.log('[import] لم يتم التعرف على الترويسة — استخدام الترتيب القديم A..H');

  const ins = db.prepare(`INSERT INTO work_orders
    (wo_number, site_id, department, location, office, description, description_en, status, priority,
     legacy_status, created_at, updated_at, closed_at, archived, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'normal', ?, ?, ?, ?, 0, 'legacy', 'legacy')`);
  const exists = db.prepare('SELECT id FROM work_orders WHERE wo_number = ? AND site_id = ?');
  const now = Date.now();

  const prepared = [];
  for (const r of body) {
    const get = (idx, fallbackIdx) => (idx >= 0 ? r[idx] : (fallbackIdx != null ? r[fallbackIdx] : ''));
    const number = String(hasHeaders ? get(cNumber, 5) : r[5] || '').trim();
    if (!number) { skipped++; continue; }
    const legacyStatus = String(hasHeaders ? get(cStatus, 6) : r[6] || '').trim();
    const status = mapLegacyStatus(legacyStatus);
    const createdAt = parseLegacyDate(hasHeaders ? get(cDate, 0) : r[0]) || now;
    const rawLocation = String(hasHeaders ? get(cCol3, 2) : r[2] || '').trim();
    const rawCol4 = String(hasHeaders ? get(cCol4, 3) : r[3] || '').trim();
    const location = thisSite === 'Dhahran' ? rawLocation : rawCol4;
    const office = thisSite === 'Dhahran' ? rawCol4 : rawLocation;
    prepared.push({
      number,
      department: String(hasHeaders ? get(cDept, 1) : r[1] || '').trim() || null,
      location: location || null,
      office: office || null,
      description: String(hasHeaders ? get(cDesc, 4) : r[4] || '').trim() || null,
      descriptionEn: String(hasHeaders ? get(cDescEn, 7) : r[7] || '').trim() || null,
      status,
      legacyStatus: legacyStatus || null,
      createdAt,
    });
  }

  if (DRY) {
    for (const p of prepared) {
      if (exists.get(p.number, thisSite)) skipped++; else inserted++;
    }
  } else {
    tx(() => {
      for (const p of prepared) {
        if (exists.get(p.number, thisSite)) { skipped++; continue; }
        ins.run(p.number, thisSite, p.department, p.location, p.office, p.description, p.descriptionEn,
          p.status, p.legacyStatus, p.createdAt, p.createdAt,
          p.status === 'closed' ? p.createdAt : null);
        inserted++;
      }
    });
  }
} else if (kind === 'users') {
  const cUser = findCol([/اسم المستخدم|username/]);
  const cPass = findCol([/كلمة المرور|password/]);
  const cName = findCol([/^الاسم$|اسم الموظف|^name$/]);
  const cPosition = findCol([/الوظيفة|position/]);
  const cRole = findCol([/الصلاحية|role/]);
  const cSheets = findCol([/الشيتات|sheets|allowed/]);
  const cActive = findCol([/نشط|active/]);
  if (cUser < 0) {
    console.error('[import] لم يتم العثور على عمود اسم المستخدم.');
    process.exit(1);
  }

  const ROLE_SET = new Set(['admin', 'editor', 'eye_follow_up', 'dhahran_follow_up', 'viewer']);
  const mapRole = (v) => {
    const s = norm(v);
    if (ROLE_SET.has(s)) return s;
    if (/admin|مدير/.test(s)) return 'admin';
    if (/eye|عيون/.test(s) && /(follow|متابع)/.test(s)) return 'eye_follow_up';
    if (/dhahran|ظهران/.test(s) && /(follow|متابع)/.test(s)) return 'dhahran_follow_up';
    if (/editor|محرر/.test(s)) return 'editor';
    return 'viewer';
  };
  const mapSites = (v) => {
    const s = norm(v);
    const sites = [];
    if (/eye|عيون/.test(s)) sites.push('Eye');
    if (/dhahran|ظهران/.test(s)) sites.push('Dhahran');
    return sites.length ? sites.join(',') : 'Eye,Dhahran';
  };
  const mapActive = (v) => {
    const s = norm(v);
    if (!s) return 1;
    return /^(0|false|no|غير|معطل|inactive)/.test(s) ? 0 : 1;
  };

  const exists = db.prepare('SELECT id FROM users WHERE username = ?');
  const ins = db.prepare(`INSERT INTO users
    (username, password_hash, name, position, role, active, allowed_sites, must_change_password, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`);
  const now = Date.now();

  const prepared = [];
  for (const r of body) {
    const username = String(r[cUser] || '').trim();
    if (!username) { skipped++; continue; }
    const pwd = String((cPass >= 0 ? r[cPass] : '') || '').trim() || 'ChangeMe@12345';
    prepared.push({
      username,
      hash: hashPassword(pwd),
      name: String(cName >= 0 ? r[cName] : username).trim() || username,
      position: (cPosition >= 0 ? String(r[cPosition] || '').trim() : null) || null,
      role: mapRole(cRole >= 0 ? r[cRole] : ''),
      active: mapActive(cActive >= 0 ? r[cActive] : '1'),
      sites: mapSites(cSheets >= 0 ? r[cSheets] : ''),
    });
  }

  for (const p of prepared) {
    if (exists.get(p.username)) { skipped++; continue; }
    if (!DRY) ins.run(p.username, p.hash, p.name, p.position, p.role, p.active, p.sites, now, now);
    inserted++;
  }
} else if (kind === 'history') {
  const cPage = findCol([/الصفحة|page/]);
  const cRequest = findCol([/رقم الطلب|request/]);
  const cAction = findCol([/الإجراء|action/]);
  const cDept = findCol([/^القسم$|department/]);
  const cDelivered = findCol([/تم التسليم إلى|delivered/]);
  const cUser = findCol([/اسم المستخدم|username/]);
  const cName = findCol([/اسم المنفذ|^name$/]);
  const cAt = findCol([/التاريخ والوقت|date|at/]);
  const cNote = findCol([/ملاحظات|note/]);
  if (cRequest < 0) {
    console.error('[import] لم يتم العثور على عمود رقم الطلب.');
    process.exit(1);
  }

  const findWo = db.prepare('SELECT id FROM work_orders WHERE wo_number = ? AND site_id = ?');
  const insHist = db.prepare(`INSERT INTO wo_history (work_order_id, action, details, changes, username, name, created_at)
    VALUES (?, ?, ?, NULL, ?, ?, ?)`);
  const updDelivered = db.prepare('UPDATE work_orders SET delivered_at = ?, delivered_to = ? WHERE id = ? AND delivered_at IS NULL');
  const updClosed = db.prepare('UPDATE work_orders SET closed_at = ? WHERE id = ? AND closed_at IS NULL');

  const records = [];
  for (const r of body) {
    const number = String(r[cRequest] || '').trim();
    if (!number) { skipped++; continue; }
    const page = cPage >= 0 ? r[cPage] : '';
    const site = siteFromText(page) || thisSite;
    if (!site) { skipped++; continue; }
    const wo = findWo.get(number, site);
    if (!wo) { skipped++; console.log(`[import] لم يوجد أمر مطابق: ${number} / ${site}`); continue; }
    const actionRaw = norm(cAction >= 0 ? r[cAction] : '');
    const action = /deliver|تسليم/.test(actionRaw) ? 'delivered' : (/clos|إغلاق|اغلاق/.test(actionRaw) ? 'closed' : 'imported');
    const at = parseLegacyDate(cAt >= 0 ? r[cAt] : '') || Date.now();
    const parts = [];
    if (cDept >= 0 && r[cDept]) parts.push(`القسم: ${String(r[cDept]).trim()}`);
    if (cDelivered >= 0 && r[cDelivered]) parts.push(`سُلِّم إلى: ${String(r[cDelivered]).trim()}`);
    if (cNote >= 0 && r[cNote]) parts.push(String(r[cNote]).trim());
    records.push({
      woId: wo.id,
      action,
      details: parts.join(' — ') || 'سجل مستورد من النظام القديم',
      username: (cUser >= 0 ? String(r[cUser] || '') : '') || 'legacy',
      name: (cName >= 0 ? String(r[cName] || '') : '') || null,
      at,
      deliveredTo: cDelivered >= 0 ? String(r[cDelivered] || '').trim() : null,
    });
  }

  if (!DRY) {
    tx(() => {
      for (const rec of records) {
        insHist.run(rec.woId, rec.action, rec.details, rec.username, rec.name, rec.at);
        if (rec.action === 'delivered') updDelivered.run(rec.at, rec.deliveredTo, rec.woId);
        if (rec.action === 'closed') updClosed.run(rec.at, rec.woId);
      }
    });
  }
  inserted = records.length;
} else {
  console.error(`[import] نوع غير معروف: ${kind}`);
  process.exit(1);
}

console.log(`[import] type=${kind} site=${thisSite || '-'} ${DRY ? '(معاينة فقط)' : ''}`);
console.log(`[import] inserted=${inserted} skipped=${skipped}`);
if (DRY) console.log('[import] لم تتم أي كتابة بسبب --dry-run.');
