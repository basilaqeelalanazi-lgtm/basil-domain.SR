'use strict';

/**
 * توليد بيانات ضخمة في قاعدة مستقلة (افتراضياً data-perf) وقياس زمن واجهات API الحقيقية.
 * الاستخدام:
 *   npm run seed:perf                 # 30,000 أمر مغلق + 2,000 نشط
 *   PERF_CLOSED=50000 PERF_ACTIVE=3000 npm run seed:perf
 * لا يلمس قاعدة data/ الإنتاجية إطلاقاً.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_DIR = path.join(ROOT, 'data-perf');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : DEFAULT_DIR;
const CLOSED = Number(process.env.PERF_CLOSED || 30000);
const ACTIVE = Number(process.env.PERF_ACTIVE || 2000);
const PORT = Number(process.env.PERF_PORT || 3222);
const BASE = `http://127.0.0.1:${PORT}`;

if (DATA_DIR === DEFAULT_DIR && fs.existsSync(DATA_DIR)) {
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
}
fs.mkdirSync(DATA_DIR, { recursive: true });
process.env.DATA_DIR = DATA_DIR;

const { db, tx } = require('../db');
const { seed } = require('../db/seed');



const CONTRACTORS = 12;
const CONTRACTS = 12;
const DEPARTMENTS = [
  'كهربائي - Electrical', 'مكانيكا - Mechanical', 'تكييف - AC', 'الكترونيات - Electronics',
  'سباك - Plumping', 'نجار - Carpenty', 'دهان - Painting', 'بناء - Masonry',
  'لحام - Welding', 'اجهزة منزلية - Home Appliances', 'اخرى - Others',
];
const DESCRIPTIONS = [
  'تسرب مياه من المغسلة في دورة المياه الرئيسية',
  'عطل في وحدة التكييف المركزي بالدور الثاني',
  'انقطاع الكهرباء عن غرفة السيرفرات',
  'صيانة دورية لمولدات الاحتياطي',
  'باب غرفة الأرشيف مكسور ويحتاج إصلاحاً',
  'إضاءة الممر الرئيسي لا تعمل',
  'تسريب في شبكة المياه أسفل الحوض',
  'صوت غريب من مضخة المياه الرئيسية',
];
const ACTIVE_STATUSES = ['open', 'in_progress', 'waiting_parts', 'waiting_contractor'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const SITES = ['Eye', 'Dhahran'];

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function dayKey(ms) { return new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 10); }

const now = Date.now();
let t0 = Date.now();

async function seedData() {
 await tx(async () => {
  const insC = db.prepare(`INSERT INTO contractors (name, company, phone, specialty, status, created_at, updated_at, created_by, updated_by)
    VALUES (?, ?, ?, ?, 'active', ?, ?, 'perf', 'perf')`);
  const conIds = [];
  for (let i = 1; i <= CONTRACTORS; i++) {
    conIds.push(Number((await insC.run(`مقاول الأداء ${i}`, `شركة الصيانة المتكاملة ${i}`, `0500000${String(i).padStart(3, '0')}`, pick(DEPARTMENTS), now - 600 * 86400000, now)).lastInsertRowid));
  }

  const insK = db.prepare(`INSERT INTO contracts (contractor_id, number, title, start_date, end_date, value, scope, status, created_at, updated_at, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 'perf', 'perf')`);
  const conIdsContracts = [];
  for (let i = 1; i <= CONTRACTS; i++) {
    const start = now - (400 - i * 10) * 86400000;
    conIdsContracts.push(Number((await insK.run(
      conIds[i % conIds.length], `PC-2026-${String(i).padStart(3, '0')}`, `عقد صيانة تجريبي رقم ${i}`,
      dayKey(start), dayKey(start + 365 * 86400000), 50000 + i * 7500,
      'صيانة شاملة دورية حسب الجدول المعتمد', now - 400 * 86400000, now)).lastInsertRowid));
  }

  const insW = db.prepare(`
    INSERT INTO work_orders (wo_number, site_id, department, location, office, description, status, priority,
      contractor_id, contract_id, created_at, updated_at, due_date, delivered_at, closed_at, archived, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'perf', 'perf')`);

  const spanMs = 540 * 86400000;
  for (let i = 0; i < CLOSED; i++) {
    const site = pick(SITES);
    const created = now - Math.floor(Math.random() * spanMs);
    const closed = created + Math.floor(Math.random() * 8 * 86400000) + 3600000;
    const hasContractor = Math.random() < 0.35;
    await insW.run(
      `P${site === 'Eye' ? 'E' : 'D'}-${100000 + i}`, site, pick(DEPARTMENTS),
      `مبنى ${String.fromCharCode(65 + (i % 5))}`, `الدور ${1 + (i % 4)}`,
      DESCRIPTIONS[i % DESCRIPTIONS.length], 'closed', pick(PRIORITIES),
      hasContractor ? conIds[i % conIds.length] : null,
      hasContractor ? conIdsContracts[i % conIdsContracts.length] : null,
      created, closed, dayKey(created + 5 * 86400000),
      closed - 3600000, Math.min(closed, now),
    );
  }

  for (let i = 0; i < ACTIVE; i++) {
    const site = pick(SITES);
    const created = now - Math.floor(Math.random() * 60 * 86400000);
    const hasContractor = Math.random() < 0.5;
    await insW.run(
      `A${site === 'Eye' ? 'E' : 'D'}-${200000 + i}`, site, pick(DEPARTMENTS),
      `مبنى ${String.fromCharCode(65 + (i % 5))}`, `الدور ${1 + (i % 4)}`,
      DESCRIPTIONS[i % DESCRIPTIONS.length], pick(ACTIVE_STATUSES), pick(PRIORITIES),
      hasContractor ? conIds[i % conIds.length] : null,
      hasContractor ? conIdsContracts[i % conIdsContracts.length] : null,
      created, created, dayKey(created + 7 * 86400000), null, null,
    );
  }

  const insV = db.prepare(`INSERT INTO visits (contractor_id, work_order_id, site_id, visit_date, visit_time, representatives, location, work_done, notes, status, created_at, updated_at, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'perf', 'perf')`);
  const activeIds = await db.prepare("SELECT id, site_id FROM work_orders WHERE status <> 'closed' LIMIT 2000").all();
  for (let i = 0; activeIds.length && i < 2500; i++) {
    const wo = activeIds[i % activeIds.length];
    const vdate = now - Math.floor(Math.random() * 300 * 86400000);
    await insV.run(conIds[i % conIds.length], wo.id, wo.site_id, dayKey(vdate), `${String(8 + (i % 9)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`,
      `فني ${i % 20}`, `مبنى ${String.fromCharCode(65 + (i % 5))}`, pick(DESCRIPTIONS), null,
      pick(['pending', 'completed', 'completed', 'cancelled']), vdate, vdate);
  }
});
}


/* ---------------- قياس API الحقيقي ---------------- */
function startServer() {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, DATA_DIR, PORT: String(PORT), HOST: '127.0.0.1', NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (b) => { log += b.toString(); });
  child.stderr.on('data', (b) => { log += b.toString(); });
  child.getLog = () => log;
  return child;
}

async function waitUp(child) {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error('server exited:\n' + child.getLog());
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch (_) { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server timeout:\n' + child.getLog());
}

async function measure(cookie, label, pathname) {
  const t = Date.now();
  const res = await fetch(BASE + pathname, { headers: { Cookie: cookie, Accept: 'application/json' } });
  const ms = Date.now() - t;
  let count = '';
  try {
    const d = await res.json();
    if (Array.isArray(d.items)) count = `${d.items.length} rows / total ${d.total ?? ''}`;
  } catch (_) { /* ignore */ }
  console.log(`  ${String(ms).padStart(5)} ms  ${label.padEnd(38)} ${res.status} ${count}`);
  return ms;
}

(async () => {
  const { close, init } = require('../db');
  const { seed } = require('../db/seed');
  await init();
  await seed({ quiet: true });
  await seedData();
  console.log(`[perf] seeded ${CLOSED} closed + ${ACTIVE} active orders, ${CONTRACTORS} contractors, ${CONTRACTS} contracts in ${Date.now() - t0}ms`);
  console.log(`[perf] data dir: ${DATA_DIR}`);
  await close();
  const child = startServer();
  try {
    await waitUp(child);
    const loginRes = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-csrf': '1' },
      body: JSON.stringify({ username: 'admin', password: 'Admin@12345', remember: false }),
    });
    if (!loginRes.ok) throw new Error('login failed: ' + loginRes.status);
    const cookie = (loginRes.headers.getSetCookie()[0] || '').split(';')[0];

    const sampleClosed = await (await fetch(`${BASE}/api/work-orders?status=closed&size=1`, { headers: { Cookie: cookie } })).json();
    const closedId = sampleClosed.items[0].id;
    const closedNumber = sampleClosed.items[0].wo_number;

    console.log('\n[perf] API timings (cold server, first request includes cache fill):');
    const timings = {};
    timings.active = await measure(cookie, 'Active work orders (25)', '/api/work-orders?status=active&size=25');
    timings.closed1 = await measure(cookie, 'Closed orders page 1', '/api/work-orders?status=closed&size=25&page=1');
    timings.closedDeep = await measure(cookie, 'Closed orders deep page 600', '/api/work-orders?status=closed&size=25&page=600');
    timings.search = await measure(cookie, 'Closed search "تسرب"', '/api/work-orders?status=closed&size=25&q=' + encodeURIComponent('تسرب'));
    timings.number = await measure(cookie, `Number search "${closedNumber}"`, '/api/work-orders?status=closed&q=' + encodeURIComponent(closedNumber));
    timings.detail = await measure(cookie, 'Closed order detail + history', `/api/work-orders/${closedId}`);
    timings.dashboard = await measure(cookie, 'Dashboard aggregates', '/api/dashboard?days=30');
    timings.visits = await measure(cookie, 'Visits list', '/api/visits?size=25');
    timings.contractors = await measure(cookie, 'Contractors list', '/api/contractors?size=25');
    timings.lookups = await measure(cookie, 'Lookups (cached)', '/api/lookups');

    console.log('\n[perf] second call (warm cache):');
    await measure(cookie, 'Closed orders page 1 (warm)', '/api/work-orders?status=closed&size=25&page=1');
    await measure(cookie, 'Dashboard (warm)', '/api/dashboard?days=30');

    const worst = Math.max(...Object.values(timings));
    console.log(`\n[perf] worst measured API: ${worst} ms`);
    console.log(worst < 800 ? '[perf] RESULT: PASS (all endpoints < 800ms with 30k closed orders)' : '[perf] RESULT: review slow endpoints above');
  } finally {
    child.kill();
    setTimeout(() => process.exit(0), 300);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
