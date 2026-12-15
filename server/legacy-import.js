'use strict';

/**
 * محرك استيراد بيانات النظام القديم (Google Sheets CSV).
 * يُستخدم من scripts/import-legacy.js ومن واجهة الإدارة (server/api/legacy.js).
 */

const { db, tx } = require('../db');
const { hashPassword } = require('./auth');

const TYPES = new Set(['orders', 'users', 'notes', 'history', 'audit', 'english', 'archive']);
const SITES = new Set(['Eye', 'Dhahran']);

function parseCsv(text) {
  text = String(text || '').replace(/^\uFEFF/, '');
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

function norm(value) {
  return String(value == null ? '' : value)
    .replace(/[\u200e\u200f\u061c]/g, '')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function lower(value) { return norm(value).toLowerCase(); }

function arDigits(value) {
  return String(value == null ? '' : value).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function normalizeDateText(value) {
  let s = arDigits(norm(value));
  s = s.replace(/،/g, ',');
  s = s.replace(/(\d)\s*م\s*$/, '$1 PM').replace(/(\d)\s*ص\s*$/, '$1 AM');
  return s;
}

function detectOrientation(text) {
  const m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a > 12) return true; // day first
  if (b > 12) return false; // month first
  return null;
}

function parseDateValue(value, dayFirst) {
  const s = normalizeDateText(value);
  if (!s) return null;

  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) return Math.round((n - 25569) * 86400000 - 3 * 3600000);
    if (n > 1e12) return Math.round(n);
  }

  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && /(?:Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : t;
  }

  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ ,T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      Number(m[4] || 0) - 3, Number(m[5] || 0), Number(m[6] || 0));
  }

  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(AM|PM)?/i);
  if (m) {
    let day = Number(m[1]);
    let month = Number(m[2]);
    if (!dayFirst) { const t = day; day = month; month = t; }
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    let h = Number(m[4] || 0);
    const ap = String(m[7] || '').toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return Date.UTC(Number(m[3]), month - 1, day, h - 3, Number(m[5] || 0), Number(m[6] || 0));
  }

  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

function dateGetter(values) {
  const detected = values.map((v) => detectOrientation(normalizeDateText(v)));
  const firstKnown = detected.find((v) => v !== null);
  let last = firstKnown === undefined ? true : firstKnown;
  const orientations = detected.map((d) => { if (d !== null) last = d; return last; });
  return (value, idx) => parseDateValue(value, orientations[idx] === undefined ? true : orientations[idx]);
}

function siteFromText(text) {
  const s = lower(text);
  if (/eye|عيون/.test(s)) return 'Eye';
  if (/dhahran|ظهران|الرعاية المديدة/.test(s)) return 'Dhahran';
  return null;
}

function mapLegacyStatus(value) {
  const s = arDigits(String(value || ''));
  if (!s.trim()) return 'in_progress';
  if (s.includes('مغلقة') || /closed/i.test(s)) return 'closed';
  if (/قطع\s*غيار|spare/i.test(s)) return 'waiting_parts';
  if (/تحتاج\s*موارد|need\s*request/i.test(s)) return 'waiting_parts';
  if (/تحت\s*الاجراء|تحت\s*الإجراء|in\s*progress/i.test(s)) return 'in_progress';
  return 'in_progress';
}

function findCol(header, test) {
  for (let i = 0; i < header.length; i++) {
    if (test(lower(header[i]))) return i;
  }
  return -1;
}

function detectType(header) {
  const hs = header.map(lower).join('|');
  if (/username|اسم المستخدم/.test(hs)) return 'users';
  if (/الإجراء|action/.test(hs) && /الصفحة|page/.test(hs)) {
    return /التفاصيل|details/.test(hs) ? 'audit' : 'history';
  }
  if (hs.includes('النص') && /رقم الطلب|request/.test(hs)) return 'notes';
  if (/رقم الطلب|request\s*(no|number)/.test(hs)) return 'orders';
  return 'orders';
}

async function importOrders({ header, body, site, dryRun }) {
  const cDate = findCol(header, (h) => /timestamp|تاريخ/.test(h));
  const cDescEn = findCol(header, (h) => /english|إنجليزي|انجليزي|column\s*8/.test(h));
  const cDesc = findCol(header, (h) => /problem description|وصف المشكلة|المشكلة/.test(h));
  const cNumber = findCol(header, (h) => /request\s*(no|number)|رقم الطلب|رقم أمر/.test(h));
  const cStatus = findCol(header, (h) => /status|حالة/.test(h));
  const cDept = findCol(header, (h) => /^department(\s*-|$)/.test(h) || h === 'القسم');
  const cCol4 = findCol(header, (h) => /department\s*name|office|المكتب|اسم القسم/.test(h));
  const cCol3 = findCol(header, (h) => /extension|التحويل|^site\b|site\s*-|الموقع|location/.test(h));

  if (cNumber < 0 || cStatus < 0 || cDesc < 0) {
    throw new Error('ترويسة أوامر العمل غير معروفة: يجب توفر رقم الطلب والحالة ووصف المشكلة.');
  }

  const getDate = dateGetter(body.map((r) => r[cDate] || r[0]));
  const exists = db.prepare('SELECT id FROM work_orders WHERE wo_number = ? AND site_id = ?');
  const ins = db.prepare(`
    INSERT INTO work_orders
      (wo_number, site_id, department, location, office, description, description_en, status, priority,
       legacy_status, created_at, updated_at, closed_at, archived, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'normal', ?, ?, ?, ?, 0, 'legacy', 'legacy')`);

  let inserted = 0;
  let skipped = 0;
  const now = Date.now();

  const run = async () => {
    for (const [i, r] of body.entries()) {
      const number = norm(r[cNumber]);
      if (!number) { skipped++; continue; }
      if (await exists.get(number, site)) { skipped++; continue; }
      const legacyStatus = norm(r[cStatus]);
      const status = mapLegacyStatus(legacyStatus);
      const created = getDate(cDate >= 0 ? r[cDate] : r[0], i) || now;
      const rawLocation = norm(cCol3 >= 0 ? r[cCol3] : r[2]);
      const rawCol4 = norm(cCol4 >= 0 ? r[cCol4] : r[3]);
      const location = site === 'Dhahran' ? rawLocation : rawCol4;
      const office = site === 'Dhahran' ? rawCol4 : rawLocation;
      if (!dryRun) {
        await ins.run(number, site,
          norm(cDept >= 0 ? r[cDept] : r[1]) || null,
          location || null, office || null,
          norm(r[cDesc]) || null,
          cDescEn >= 0 ? (norm(r[cDescEn]) || null) : null,
          status, legacyStatus || null, created, created,
          status === 'closed' ? created : null);
      }
      inserted++;
    }
  };

  if (dryRun) await run(); else await tx(run);
  return { inserted, skipped };
}

async function importEnglish({ header, body, site, dryRun }) {
  const cNumber = findCol(header, (h) => /request\s*(no|number)|رقم الطلب/.test(h));
  const cDesc = findCol(header, (h) => /problem description|المشكلة|problem/.test(h));
  if (cNumber < 0 || cDesc < 0) throw new Error('ملف الوصف الإنجليزي لا يحتوي رقم الطلب ووصف المشكلة.');

  const find = db.prepare('SELECT id, description_en FROM work_orders WHERE wo_number = ? AND site_id = ?');
  const upd = db.prepare(`UPDATE work_orders SET description_en = ?
    WHERE id = ? AND (description_en IS NULL OR TRIM(description_en) = '')`);
  let updated = 0;
  let skipped = 0;

  const run = async () => {
    for (const r of body) {
      const number = norm(r[cNumber]);
      const text = norm(r[cDesc]);
      if (!number || !text) { skipped++; continue; }
      const wo = await find.get(number, site);
      if (!wo) { skipped++; continue; }
      if (dryRun) {
        if (norm(wo.description_en)) skipped++; else updated++;
      } else {
        const info = await upd.run(text, wo.id);
        if (info.changes > 0) updated++;
        else skipped++;
      }
    }
  };
  if (dryRun) await run(); else await tx(run);
  return { updated, skipped };
}

async function importUsers({ header, body, dryRun }) {
  const cUser = findCol(header, (h) => /username|اسم المستخدم/.test(h));
  const cPass = findCol(header, (h) => /password|كلمة المرور/.test(h));
  const cName = findCol(header, (h) => /^name$|^الاسم$|اسم الموظف/.test(h));
  const cPosition = findCol(header, (h) => /position|الوظيفة/.test(h));
  const cRole = findCol(header, (h) => /^role$|الصلاحية/.test(h));
  const cSheets = findCol(header, (h) => /allowedsheets|sheets|الشيتات/.test(h));
  const cActive = findCol(header, (h) => /isactive|active|نشط/.test(h));
  if (cUser < 0) throw new Error('ملف المستخدمين لا يحتوي عمود اسم المستخدم.');

  const ROLE_SET = new Set(['admin', 'technician', 'staff']);
  const mapRole = (v) => {
    const s = lower(v);
    if (ROLE_SET.has(s)) return s;
    if (/admin|مدير/.test(s)) return 'admin';
    if (/tech|فني|viewer|مشاهد/.test(s)) return 'technician';
    if (/editor|محرر|follow|متابع|eye|عيون|dhahran|ظهران|staff|موظف/.test(s)) return 'staff';
    return 'technician';
  };
  const mapSites = (v) => {
    const s = lower(v);
    const sites = [];
    if (/eye|عيون/.test(s)) sites.push('Eye');
    if (/dhahran|ظهران/.test(s)) sites.push('Dhahran');
    return sites.length ? sites.join(',') : 'Eye,Dhahran';
  };
  const mapActive = (v) => {
    const s = lower(v);
    if (!s) return 1;
    return /^(0|false|no|غير|معطل|inactive)/.test(s) ? 0 : 1;
  };

  const exists = db.prepare('SELECT id FROM users WHERE username = ?');
  const ins = db.prepare(`INSERT INTO users
    (username, password_hash, name, position, role, active, allowed_sites, must_change_password, created_at, updated_at,
     can_create_wo, can_edit_wo, can_close_wo, can_deliver_wo, show_dashboard, show_contractors, show_admin, allowed_sections)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const now = Date.now();
  let inserted = 0;
  let skipped = 0;

  const run = async () => {
    for (const r of body) {
      const username = norm(r[cUser]);
      if (!username) { skipped++; continue; }
      if (await exists.get(username)) { skipped++; continue; }
      const password = (cPass >= 0 ? norm(r[cPass]) : '') || 'ChangeMe@12345';
      if (!dryRun) {
        const role = mapRole(cRole >= 0 ? r[cRole] : '');
        const flag = role === 'technician' ? 0 : 1;
        const sections = role === 'admin'
          ? 'dashboard,work-orders,contractors,contracts,visits,reports,activity,users,import-legacy'
          : (role === 'staff'
            ? 'dashboard,work-orders,contractors,contracts,visits,reports,activity'
            : 'work-orders');
        await ins.run(username, hashPassword(password),
          norm(cName >= 0 ? r[cName] : username) || username,
          (cPosition >= 0 ? norm(r[cPosition]) : '') || null,
          role,
          mapActive(cActive >= 0 ? r[cActive] : '1'),
          mapSites(cSheets >= 0 ? r[cSheets] : ''),
          now, now,
          flag, flag, flag, flag, flag, flag, flag, sections);
      }
      inserted++;
    }
  };
  if (dryRun) await run(); else await tx(run);
  return { inserted, skipped };
}

async function importNotes({ header, body, site, dryRun }) {
  const cPage = findCol(header, (h) => /الصفحة|page/.test(h));
  const cNumber = findCol(header, (h) => /رقم الطلب|request/.test(h));
  const cText = findCol(header, (h) => /^النص$|^text$|نص/.test(h));
  const cUser = findCol(header, (h) => /اسم المستخدم|username/.test(h));
  const cName = findCol(header, (h) => /^الاسم$|اسم المنفذ|^name$/.test(h));
  const cAt = findCol(header, (h) => /التاريخ والوقت|timestamp|date/.test(h));
  if (cNumber < 0 || cText < 0) throw new Error('ملف الملاحظات لا يحتوي رقم الطلب والنص.');

  const getDate = dateGetter(body.map((r) => r[cAt] || ''));
  const findWo = db.prepare('SELECT id FROM work_orders WHERE wo_number = ? AND site_id = ?');
  const exists = db.prepare('SELECT id FROM notes WHERE work_order_id = ? AND text = ? AND created_at = ? LIMIT 1');
  const ins = db.prepare('INSERT INTO notes (work_order_id, text, username, name, created_at) VALUES (?, ?, ?, ?, ?)');
  const now = Date.now();
  let inserted = 0;
  let skipped = 0;

  const run = async () => {
    for (const [i, r] of body.entries()) {
      const number = norm(r[cNumber]);
      const text = norm(r[cText]);
      const rowSite = siteFromText(cPage >= 0 ? r[cPage] : '') || site;
      if (!number || !text || !rowSite) { skipped++; continue; }
      const wo = await findWo.get(number, rowSite);
      if (!wo) { skipped++; continue; }
      const at = getDate(r[cAt], i) || now;
      if (await exists.get(wo.id, text, at)) { skipped++; continue; }
      if (!dryRun) {
        await ins.run(wo.id, text,
          (cUser >= 0 ? norm(r[cUser]) : '') || 'legacy',
          (cName >= 0 ? norm(r[cName]) : '') || null, at);
      }
      inserted++;
    }
  };
  if (dryRun) await run(); else await tx(run);
  return { inserted, skipped };
}

async function importHistory({ header, body, site, dryRun }) {
  const cPage = findCol(header, (h) => /الصفحة|page/.test(h));
  const cNumber = findCol(header, (h) => /رقم الطلب|request/.test(h));
  const cAction = findCol(header, (h) => /الإجراء|action/.test(h));
  const cDept = findCol(header, (h) => /^القسم$|department/.test(h));
  const cDelivered = findCol(header, (h) => /تم التسليم إلى|delivered/.test(h));
  const cUser = findCol(header, (h) => /اسم المستخدم|username/.test(h));
  const cName = findCol(header, (h) => /اسم المنفذ|^name$/.test(h));
  const cAt = findCol(header, (h) => /التاريخ والوقت|timestamp|date/.test(h));
  const cNote = findCol(header, (h) => /ملاحظات|note/.test(h));
  if (cNumber < 0) throw new Error('ملف السجل لا يحتوي رقم الطلب.');

  const getDate = dateGetter(body.map((r) => r[cAt] || ''));
  const findWo = db.prepare('SELECT id FROM work_orders WHERE wo_number = ? AND site_id = ?');
  const exists = db.prepare('SELECT id FROM wo_history WHERE work_order_id = ? AND action = ? AND created_at = ? LIMIT 1');
  const ins = db.prepare(`INSERT INTO wo_history (work_order_id, action, details, changes, username, name, created_at)
    VALUES (?, ?, ?, NULL, ?, ?, ?)`);
  const updDelivered = db.prepare('UPDATE work_orders SET delivered_at = ?, delivered_to = ? WHERE id = ? AND delivered_at IS NULL');
  const updClosed = db.prepare('UPDATE work_orders SET closed_at = ? WHERE id = ?');
  const now = Date.now();
  let inserted = 0;
  let skipped = 0;

  const run = async () => {
    for (const [i, r] of body.entries()) {
      const number = norm(r[cNumber]);
      const rowSite = siteFromText(cPage >= 0 ? r[cPage] : '') || site;
      if (!number || !rowSite) { skipped++; continue; }
      const wo = await findWo.get(number, rowSite);
      if (!wo) { skipped++; continue; }
      const at = getDate(r[cAt], i) || now;
      const actionRaw = lower(cAction >= 0 ? r[cAction] : '');
      const action = /deliver|تسليم/.test(actionRaw) ? 'delivered'
        : (/clos|إغلاق|اغلاق/.test(actionRaw) ? 'closed' : 'imported');
      if (await exists.get(wo.id, action, at)) { skipped++; continue; }
      const parts = [];
      if (cDept >= 0 && norm(r[cDept])) parts.push(`القسم: ${norm(r[cDept])}`);
      if (cDelivered >= 0 && norm(r[cDelivered])) parts.push(`سُلِّم إلى: ${norm(r[cDelivered])}`);
      if (cNote >= 0 && norm(r[cNote])) parts.push(norm(r[cNote]));
      const details = parts.join(' — ') || 'سجل مستورد من النظام القديم';
      if (!dryRun) {
        await ins.run(wo.id, action, details,
          (cUser >= 0 ? norm(r[cUser]) : '') || 'legacy',
          (cName >= 0 ? norm(r[cName]) : '') || null, at);
        if (action === 'delivered') await updDelivered.run(at, cDelivered >= 0 ? norm(r[cDelivered]) : null, wo.id);
        if (action === 'closed') await updClosed.run(at, wo.id);
      }
      inserted++;
    }
  };
  if (dryRun) await run(); else await tx(run);
  return { inserted, skipped };
}

async function importAudit({ header, body, dryRun }) {
  const cAt = findCol(header, (h) => /التاريخ والوقت|timestamp|date/.test(h));
  const cUser = findCol(header, (h) => /اسم المستخدم|username/.test(h));
  const cAction = findCol(header, (h) => /الإجراء|action/.test(h));
  const cPage = findCol(header, (h) => /الصفحة|page/.test(h));
  const cRequest = findCol(header, (h) => /رقم الطلب|request/.test(h));
  const cDetails = findCol(header, (h) => /التفاصيل|details/.test(h));
  if (cAt < 0 || cAction < 0) throw new Error('ملف سجل التدقيق لا يحتوي التاريخ والإجراء.');

  const getDate = dateGetter(body.map((r) => r[cAt] || ''));
  const exists = db.prepare(`SELECT id FROM audit_log
    WHERE at = ? AND COALESCE(username, '') = ? AND action = ? AND COALESCE(entity_id, '') = ? AND COALESCE(details, '') = ? LIMIT 1`);
  const ins = db.prepare(`INSERT INTO audit_log (at, username, name, action, entity_type, entity_id, details, ip)
    VALUES (?, ?, NULL, ?, ?, ?, ?, NULL)`);
  const now = Date.now();
  let inserted = 0;
  let skipped = 0;

  const run = async () => {
    for (const [i, r] of body.entries()) {
      const at = getDate(r[cAt], i) || now;
      const username = (cUser >= 0 ? norm(r[cUser]) : '') || 'legacy';
      const action = norm(r[cAction]) || 'سجل قديم';
      const page = cPage >= 0 ? norm(r[cPage]) : '';
      const request = cRequest >= 0 ? norm(r[cRequest]) : '';
      const details = cDetails >= 0 ? norm(r[cDetails]) : '';
      const entityType = request ? 'work_order' : (siteFromText(page) ? 'site' : 'legacy');
      const entityId = request || page || null;
      if (await exists.get(at, username, action, entityId || '', details || '')) { skipped++; continue; }
      if (!dryRun) await ins.run(at, username, action, entityType, entityId, details || null);
      inserted++;
    }
  };
  if (dryRun) await run(); else await tx(run);
  return { inserted, skipped };
}

async function importArchive({ header, body, source, dryRun }) {
  if (!source) throw new Error('اسم مصدر الأرشيف مطلوب.');
  const ins = db.prepare('INSERT OR IGNORE INTO legacy_archive (source, row_no, data, imported_at) VALUES (?, ?, ?, ?)');
  const now = Date.now();
  let inserted = 0;
  let skipped = 0;

  const run = async () => {
    for (const [i, r] of body.entries()) {
      const obj = {};
      header.forEach((h, idx) => { if (norm(h)) obj[norm(h)] = r[idx] == null ? '' : r[idx]; });
      if (!Object.keys(obj).length) { skipped++; continue; }
      if (!dryRun) {
        const info = await ins.run(source.slice(0, 200), i + 1, JSON.stringify(obj), now);
        if (info.changes > 0) inserted++; else skipped++;
      } else inserted++;
    }
  };
  if (dryRun) await run(); else await tx(run);
  return { inserted, skipped };
}

/**
 * استيراد CSV قديم.
 * @param {object} opts { csvText, type, site, source, dryRun }
 */
async function importCsv({ csvText, type, site, source, dryRun }) {
  if (!TYPES.has(type)) throw new Error('نوع الاستيراد غير صحيح.');
  let siteId = null;
  if (site) {
    siteId = siteFromText(site);
    if (!siteId) throw new Error('الموقع يجب أن يكون Eye أو Dhahran.');
  }

  const rows = parseCsv(csvText);
  if (!rows.length) throw new Error('الملف فارغ.');
  const header = rows[0].map((h) => String(h));
  const body = rows.slice(1);
  if (!body.length) throw new Error('لا توجد صفوف بيانات في الملف.');

  const needsSite = ['orders', 'english'].includes(type);
  if (needsSite && !siteId) throw new Error('حدد الموقع (Eye أو Dhahran) لأوامر العمل.');

  const base = { type, site: siteId, source: source || null, total: body.length, dryRun: !!dryRun };
  let result;
  switch (type) {
    case 'orders': result = await importOrders({ header, body, site: siteId, dryRun }); break;
    case 'english': result = await importEnglish({ header, body, site: siteId, dryRun }); break;
    case 'users': result = await importUsers({ header, body, dryRun }); break;
    case 'notes': result = await importNotes({ header, body, site: siteId, dryRun }); break;
    case 'history': result = await importHistory({ header, body, site: siteId, dryRun }); break;
    case 'audit': result = await importAudit({ header, body, dryRun }); break;
    case 'archive': result = await importArchive({ header, body, source, dryRun }); break;
    default: throw new Error('نوع الاستيراد غير صحيح.');
  }
  return { ...base, ...result };
}

module.exports = { importCsv, parseCsv, detectType, mapLegacyStatus, TYPES };
