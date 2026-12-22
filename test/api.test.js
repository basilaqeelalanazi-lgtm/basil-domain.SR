'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3211;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(__dirname, '..');

let child;
let tmpDir;
let serverLog = '';
let adminCookie = '';

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const first = raw[0] || '';
  return first.split(';')[0];
}

async function req(pathname, { method = 'GET', body, cookie = adminCookie, raw = false } = {}) {
  const headers = { Accept: 'application/json', 'x-csrf': '1' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(BASE + pathname, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw) return res;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
  return { status: res.status, data, headers: res.headers };
}

async function login(username, password) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-csrf': '1' },
    body: JSON.stringify({ username, password, remember: false }),
  });
  const data = await res.json();
  return { status: res.status, data, cookie: cookieFrom(res) };
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${serverLog}`);
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch (_) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server did not start:\n${serverLog}`);
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sraco-test-'));
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, DATA_DIR: tmpDir, PORT: String(PORT), HOST: '127.0.0.1', NODE_ENV: 'test', GOOGLE_DRIVE_HR_MASTER_FOLDER_ID: 'test-hr-master-folder' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (b) => { serverLog += b.toString(); });
  child.stderr.on('data', (b) => { serverLog += b.toString(); });
  await waitForServer();

  const res = await login('admin', 'Admin@12345');
  assert.equal(res.status, 200);
  adminCookie = res.cookie;
  assert.match(adminCookie, /^sraco_sid=/);
  assert.equal(res.data.user.role, 'admin');
  assert.equal(res.data.permissions.canManageUsers, true);
});

after(() => {
  if (child && child.exitCode === null) child.kill();
  if (tmpDir) {
    setTimeout(() => {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* windows lock */ }
    }, 300);
  }
});

test('rejects bad credentials and unauthenticated access', async () => {
  const bad = await login('admin', 'wrong-password');
  assert.equal(bad.status, 401);

  const anon = await req('/api/work-orders', { cookie: '' });
  assert.equal(anon.status, 401);

  const me = await req('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, 'admin');
  assert.ok(Array.isArray(me.data.meta.statuses) && me.data.meta.statuses.length === 4);
});

test('creates contractor, contract, work order and links them', async () => {
  const con = await req('/api/contractors', {
    method: 'POST',
    body: {
      name: 'مقاول اختبار', company: 'شركة الاختبار', contactPerson: 'محمد المسؤول',
      phone: '0500000000', specialty: 'كهرباء', status: 'active',
      crNumber: '1010101010', taxNumber: '300000000000003',
      serviceSites: ['Eye', 'Dhahran'],
    },
  });
  assert.equal(con.status, 200);
  const contractorId = con.data.contractor.id;
  assert.equal(con.data.contractor.contact_person, 'محمد المسؤول');
  assert.equal(con.data.contractor.cr_number, '1010101010');
  assert.equal(con.data.contractor.service_sites, ',Eye,Dhahran,');

  const ct = await req('/api/contracts', {
    method: 'POST',
    body: {
      contractorId,
      number: 'T-2026-001',
      title: 'عقد اختبار',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      value: 1000,
      status: 'active',
    },
  });
  assert.equal(ct.status, 200);
  const contractId = ct.data.contract.id;

  const wo = await req('/api/work-orders', {
    method: 'POST',
    body: {
      siteId: 'Eye',
      woNumber: 'T-1001',
      department: 'كهربائي - Electrical',
      priority: 'high',
      status: 'in_progress',
      contractorId,
      contractId,
      description: 'عطل كهربائي تجريبي في المبنى',
      dueDate: '2026-12-20',
    },
  });
  assert.equal(wo.status, 200);
  assert.equal(wo.data.order.wo_number, 'T-1001');
  assert.equal(wo.data.order.contractor_id, contractorId);
  const woId = wo.data.order.id;

  const detail = await req(`/api/work-orders/${woId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.contractor.name, 'مقاول اختبار');
  assert.equal(detail.data.contract.number, 'T-2026-001');
  assert.deepEqual(detail.data.visits, []);

  const search = await req('/api/work-orders?status=all&q=' + encodeURIComponent('عطل كهربائي'));
  assert.equal(search.status, 200);
  assert.ok(search.data.items.some((r) => r.wo_number === 'T-1001'));

  const numberSearch = await req('/api/work-orders?status=all&q=T-1001');
  assert.ok(numberSearch.data.items.some((r) => r.id === woId));

  const statusRes = await req(`/api/work-orders/${woId}/status`, { method: 'POST', body: { status: 'waiting_parts' } });
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.data.changed, true);

  const note = await req(`/api/work-orders/${woId}/notes`, { method: 'POST', body: { text: 'ملاحظة متابعة' } });
  assert.equal(note.status, 200);

  const afterNote = await req(`/api/work-orders/${woId}`);
  assert.equal(afterNote.data.notes.length, 1);
  assert.equal(afterNote.data.order.status, 'waiting_parts');

  // لا يمكن حذف عقد مرتبط بأوامر عمل
  const delContract = await req(`/api/contracts/${contractId}`, { method: 'DELETE' });
  assert.equal(delContract.status, 409);

  globalThis.__testIds = { contractorId, contractId, woId };
});

test('creates a linked visit and serves its detail', async () => {
  const { contractorId, contractId, woId } = globalThis.__testIds;
  const res = await req('/api/visits', {
    method: 'POST',
    body: {
      contractorId,
      workOrderId: woId,
      contractId,
      visitDate: '2026-12-08',
      visitTime: '09:30',
      representatives: 'فني أول',
      location: 'مبنى A',
      workDone: 'فحص وإصلاح',
      notes: 'تمت المعالجة',
      status: 'completed',
    },
  });
  assert.equal(res.status, 200);
  const visitId = res.data.visit.id;
  assert.equal(res.data.visit.contract_id, contractId);
  assert.equal(res.data.visit.contract_number, 'T-2026-001');

  const detail = await req(`/api/visits/${visitId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.visit.work_order_id, woId);
  assert.equal(detail.data.visit.contract_number, 'T-2026-001');
  assert.equal(detail.data.order.wo_number, 'T-1001');
  assert.equal(detail.data.contractor.id, contractorId);

  const byContract = await req(`/api/visits?contractId=${contractId}`);
  assert.ok(byContract.data.items.some((v) => v.id === visitId));
  assert.ok(byContract.data.counts.completed >= 1);
  assert.equal(byContract.data.counts.postponed, 0);

  const woDetail = await req(`/api/work-orders/${woId}`);
  assert.ok(woDetail.data.visits.some((v) => v.id === visitId));

  const list = await req('/api/visits?status=completed');
  assert.ok(list.data.items.some((v) => v.id === visitId));

  const upcoming = await req('/api/visits', {
    method: 'POST',
    body: { contractorId, visitDate: '2099-01-01', visitTime: '08:00', notes: 'موعد قادم', status: 'pending' },
  });
  assert.equal(upcoming.status, 200);

  const inProgress = await req('/api/visits', {
    method: 'POST',
    body: { contractorId, visitDate: '2026-12-14', status: 'in_progress' },
  });
  assert.equal(inProgress.status, 200);
  assert.equal(inProgress.data.visit.status, 'in_progress');

  const postponed = await req('/api/visits', {
    method: 'POST',
    body: { contractorId, visitDate: '2026-12-15', status: 'postponed' },
  });
  assert.equal(postponed.status, 200);
  assert.equal(postponed.data.visit.status, 'postponed');

  const statusCounts = await req('/api/visits');
  assert.ok(statusCounts.data.counts.in_progress >= 1);
  assert.ok(statusCounts.data.counts.postponed >= 1);
  const schedule = await req('/api/visits/schedule');
  assert.equal(schedule.status, 200);
  assert.ok(schedule.data.items.some((v) => v.id === upcoming.data.visit.id));
  assert.ok(schedule.data.counts.total >= 1);

  // زيارة واحدة تشمل الموقعين
  const multi = await req('/api/visits', {
    method: 'POST',
    body: {
      contractorId,
      siteIds: ['Eye', 'Dhahran'],
      visitDate: '2026-12-11',
      workDone: 'زيارة للموقعين',
      status: 'pending',
    },
  });
  assert.equal(multi.status, 200);
  assert.equal(multi.data.visit.site_ids, ',Eye,Dhahran,');
  const multiId = multi.data.visit.id;

  for (const site of ['Eye', 'Dhahran']) {
    const filtered = await req(`/api/visits?site=${site}`);
    assert.ok(filtered.data.items.some((v) => v.id === multiId), `زيارة الموقعين تظهر في فلتر ${site}`);
  }

  const narrowed = await req(`/api/visits/${multiId}`, { method: 'PATCH', body: { siteIds: ['Dhahran'] } });
  assert.equal(narrowed.status, 200);
  assert.equal(narrowed.data.visit.site_ids, ',Dhahran,');
  const eyeOnly = await req('/api/visits?site=Eye');
  assert.ok(!eyeOnly.data.items.some((v) => v.id === multiId));
  const dhahranOnly = await req('/api/visits?site=Dhahran');
  assert.ok(dhahranOnly.data.items.some((v) => v.id === multiId));

  const badSite = await req('/api/visits', {
    method: 'POST',
    body: { contractorId, siteIds: ['Mars'], visitDate: '2026-12-12', status: 'pending' },
  });
  assert.equal(badSite.status, 400);

  globalThis.__testIds.visitId = visitId;
});

test('adds a site from settings and uses it across modules', async () => {
  const created = await req('/api/sites', {
    method: 'POST',
    body: { code: 'Riyadh', nameAr: 'مقر الرياض', nameEn: 'Riyadh Office' },
  });
  assert.equal(created.status, 200);
  assert.ok(created.data.sites.some((s) => s.id === 'Riyadh' && s.nameAr === 'مقر الرياض'));

  const dup = await req('/api/sites', { method: 'POST', body: { code: 'Riyadh', nameAr: 'مكرر' } });
  assert.equal(dup.status, 409);

  const { contractorId } = globalThis.__testIds;
  const visit = await req('/api/visits', {
    method: 'POST',
    body: { contractorId, siteIds: ['Riyadh'], visitDate: '2026-12-16', status: 'pending' },
  });
  assert.equal(visit.status, 200);
  assert.equal(visit.data.visit.site_id, 'Riyadh');

  const wo = await req('/api/work-orders', {
    method: 'POST',
    body: {
      siteId: 'Riyadh',
      woNumber: 'T-3003',
      description: 'اختبار موقع جديد',
      department: 'كهربائي - Electrical',
    },
  });
  assert.equal(wo.status, 200);
  assert.equal(wo.data.order.site_id, 'Riyadh');

  const me = await req('/api/auth/me');
  assert.ok(me.data.meta.sites.some((s) => s.id === 'Riyadh'));
});

test('manages recurring contractor visit plans', async () => {
  const { contractorId } = globalThis.__testIds;

  const created = await req('/api/visits/plans', {
    method: 'POST',
    body: { contractorId, intervalMonths: 3, startDate: '2026-01-01', visitTime: '09:00', title: 'صيانة دورية' },
  });
  assert.equal(created.status, 200);
  const planId = created.data.id;

  const list = await req('/api/visits/plans?months=12');
  assert.equal(list.status, 200);
  const plan = list.data.plans.find((p) => p.id === planId);
  assert.ok(plan, 'plan should be listed');
  assert.equal(plan.contractor_name, 'مقاول اختبار');
  assert.equal(plan.interval_months, 3);
  assert.equal(plan.active, 1);
  assert.match(plan.next, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(plan.next >= list.data.today);
  assert.ok(plan.occurrences.length >= 1);
  assert.ok(plan.occurrences.every((d) => d >= list.data.today && d <= list.data.end));
  for (let i = 1; i < plan.occurrences.length; i++) {
    const prev = Date.parse(plan.occurrences[i - 1] + 'T00:00:00Z');
    const cur = Date.parse(plan.occurrences[i] + 'T00:00:00Z');
    const months = Math.round((cur - prev) / (30.44 * 86400000));
    assert.ok(months >= 2 && months <= 4, `expected ~3-month spacing, got ${months}`);
  }

  const bad = await req('/api/visits/plans', {
    method: 'POST',
    body: { contractorId, intervalMonths: 0, startDate: '2026-01-01' },
  });
  assert.equal(bad.status, 400);

  const patched = await req(`/api/visits/plans/${planId}`, { method: 'PATCH', body: { intervalMonths: 2, active: false } });
  assert.equal(patched.status, 200);
  const after = await req('/api/visits/plans');
  const edited = after.data.plans.find((p) => p.id === planId);
  assert.equal(edited.interval_months, 2);
  assert.equal(edited.active, 0);

  // تعديل موعد زيارة واحدة فقط دون تغيير التكرار
  assert.ok(edited.next_due, 'plan should expose the original due date');
  assert.equal(edited.next_overridden, false);
  const shiftedDate = new Date(Date.parse(edited.next_due + 'T00:00:00Z') + 5 * 86400000).toISOString().slice(0, 10);
  const ov = await req(`/api/visits/plans/${planId}/overrides`, {
    method: 'POST',
    body: { dueDate: edited.next_due, visitDate: shiftedDate, visitTime: '11:15' },
  });
  assert.equal(ov.status, 200);
  const withOv = await req('/api/visits/plans');
  const shifted = withOv.data.plans.find((p) => p.id === planId);
  assert.equal(shifted.next, shiftedDate);
  assert.equal(shifted.next_due, edited.next_due);
  assert.equal(shifted.next_overridden, true);
  assert.equal(shifted.next_time, '11:15');

  const badOv = await req(`/api/visits/plans/${planId}/overrides`, {
    method: 'POST',
    body: { dueDate: '2030-05-05', visitDate: '2030-05-07' },
  });
  assert.equal(badOv.status, 400);

  const reset = await req(`/api/visits/plans/${planId}/overrides?dueDate=${encodeURIComponent(edited.next_due)}`, { method: 'DELETE' });
  assert.equal(reset.status, 200);
  const restored = await req('/api/visits/plans');
  const back = restored.data.plans.find((p) => p.id === planId);
  assert.equal(back.next, edited.next_due);
  assert.equal(back.next_overridden, false);

  const del = await req(`/api/visits/plans/${planId}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  const gone = await req('/api/visits/plans');
  assert.ok(!gone.data.plans.some((p) => p.id === planId));
});

test('accepts document uploads larger than 20 MB before storage validation', async () => {
  const { visitId } = globalThis.__testIds;
  const fd = new FormData();
  fd.append('entityType', 'visit');
  fd.append('entityId', String(visitId));
  fd.append('files', new Blob([Buffer.alloc(21 * 1024 * 1024, 1)], { type: 'application/pdf' }), 'large-document.pdf');

  const res = await fetch(`${BASE}/api/attachments`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: adminCookie },
    body: fd,
  });
  assert.equal(res.status, 503);
  const data = await res.json();
  assert.equal(data.error.code, 'drive_not_configured');
});

test('rejects attachment upload when Google Drive is not configured', async () => {
  const { visitId } = globalThis.__testIds;
  const fd = new FormData();
  fd.append('entityType', 'visit');
  fd.append('entityId', String(visitId));
  fd.append('files', new Blob([Buffer.from('hello attachment')], { type: 'text/plain' }), 'report.txt');

  const res = await fetch(`${BASE}/api/attachments`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: adminCookie },
    body: fd,
  });
  assert.equal(res.status, 503);
  const data = await res.json();
  assert.equal(data.error.code, 'drive_not_configured');
});

test('serves and deletes a legacy database-backed attachment', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const { visitId } = globalThis.__testIds;
  const legacyDb = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    const info = legacyDb.prepare(`
      INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data)
      VALUES ('visit', ?, 'legacy.txt', 'legacy.txt', 'text/plain', 15, 'admin', ?, ?)
    `).run(visitId, Date.now(), Buffer.from('hello attachment'));
    const attId = Number(info.lastInsertRowid);

    const download = await req(`/api/attachments/${attId}`, { raw: true });
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /attachment/);
    assert.equal(await download.text(), 'hello attachment');

    const visitDetail = await req(`/api/visits/${visitId}`);
    assert.equal(visitDetail.data.attachments.length, 1);

    const pdfInfo = legacyDb.prepare(`
      INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data)
      VALUES ('visit', ?, 'report.pdf', 'report.pdf', 'application/pdf', 4, 'admin', ?, ?)
    `).run(visitId, Date.now(), Buffer.from('%PDF'));
    const pdfId = Number(pdfInfo.lastInsertRowid);

    const inlinePdf = await req(`/api/attachments/${pdfId}?inline=1`, { raw: true });
    assert.equal(inlinePdf.status, 200);
    assert.match(inlinePdf.headers.get('content-disposition'), /inline/);
    assert.equal(inlinePdf.headers.get('content-type'), 'application/pdf');

    const asDownload = await req(`/api/attachments/${pdfId}`, { raw: true });
    assert.match(asDownload.headers.get('content-disposition'), /attachment/);

    const del = await req(`/api/attachments/${attId}`, { method: 'DELETE' });
    assert.equal(del.status, 200);

    const gone = await req(`/api/attachments/${attId}`);
    assert.equal(gone.status, 404);
  } finally {
    legacyDb.close();
  }
});

test('enforces role and site permissions on the server', async () => {
  const created = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'staff.test',
      name: 'موظف اختبار',
      role: 'staff',
      password: 'Editor@12345',
      allowedSites: ['Eye'],
      canCreateWo: true,
      canCloseWo: true,
      showDashboard: false,
      showContractors: false,
      showAdmin: false,
    },
  });
  assert.equal(created.status, 200);

  const staff = await login('staff.test', 'Editor@12345');
  assert.equal(staff.status, 200);
  assert.equal(staff.data.permissions.canManageUsers, false);
  assert.equal(staff.data.permissions.canDeleteWo, false);
  assert.equal(staff.data.permissions.canCreateWo, true);
  assert.equal(staff.data.permissions.canEditWo, true);
  assert.equal(staff.data.permissions.canCloseWo, true);
  assert.equal(staff.data.permissions.canDeliver, true);
  assert.equal(staff.data.permissions.showDashboard, false);
  assert.equal(staff.data.permissions.showContractors, false);
  assert.equal(staff.data.permissions.showAdmin, false);
  assert.equal(staff.data.permissions.attachLimit, 4);

  for (const path of ['/api/users', '/api/activity', '/api/dashboard', '/api/contractors', '/api/contracts', '/api/visits', '/api/reports/daily']) {
    const res = await req(path, { cookie: staff.cookie });
    assert.equal(res.status, 403, `${path} should be forbidden when its section is hidden`);
  }

  const dhahran = await req('/api/work-orders', {
    method: 'POST',
    cookie: staff.cookie,
    body: { siteId: 'Dhahran', woNumber: 'E-2001', department: 'تكييف - AC', description: 'محاولة خارج الصلاحية' },
  });
  assert.equal(dhahran.status, 403);

  const eye = await req('/api/work-orders', {
    method: 'POST',
    cookie: staff.cookie,
    body: { siteId: 'Eye', woNumber: 'E-1001', department: 'تكييف - AC', description: 'أمر مسموح للموظف' },
  });
  assert.equal(eye.status, 200);
  globalThis.__testIds.staffWoId = eye.data.order.id;

  const editAllowed = await req(`/api/work-orders/${eye.data.order.id}`, {
    method: 'PATCH',
    cookie: staff.cookie,
    body: { description: 'تعديل مسموح للموظف' },
  });
  assert.equal(editAllowed.status, 200);

  const deleteAttempt = await req(`/api/work-orders/${eye.data.order.id}`, { method: 'DELETE', cookie: staff.cookie });
  assert.equal(deleteAttempt.status, 403);
});

test('staff closing/reopening follows canCloseWo and visibility flags update live', async () => {
  const created = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'staff.close',
      name: 'موظف إغلاق',
      role: 'staff',
      password: 'Close@12345',
      allowedSites: ['Eye'],
      canCreateWo: true,
      canCloseWo: false,
      canEditWo: true,
      canDeliverWo: false,
      showDashboard: true,
      showContractors: false,
      showAdmin: false,
    },
  });
  assert.equal(created.status, 200);
  const userId = created.data.id;

  let user = await login('staff.close', 'Close@12345');
  assert.equal(user.status, 200);
  assert.equal(user.data.permissions.canCloseWo, false);
  assert.equal(user.data.permissions.canReopenWo, true);
  assert.equal(user.data.permissions.canDeliver, false);
  assert.equal(user.data.permissions.showDashboard, true);
  assert.equal(user.data.permissions.showContractors, false);

  assert.equal((await req('/api/dashboard', { cookie: user.cookie })).status, 200);
  for (const path of ['/api/contractors', '/api/contracts', '/api/visits', '/api/reports/daily', '/api/activity']) {
    assert.equal((await req(path, { cookie: user.cookie })).status, 403, `${path} should be hidden`);
  }

  const wo = await req('/api/work-orders', {
    method: 'POST',
    cookie: user.cookie,
    body: { siteId: 'Eye', woNumber: 'SC-1001', department: 'تكييف - AC', description: 'أمر موظف' },
  });
  assert.equal(wo.status, 200);
  const woId = wo.data.order.id;

  const closeDenied = await req(`/api/work-orders/${woId}/status`, { method: 'POST', cookie: user.cookie, body: { status: 'closed' } });
  assert.equal(closeDenied.status, 403);

  const deliverDenied = await req(`/api/work-orders/${woId}/deliver`, { method: 'POST', cookie: user.cookie, body: { deliveredTo: 'المستلم' } });
  assert.equal(deliverDenied.status, 403);

  const createClosed = await req('/api/work-orders', {
    method: 'POST',
    cookie: user.cookie,
    body: { siteId: 'Eye', woNumber: 'SC-1002', department: 'تكييف - AC', description: 'إغلاق عند الإنشاء', status: 'closed' },
  });
  assert.equal(createClosed.status, 403);

  const adminClosed = await req('/api/work-orders', {
    method: 'POST',
    body: { siteId: 'Eye', woNumber: 'SC-1003', department: 'تكييف - AC', description: 'مغلق إدارياً', status: 'closed' },
  });
  assert.equal(adminClosed.status, 200);
  // إعادة الفتح مرتبطة بصلاحية التعديل، لا بصلاحية الإغلاق
  const reopenAllowed = await req(`/api/work-orders/${adminClosed.data.order.id}/status`, { method: 'POST', cookie: user.cookie, body: { status: 'in_progress' } });
  assert.equal(reopenAllowed.status, 200);

  const patched = await req(`/api/users/${userId}`, {
    method: 'PATCH',
    body: { canCloseWo: true, canEditWo: false, canDeliverWo: true, showDashboard: false, showContractors: true },
  });
  assert.equal(patched.status, 200);

  user = await login('staff.close', 'Close@12345');
  assert.equal(user.data.permissions.canCloseWo, true);
  assert.equal(user.data.permissions.canReopenWo, false);
  assert.equal(user.data.permissions.canDeliver, true);
  assert.equal(user.data.permissions.showDashboard, false);
  assert.equal(user.data.permissions.showContractors, true);

  assert.equal((await req('/api/dashboard', { cookie: user.cookie })).status, 403);
  assert.equal((await req('/api/contractors', { cookie: user.cookie })).status, 200);
  assert.equal((await req('/api/contracts', { cookie: user.cookie })).status, 200);
  assert.equal((await req('/api/visits', { cookie: user.cookie })).status, 200);
  assert.equal((await req('/api/reports/daily', { cookie: user.cookie })).status, 403);

  const closeOk = await req(`/api/work-orders/${woId}/status`, { method: 'POST', cookie: user.cookie, body: { status: 'closed' } });
  assert.equal(closeOk.status, 200);
  const editDenied = await req(`/api/work-orders/${woId}`, { method: 'PATCH', cookie: user.cookie, body: { description: 'تعديل ممنوع' } });
  assert.equal(editDenied.status, 403);
  const reopenDenied = await req(`/api/work-orders/${woId}/status`, { method: 'POST', cookie: user.cookie, body: { status: 'in_progress' } });
  assert.equal(reopenDenied.status, 403);
  const deliverOk = await req(`/api/work-orders/${adminClosed.data.order.id}/deliver`, { method: 'POST', cookie: user.cookie, body: { deliveredTo: 'المستلم' } });
  assert.equal(deliverOk.status, 200);

  for (const role of ['editor', 'eye_follow_up', 'dhahran_follow_up', 'viewer', 'wo_viewer']) {
    const bad = await req('/api/users', {
      method: 'POST',
      body: { username: 'bad.' + role, name: 'دور قديم', role, password: 'OldRole@12345', allowedSites: ['Eye'] },
    });
    assert.equal(bad.status, 400, `old role ${role} must be rejected`);
  }
  const badPatch = await req(`/api/users/${userId}`, { method: 'PATCH', body: { role: 'editor' } });
  assert.equal(badPatch.status, 400);
});

test('work-orders-only technician reaches only the work-order endpoints', async () => {
  const created = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'wo.viewer',
      name: 'فني أوامر العمل',
      role: 'technician',
      password: 'Viewer@12345',
      allowedSites: ['Eye', 'Dhahran'],
    },
  });
  assert.equal(created.status, 200);

  const viewer = await login('wo.viewer', 'Viewer@12345');
  assert.equal(viewer.status, 200);
  assert.equal(viewer.data.permissions.woOnly, true);
  assert.equal(viewer.data.permissions.canEditWo, false);
  assert.equal(viewer.data.permissions.canCreateWo, false);
  assert.equal(viewer.data.permissions.canCloseWo, false);
  assert.equal(viewer.data.permissions.canDeliver, false);
  assert.equal(viewer.data.permissions.canUploadAttachments, true);
  assert.equal(viewer.data.permissions.attachLimit, 4);
  assert.equal(viewer.data.roleLabel, 'فني');

  const me = await req('/api/auth/me', { cookie: viewer.cookie });
  assert.equal(me.status, 200);

  const list = await req('/api/work-orders?status=all', { cookie: viewer.cookie });
  assert.equal(list.status, 200);
  assert.ok(list.data.items.length > 0);

  const detail = await req(`/api/work-orders/${list.data.items[0].id}`, { cookie: viewer.cookie });
  assert.equal(detail.status, 200);

  const lookups = await req('/api/lookups', { cookie: viewer.cookie });
  assert.equal(lookups.status, 200);

  for (const path of ['/api/dashboard', '/api/visits', '/api/contractors', '/api/contracts', '/api/reports/daily', '/api/activity', '/api/users', '/api/drive/status']) {
    const res = await req(path, { cookie: viewer.cookie });
    assert.equal(res.status, 403, `${path} should be forbidden for technician`);
  }

  const createWo = await req('/api/work-orders', {
    method: 'POST',
    cookie: viewer.cookie,
    body: { siteId: 'Eye', woNumber: 'V-1001', department: 'تكييف - AC', description: 'محاولة إنشاء' },
  });
  assert.equal(createWo.status, 403);

  const exportCsv = await req('/api/work-orders/export', { cookie: viewer.cookie });
  assert.equal(exportCsv.status, 403);

  const { visitId } = globalThis.__testIds;
  const visitFd = new FormData();
  visitFd.append('entityType', 'visit');
  visitFd.append('entityId', String(visitId));
  visitFd.append('files', new Blob([Buffer.from('hello')], { type: 'text/plain' }), 'report.txt');
  const visitUpload = await fetch(`${BASE}/api/attachments`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: viewer.cookie },
    body: visitFd,
  });
  assert.equal(visitUpload.status, 403);

  // An active technician session must not block a new login (public route).
  const relogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-csrf': '1', Cookie: viewer.cookie },
    body: JSON.stringify({ username: 'staff.test', password: 'Editor@12345', remember: false }),
  });
  assert.equal(relogin.status, 200);
});

test('non-admins are limited to 4 attachments per work order', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const tech = await login('wo.viewer', 'Viewer@12345');
  assert.equal(tech.status, 200);

  const wo = await req('/api/work-orders', {
    method: 'POST',
    body: { siteId: 'Eye', woNumber: 'ATT-4001', department: 'تكييف - AC', description: 'أمر حد المرفقات' },
  });
  assert.equal(wo.status, 200);
  const woId = wo.data.order.id;

  const sqlite = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    const insert = sqlite.prepare(`
      INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data)
      VALUES ('work_order', ?, ?, ?, 'text/plain', 4, 'admin', ?, ?)
    `);
    for (let i = 0; i < 4; i++) {
      insert.run(woId, `legacy-${i}.txt`, `legacy-${i}.txt`, Date.now() + i, Buffer.from('data'));
    }
  } finally {
    sqlite.close();
  }

  async function upload(cookie, count) {
    const fd = new FormData();
    fd.append('entityType', 'work_order');
    fd.append('entityId', String(woId));
    for (let i = 0; i < count; i++) {
      fd.append('files', new Blob([Buffer.from('new file')], { type: 'text/plain' }), `new-${i}.txt`);
    }
    const res = await fetch(`${BASE}/api/attachments`, {
      method: 'POST',
      headers: { 'x-csrf': '1', Cookie: cookie },
      body: fd,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  const techFull = await upload(tech.cookie, 1);
  assert.equal(techFull.status, 400);
  assert.match(techFull.data.error.message, /الحد الأقصى لمرفقات أمر العمل 4 مرفقات/);

  const staff = await login('staff.test', 'Editor@12345');
  const staffFull = await upload(staff.cookie, 2);
  assert.equal(staffFull.status, 400);

  // Admin is exempt: reaches the Drive configuration check instead of the limit check.
  const adminOver = await upload(adminCookie, 1);
  assert.equal(adminOver.status, 503);
  assert.equal(adminOver.data.error.code, 'drive_not_configured');
});

test('per-user attachment limits and delete permission are enforced', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const badLimit = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'bad.limit', name: 'حد خاطئ', role: 'staff', password: 'BadLimit@12345',
      allowedSites: ['Eye'], maxWoAttachments: 0,
    },
  });
  assert.equal(badLimit.status, 400);

  const created = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'staff.attach',
      name: 'موظف مرفقات',
      role: 'staff',
      password: 'Attach@12345',
      allowedSites: ['Eye'],
      canCreateWo: true,
      canCloseWo: true,
      canEditWo: true,
      canDeliverWo: true,
      maxWoAttachments: 2,
      canDeleteWoAttachments: false,
      showDashboard: false,
      showContractors: false,
      showAdmin: false,
    },
  });
  assert.equal(created.status, 200);
  const userId = created.data.id;

  let staff = await login('staff.attach', 'Attach@12345');
  assert.equal(staff.status, 200);
  assert.equal(staff.data.permissions.attachLimit, 2);
  assert.equal(staff.data.permissions.canDeleteAttachments, false);
  assert.equal(staff.data.user.maxWoAttachments, 2);
  assert.equal(staff.data.user.canDeleteWoAttachments, false);

  const wo = await req('/api/work-orders', {
    method: 'POST',
    body: { siteId: 'Eye', woNumber: 'ATT-5001', department: 'تكييف - AC', description: 'أمر صلاحيات المرفقات' },
  });
  assert.equal(wo.status, 200);
  const woId = wo.data.order.id;

  const sqlite = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  let ownId;
  let adminAttId;
  try {
    const insert = sqlite.prepare(`
      INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data)
      VALUES ('work_order', ?, ?, ?, 'text/plain', 4, ?, ?, ?)
    `);
    ownId = Number(insert.run(woId, 'staff-own.txt', 'staff-own.txt', 'staff.attach', Date.now(), Buffer.from('data')).lastInsertRowid);
    adminAttId = Number(insert.run(woId, 'admin-file.txt', 'admin-file.txt', 'admin', Date.now() + 1, Buffer.from('data')).lastInsertRowid);
  } finally {
    sqlite.close();
  }

  async function upload(cookie, count) {
    const fd = new FormData();
    fd.append('entityType', 'work_order');
    fd.append('entityId', String(woId));
    for (let i = 0; i < count; i++) {
      fd.append('files', new Blob([Buffer.from('new file')], { type: 'text/plain' }), `new-${i}.txt`);
    }
    const res = await fetch(`${BASE}/api/attachments`, {
      method: 'POST',
      headers: { 'x-csrf': '1', Cookie: cookie },
      body: fd,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  const limited = await upload(staff.cookie, 1);
  assert.equal(limited.status, 400);
  assert.match(limited.data.error.message, /الحد الأقصى لمرفقات أمر العمل 2 مرفقات/);

  const deniedOwn = await req(`/api/attachments/${ownId}`, { method: 'DELETE', cookie: staff.cookie });
  assert.equal(deniedOwn.status, 403);
  assert.match(deniedOwn.data.error.message, /ليست لديك صلاحية حذف الصور على أوامر العمل/);

  const invalidPatch = await req(`/api/users/${userId}`, { method: 'PATCH', body: { maxWoAttachments: 51 } });
  assert.equal(invalidPatch.status, 400);

  const patched = await req(`/api/users/${userId}`, {
    method: 'PATCH',
    body: { maxWoAttachments: 3, canDeleteWoAttachments: true },
  });
  assert.equal(patched.status, 200);

  staff = await login('staff.attach', 'Attach@12345');
  assert.equal(staff.data.permissions.attachLimit, 3);
  assert.equal(staff.data.permissions.canDeleteAttachments, true);

  const deniedNotOwn = await req(`/api/attachments/${adminAttId}`, { method: 'DELETE', cookie: staff.cookie });
  assert.equal(deniedNotOwn.status, 403);
  assert.match(deniedNotOwn.data.error.message, /يمكنك حذف الملفات التي رفعتها فقط/);

  const allowedOwn = await req(`/api/attachments/${ownId}`, { method: 'DELETE', cookie: staff.cookie });
  assert.equal(allowedOwn.status, 200);

  // One attachment remains; two more reach the user's limit of 3 and pass to the Drive check.
  const fits = await upload(staff.cookie, 2);
  assert.equal(fits.status, 503);
  assert.equal(fits.data.error.code, 'drive_not_configured');

  const over = await upload(staff.cookie, 3);
  assert.equal(over.status, 400);
  assert.match(over.data.error.message, /الحد الأقصى لمرفقات أمر العمل 3 مرفقات/);

  const adminDelete = await req(`/api/attachments/${adminAttId}`, { method: 'DELETE' });
  assert.equal(adminDelete.status, 200);
});

test('technician attachment limit and delete permission are configurable', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const created = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'tech.attach', name: 'فني مرفقات', role: 'technician', password: 'TechAttach@12345',
      allowedSites: ['Eye'], maxWoAttachments: 1, canDeleteWoAttachments: false,
    },
  });
  assert.equal(created.status, 200);
  const userId = created.data.id;

  let tech = await login('tech.attach', 'TechAttach@12345');
  assert.equal(tech.status, 200);
  assert.equal(tech.data.permissions.attachLimit, 1);
  assert.equal(tech.data.permissions.canDeleteAttachments, false);
  assert.equal(tech.data.user.maxWoAttachments, 1);
  assert.equal(tech.data.user.canDeleteWoAttachments, false);

  const wo = await req('/api/work-orders', {
    method: 'POST',
    body: { siteId: 'Eye', woNumber: 'ATT-6001', department: 'تكييف - AC', description: 'أمر مرفقات الفني' },
  });
  assert.equal(wo.status, 200);
  const woId = wo.data.order.id;

  const sqlite = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  let ownId;
  try {
    const info = sqlite.prepare(`
      INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data)
      VALUES ('work_order', ?, 'tech-own.txt', 'tech-own.txt', 'text/plain', 4, 'tech.attach', ?, ?)
    `).run(woId, Date.now(), Buffer.from('data'));
    ownId = Number(info.lastInsertRowid);
  } finally {
    sqlite.close();
  }

  const fd = new FormData();
  fd.append('entityType', 'work_order');
  fd.append('entityId', String(woId));
  fd.append('files', new Blob([Buffer.from('new file')], { type: 'text/plain' }), 'new.txt');
  const over = await fetch(`${BASE}/api/attachments`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: tech.cookie },
    body: fd,
  });
  assert.equal(over.status, 400);
  assert.match((await over.json()).error.message, /الحد الأقصى لمرفقات أمر العمل 1 مرفقات/);

  const denied = await req(`/api/attachments/${ownId}`, { method: 'DELETE', cookie: tech.cookie });
  assert.equal(denied.status, 403);
  assert.match(denied.data.error.message, /ليست لديك صلاحية حذف الصور على أوامر العمل/);

  const patched = await req(`/api/users/${userId}`, {
    method: 'PATCH',
    body: { maxWoAttachments: 5, canDeleteWoAttachments: true },
  });
  assert.equal(patched.status, 200);

  tech = await login('tech.attach', 'TechAttach@12345');
  assert.equal(tech.data.permissions.attachLimit, 5);
  assert.equal(tech.data.permissions.canDeleteAttachments, true);

  const allowed = await req(`/api/attachments/${ownId}`, { method: 'DELETE', cookie: tech.cookie });
  assert.equal(allowed.status, 200);
});

test('paginates closed orders server-side', async () => {
  for (let i = 0; i < 14; i++) {
    const res = await req('/api/work-orders', {
      method: 'POST',
      body: {
        siteId: 'Eye',
        woNumber: `C-${2000 + i}`,
        department: 'كهربائي - Electrical',
        priority: 'normal',
        status: 'closed',
        description: `أمر مغلق تجريبي رقم ${i + 1}`,
      },
    });
    assert.equal(res.status, 200);
  }

  const page1 = await req('/api/work-orders?status=closed&page=1&size=10&sort=number_desc');
  assert.equal(page1.status, 200);
  assert.equal(page1.data.items.length, 10);
  assert.ok(page1.data.total >= 14);
  assert.ok(page1.data.pages >= 2);
  assert.ok(page1.data.statusCounts.closedTotal >= 14);

  const page2 = await req('/api/work-orders?status=closed&page=2&size=10&sort=number_desc');
  assert.ok(page2.data.items.length >= 4);
  assert.equal(new Set([...page1.data.items, ...page2.data.items].map((r) => r.id)).size, page1.data.items.length + page2.data.items.length);

  // البحث داخل الأوامر المغلقة يعمل من الخادم
  const q = await req('/api/work-orders?status=closed&q=' + encodeURIComponent('أمر مغلق تجريبي رقم 7'));
  assert.ok(q.data.items.some((r) => r.description.includes('رقم 7')));

  // الأرشفة تُخفي الأمر من قوائم النشط
  const wo = page1.data.items[0];
  const arch = await req(`/api/work-orders/${wo.id}/archive`, { method: 'POST', body: { archived: true } });
  assert.equal(arch.status, 200);
  const archivedList = await req('/api/work-orders?archived=1&status=all');
  assert.ok(archivedList.data.items.some((r) => r.id === wo.id));
});

test('imports legacy CSV via admin endpoint with dry-run and idempotency', async () => {
  const csv = 'Username,Password,Name,Position,Role,AllowedSheets,IsActive\n' +
    'legacy.test,Legacy@12345,مستخدم قديم,فني صيانة,viewer,Eye,TRUE\n';

  async function upload(fieldsObj, cookie = adminCookie) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fieldsObj)) fd.append(k, v);
    fd.append('file', new Blob([csv], { type: 'text/csv' }), 'users.csv');
    const res = await fetch(`${BASE}/api/legacy/import`, {
      method: 'POST',
      headers: { 'x-csrf': '1', Cookie: cookie },
      body: fd,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  const dry = await upload({ type: 'users', dryRun: '1' });
  assert.equal(dry.status, 200);
  assert.equal(dry.data.dryRun, true);
  assert.equal(dry.data.inserted, 1);

  const before = await req('/api/users');
  assert.ok(!before.data.items.some((u) => u.username === 'legacy.test'));

  const real = await upload({ type: 'users' });
  assert.equal(real.status, 200);
  assert.equal(real.data.inserted, 1);

  const after = await req('/api/users');
  const created = after.data.items.find((u) => u.username === 'legacy.test');
  assert.ok(created, 'imported user should exist');
  assert.equal(created.must_change_password, 1);
  assert.equal(created.role, 'technician');
  assert.equal(created.can_create_wo, 0);
  assert.equal(created.can_edit_wo, 0);
  assert.equal(created.can_deliver_wo, 0);
  assert.equal(created.show_dashboard, 0);

  const again = await upload({ type: 'users' });
  assert.equal(again.data.inserted, 0);
  assert.equal(again.data.skipped, 1);

  const invalid = await upload({ type: 'not-a-type' });
  assert.equal(invalid.status, 400);

  const editor = await login('staff.test', 'Editor@12345');
  const forbidden = await upload({ type: 'users' }, editor.cookie);
  assert.equal(forbidden.status, 403);
});

test('dashboard, lookups, daily report and export respond quickly', async () => {
  const t0 = Date.now();
  const dash = await req('/api/dashboard?days=30');
  const dashMs = Date.now() - t0;
  assert.equal(dash.status, 200);
  assert.ok(dash.data.kpis.total > 0);
  assert.ok(Array.isArray(dash.data.statusBreakdown));
  assert.ok(dashMs < 1500, `dashboard took ${dashMs}ms`);

  const lookups = await req('/api/lookups');
  assert.equal(lookups.status, 200);
  assert.ok(lookups.data.contractors.length >= 1);

  const report = await req('/api/reports/daily?date=2026-12-08');
  assert.equal(report.status, 200);
  assert.equal(typeof report.data.summary.created, 'number');

  const csv = await req('/api/reports/daily.csv?date=2026-12-08', { raw: true });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);

  const activity = await req('/api/activity?size=10');
  assert.equal(activity.status, 200);
  assert.ok(activity.data.total > 0);
  assert.ok(activity.data.items.some((r) => r.action === 'إضافة أمر عمل'));
});

test('only admins can delete activity log entries', async () => {
  const editor = await login('staff.test', 'Editor@12345');
  assert.equal(editor.status, 200);
  assert.equal(editor.data.permissions.canDeleteActivity, false);

  const list = await req('/api/activity?size=5');
  assert.equal(list.status, 200);
  const target = list.data.items[0];
  assert.ok(target, 'expected at least one activity row');

  const forbiddenSingle = await req(`/api/activity/${target.id}`, { method: 'DELETE', cookie: editor.cookie });
  assert.equal(forbiddenSingle.status, 403);
  const forbiddenAll = await req('/api/activity', { method: 'DELETE', cookie: editor.cookie });
  assert.equal(forbiddenAll.status, 403);
  const forbiddenBulk = await req('/api/activity?ids=1,2', { method: 'DELETE', cookie: editor.cookie });
  assert.equal(forbiddenBulk.status, 403);

  const single = await req(`/api/activity/${target.id}`, { method: 'DELETE' });
  assert.equal(single.status, 200);
  const afterSingle = await req('/api/activity?size=200');
  assert.ok(!afterSingle.data.items.some((r) => r.id === target.id && r.action === target.action),
    'deleted row should be gone');

  const missing = await req('/api/activity/99999999', { method: 'DELETE' });
  assert.equal(missing.status, 404);

  const bulkList = await req('/api/activity?size=200');
  const bulkPick = bulkList.data.items.slice(0, 2);
  assert.ok(bulkPick.length >= 2, 'expected at least two rows for bulk delete');
  const bulk = await req(`/api/activity?ids=${bulkPick.map((r) => r.id).join(',')}`, { method: 'DELETE' });
  assert.equal(bulk.status, 200);
  assert.match(bulk.data.message, /تم حذف/);
  const afterBulk = await req('/api/activity?size=200');
  const bulkKeys = new Set(bulkPick.map((r) => `${r.id}|${r.action}`));
  assert.ok(!afterBulk.data.items.some((r) => bulkKeys.has(`${r.id}|${r.action}`)), 'bulk-deleted rows should be gone');

  const badIds = await req('/api/activity?ids=abc', { method: 'DELETE' });
  assert.equal(badIds.status, 400);

  const cleared = await req('/api/activity', { method: 'DELETE' });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.success, true);
  const afterClear = await req('/api/activity');
  assert.ok(afterClear.data.total <= 1, 'only the clear-log audit entry may remain');
});

test('live events stream broadcasts changes with client id', async () => {
  const anon = await req('/api/events/version', { cookie: '' });
  assert.equal(anon.status, 401);

  const v0 = await req('/api/events/version');
  assert.equal(v0.status, 200);
  assert.equal(typeof v0.data.v, 'number');

  const ac = new AbortController();
  const sseRes = await fetch(BASE + '/api/events', {
    headers: { Cookie: adminCookie, Accept: 'text/event-stream' },
    signal: ac.signal,
  });
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get('content-type'), /text\/event-stream/);
  const reader = sseRes.body.getReader();
  const dec = new TextDecoder();
  let buf = '';

  async function readUntil(pred, timeoutMs = 4000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (pred(buf)) return buf;
      const chunk = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout waiting for event: ' + buf.slice(-300))), timeoutMs);
        reader.read().then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
      });
      if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream: true });
    }
    if (pred(buf)) return buf;
    throw new Error('event not received: ' + buf.slice(-300));
  }

  try {
    await readUntil((b) => b.includes('"hello":true'));
    const con = await fetch(BASE + '/api/contractors', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-csrf': '1', 'x-client-id': 'testtab1', Cookie: adminCookie },
      body: JSON.stringify({ name: 'مقاول بث مباشر', status: 'active' }),
    });
    assert.equal(con.status, 200);
    const incoming = await readUntil((b) => b.includes('"path":"/api/contractors"'));
    assert.match(incoming, /"cid":"testtab1"/);
    const v1 = await req('/api/events/version');
    assert.ok(v1.data.v > v0.data.v);
  } finally {
    ac.abort();
    try { await reader.cancel(); } catch (_) { /* ignore */ }
  }
});

test('deletes a user permanently and invalidates their session', async () => {
  const created = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'temp.delete', name: 'مستخدم للحذف', role: 'staff',
      password: 'TempPass@123', allowedSites: ['Eye'],
    },
  });
  assert.equal(created.status, 200);
  const id = created.data.id;

  const tempLogin = await login('temp.delete', 'TempPass@123');
  assert.equal(tempLogin.status, 200);

  const list = await req('/api/users');
  assert.ok(list.data.items.some((u) => u.id === id && u.avatar_mime !== undefined));

  const forbiddenDel = await req(`/api/users/${id}`, { method: 'DELETE', cookie: tempLogin.cookie });
  assert.equal(forbiddenDel.status, 403);

  const adminMe = await req('/api/auth/me');
  const selfDel = await req(`/api/users/${adminMe.data.user.id}`, { method: 'DELETE' });
  assert.equal(selfDel.status, 400);

  const del = await req(`/api/users/${id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.match(del.data.message, /حذف/);

  const after = await req('/api/users');
  assert.ok(!after.data.items.some((u) => u.id === id), 'deleted user must not remain in the list');

  const meAfter = await req('/api/auth/me', { cookie: tempLogin.cookie });
  assert.equal(meAfter.status, 401);

  const loginAfter = await login('temp.delete', 'TempPass@123');
  assert.notEqual(loginAfter.status, 200);

  const again = await req(`/api/users/${id}`, { method: 'DELETE' });
  assert.equal(again.status, 404);
});

test('uploads, serves and removes a profile photo', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

  async function sendAvatar(blob, filename = 'avatar.png') {
    const fd = new FormData();
    fd.append('file', blob, filename);
    return fetch(BASE + '/api/auth/avatar', {
      method: 'POST',
      headers: { 'x-csrf': '1', Cookie: adminCookie },
      body: fd,
    });
  }

  const bad = await sendAvatar(new Blob([Buffer.from('plain text')], { type: 'text/plain' }), 'x.txt');
  assert.equal(bad.status, 400);

  const up = await sendAvatar(new Blob([png], { type: 'image/png' }));
  assert.equal(up.status, 200);
  const upData = await up.json();
  assert.equal(typeof upData.user.avatarUpdatedAt, 'number');
  const adminId = upData.user.id;

  const img = await fetch(`${BASE}/api/avatar/${adminId}`, { headers: { Cookie: adminCookie } });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const bytes = Buffer.from(await img.arrayBuffer());
  assert.deepEqual(bytes, png);

  const anon = await fetch(`${BASE}/api/avatar/${adminId}`);
  assert.equal(anon.status, 401);

  const me = await req('/api/auth/me');
  assert.equal(me.status, 200);
  assert.ok(me.data.user.avatarUpdatedAt, 'avatar timestamp must be visible in session');

  const rem = await req('/api/auth/avatar', { method: 'DELETE' });
  assert.equal(rem.status, 200);
  assert.equal(rem.data.user.avatarUpdatedAt, null);

  const gone = await fetch(`${BASE}/api/avatar/${adminId}`, { headers: { Cookie: adminCookie } });
  assert.equal(gone.status, 404);
});

test('enforces individual 9-section permissions across staff, technician, admin and protects owner', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const { visitId } = globalThis.__testIds;

  // 1) Staff with only contracts & reports (unchecked sections are denied; admin-only sections stripped)
  const staffCreate = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'staff.sections',
      name: 'موظف أقسام محددة',
      role: 'staff',
      password: 'Sections@12345',
      allowedSites: ['Eye'],
      allowedSections: ['contracts', 'reports', 'users', 'import-legacy'],
    },
  });
  assert.equal(staffCreate.status, 200);
  const staffId = staffCreate.data.id;

  let staff = await login('staff.sections', 'Sections@12345');
  assert.equal(staff.status, 200);
  assert.deepEqual(staff.data.permissions.allowedSections, ['contracts', 'reports']);
  assert.equal(staff.data.permissions.canManageUsers, false);
  assert.equal(staff.data.permissions.canImportLegacy, false);
  assert.equal((await req('/api/contracts', { cookie: staff.cookie })).status, 200);
  assert.equal((await req('/api/reports/daily', { cookie: staff.cookie })).status, 200);
  assert.equal((await req('/api/lookups', { cookie: staff.cookie })).status, 200);
  for (const p of ['/api/dashboard', '/api/work-orders', '/api/contractors', '/api/visits', '/api/activity', '/api/users', '/api/sites', '/api/drive/status']) {
    assert.equal((await req(p, { cookie: staff.cookie })).status, 403, `${p} must be forbidden when unchecked`);
  }

  // Attachment isolation: staff allowed work-orders only cannot download a visit attachment
  await req(`/api/users/${staffId}`, { method: 'PATCH', body: { allowedSections: ['work-orders'] } });
  staff = await login('staff.sections', 'Sections@12345');
  const sqlite = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  let visitAttId;
  try {
    const info = sqlite.prepare(`
      INSERT INTO attachments (entity_type, entity_id, original_name, stored_name, mime, size, uploaded_by, created_at, data)
      VALUES ('visit', ?, 'visit-secret.txt', 'visit-secret.txt', 'text/plain', 6, 'admin', ?, ?)
    `).run(visitId, Date.now(), Buffer.from('secret'));
    visitAttId = Number(info.lastInsertRowid);
  } finally {
    sqlite.close();
  }
  assert.equal((await req(`/api/attachments/${visitAttId}`, { cookie: staff.cookie })).status, 403);

  // Empty allowedSections denies all 9 sections including lookups & work-orders
  await req(`/api/users/${staffId}`, { method: 'PATCH', body: { allowedSections: [] } });
  staff = await login('staff.sections', 'Sections@12345');
  assert.deepEqual(staff.data.permissions.allowedSections, []);
  for (const p of ['/api/dashboard', '/api/work-orders', '/api/contractors', '/api/contracts', '/api/visits', '/api/reports/daily', '/api/activity', '/api/users', '/api/lookups']) {
    assert.equal((await req(p, { cookie: staff.cookie })).status, 403, `${p} must be forbidden when all sections are unchecked`);
  }
  assert.equal((await req('/api/auth/me', { cookie: staff.cookie })).status, 200);

  // 2) Technician with individual sections (e.g. dashboard + visits, without work-orders)
  const techCreate = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'tech.sections',
      name: 'فني أقسام محددة',
      role: 'technician',
      password: 'TechSec@12345',
      allowedSites: ['Eye'],
      allowedSections: ['dashboard', 'visits', 'users', 'import-legacy'],
    },
  });
  assert.equal(techCreate.status, 200);
  const tech = await login('tech.sections', 'TechSec@12345');
  assert.equal(tech.status, 200);
  assert.deepEqual(tech.data.permissions.allowedSections, ['dashboard', 'visits']);
  assert.equal(tech.data.permissions.woOnly, false);
  assert.equal((await req('/api/dashboard', { cookie: tech.cookie })).status, 200);
  assert.equal((await req('/api/visits', { cookie: tech.cookie })).status, 200);
  assert.equal((await req('/api/work-orders', { cookie: tech.cookie })).status, 403);
  assert.equal((await req('/api/users', { cookie: tech.cookie })).status, 403);
  // Still read-only on visits
  assert.equal((await req('/api/visits', { method: 'POST', cookie: tech.cookie, body: { contractorId: globalThis.__testIds.contractorId, visitDate: '2026-12-20' } })).status, 403);

  // 3) Non-owner admin can be restricted per-section; last user-manager cannot lose 'users'; owner is protected
  const subAdminCreate = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'sub.admin',
      name: 'مدير محدود',
      role: 'admin',
      password: 'SubAdmin@12345',
      allowedSites: ['Eye', 'Dhahran'],
      allowedSections: ['dashboard', 'work-orders', 'contractors', 'contracts', 'visits', 'reports'],
    },
  });
  assert.equal(subAdminCreate.status, 200);
  const subAdminId = subAdminCreate.data.id;
  const subAdmin = await login('sub.admin', 'SubAdmin@12345');
  assert.equal(subAdmin.status, 200);
  assert.deepEqual(subAdmin.data.permissions.allowedSections, ['dashboard', 'work-orders', 'contractors', 'contracts', 'visits', 'reports']);
  assert.equal(subAdmin.data.permissions.canManageUsers, false);
  assert.equal(subAdmin.data.permissions.canImportLegacy, false);
  assert.equal(subAdmin.data.permissions.canViewActivity, false);
  assert.equal((await req('/api/reports/daily', { cookie: subAdmin.cookie })).status, 200);
  assert.equal((await req('/api/activity', { cookie: subAdmin.cookie })).status, 403);
  assert.equal((await req('/api/users', { cookie: subAdmin.cookie })).status, 403);
  assert.equal((await req('/api/sites', { cookie: subAdmin.cookie })).status, 403);

  // Last active admin with 'users' access cannot remove 'users' from themselves
  const adminMe = await req('/api/auth/me');
  const lockSelf = await req(`/api/users/${adminMe.data.user.id}`, {
    method: 'PATCH',
    body: { allowedSections: ['dashboard', 'work-orders'] },
  });
  assert.equal(lockSelf.status, 400);

  // Owner protection: no admin can modify or restrict is_owner
  const ownerCreate = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'basil.owner',
      name: 'مدير النظام (ميثاق)',
      role: 'admin',
      password: 'OwnerPass@12345',
      allowedSites: ['Eye', 'Dhahran'],
      allowedSections: [],
    },
  });
  assert.equal(ownerCreate.status, 200);
  const ownerId = ownerCreate.data.id;
  const sqlite2 = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    sqlite2.prepare(`UPDATE users SET is_owner = 1 WHERE id = ?`).run(ownerId);
  } finally {
    sqlite2.close();
  }
  const patchOwner = await req(`/api/users/${ownerId}`, { method: 'PATCH', body: { allowedSections: [], active: false } });
  assert.equal(patchOwner.status, 403);
  const delOwner = await req(`/api/users/${ownerId}`, { method: 'DELETE' });
  assert.equal(delOwner.status, 403);

  const owner = await login('basil.owner', 'OwnerPass@12345');
  assert.equal(owner.status, 200);
  assert.equal(owner.data.user.isOwner, true);
  assert.equal(owner.data.permissions.allowedSections.length, 10);
  assert.equal((await req('/api/users', { cookie: owner.cookie })).status, 200);

  // Cleanup sub-admin & owner flag not needed since tmpDir is isolated
  await req(`/api/users/${subAdminId}`, { method: 'PATCH', body: { allowedSections: ['dashboard'] } });
});

test('MASTER DATA CSV preview and approval creates real HR employee records', async () => {
  const fd = new FormData();
  fd.append('file', new Blob([
    'PERSON_NUMBER,EMPLOYEE_NAME,PROJECT_NUMBER,PROJECT_NAME,DATE_OF_BIRTH,IQAMA_NUMBER,CONTRACT_STATUS\n00123,Ahmed Ali,P001,Project One,1990-05-10,0012345678,Active\n',
  ], { type: 'text/csv' }), 'master.csv');
  const preview = await fetch(`${BASE}/api/hr/master/preview`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: adminCookie },
    body: fd,
  });
  const previewText = await preview.text();
  assert.equal(preview.status, 200, previewText + '\n' + serverLog);
  const previewData = JSON.parse(previewText);
  globalThis.__masterVersionId = previewData.versionId;
  let previewReady = previewData;
  for (let i = 0; i < 20 && previewReady.status === 'processing'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    previewReady = (await req(`/api/hr/master/${previewData.versionId}/status`)).data;
  }
  assert.equal(previewReady.status, 'ready');
  assert.equal(previewReady.report.newEmployeeCount, 1);

  const approve = await req(`/api/hr/master/${previewData.versionId}/approve`, { method: 'POST', body: {} });
  assert.equal(approve.status, 200);
  const employees = await req('/api/hr/employees?projects=P001');
  assert.equal(employees.status, 200);
  assert.equal(employees.data.employees.length, 1);
  assert.equal(employees.data.employees[0].person_number, '00123');
});

test('project-scoped MASTER DATA imports only that project and leaves other projects unchanged', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    sqlite.prepare(`INSERT INTO hr_employees (person_number,employee_name,project_number,employee_status,missing_review,created_at,updated_at) VALUES (?,?,?,?,0,?,?)`)
      .run('P002-KEEP', 'Unrelated Project Employee', 'P002', 'Active', Date.now(), Date.now());
  } finally {
    sqlite.close();
  }

  const fd = new FormData();
  fd.append('file', new Blob([
    'PERSON_NUMBER,EMPLOYEE_NAME,PROJECT_NUMBER,PROJECT_NAME,EMPLOYEE_STATUS\n00123,Ahmed Ali,P001,Project One,Active\nP002-KEEP,Changed Wrongly,P002,Project Two,Inactive\n',
  ], { type: 'text/csv' }), 'multi-project.csv');
  const uploaded = await fetch(`${BASE}/api/hr/master/preview?project=P001`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: adminCookie },
    body: fd,
  });
  const uploadData = await uploaded.json();
  assert.equal(uploaded.status, 200, JSON.stringify(uploadData));
  let ready = uploadData;
  for (let i = 0; i < 20 && ready.status === 'processing'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    ready = (await req(`/api/hr/master/${uploadData.versionId}/status`)).data;
  }
  assert.equal(ready.status, 'ready', JSON.stringify(ready));
  assert.equal(ready.report.scopeProjectNumber, 'P001');
  assert.equal(ready.report.newEmployeeCount, 0);
  const versionRows = await req('/api/hr/master/versions');
  assert.equal(versionRows.data.versions.find((item) => item.id === uploadData.versionId).scopeProjectNumber, 'P001');

  const approved = await req(`/api/hr/master/${uploadData.versionId}/approve?project=P001`, { method: 'POST', body: {} });
  assert.equal(approved.status, 200);
  const verify = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    const otherProject = verify.prepare(`SELECT employee_name,employee_status,missing_review FROM hr_employees WHERE person_number = ?`).get('P002-KEEP');
    assert.equal(otherProject.employee_name, 'Unrelated Project Employee');
    assert.equal(otherProject.employee_status, 'Active');
    assert.equal(otherProject.missing_review, 0);
    const scopedVersion = verify.prepare(`SELECT COUNT(*) AS count FROM hr_master_rows WHERE version_id = ?`).get(uploadData.versionId);
    assert.equal(scopedVersion.count, 1);
  } finally {
    verify.close();
  }
});

test('MASTER DATA versions expose failed processing state and a safe error summary', async () => {
  const fd = new FormData();
  fd.append('file', new Blob(['PERSON_NUMBER,EMPLOYEE_NAME,PROJECT_NUMBER\n,No Number,P001\n'], { type: 'text/csv' }), 'invalid-master.csv');
  const uploaded = await fetch(`${BASE}/api/hr/master/preview?project=P001`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: adminCookie },
    body: fd,
  });
  const uploadData = await uploaded.json();
  assert.equal(uploaded.status, 200, JSON.stringify(uploadData));

  let status;
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    status = (await req(`/api/hr/master/${uploadData.versionId}/status`)).data;
    if (status.status === 'error') break;
  }
  assert.equal(status.status, 'error');
  const versions = await req('/api/hr/master/versions');
  const version = versions.data.versions.find((item) => item.id === uploadData.versionId);
  assert.equal(version.processingStatus, 'error');
  assert.match(version.processingError, /PERSON_NUMBER/);
  assert.equal(Object.hasOwn(version, 'change_report'), false);
  assert.equal(Object.hasOwn(version, 'report'), false);
});

test('MASTER DATA can safely reprocess a stale stored upload in batches', async () => {
  const rows = ['PERSON_NUMBER,EMPLOYEE_NAME,PROJECT_NUMBER,PROJECT_NAME,EMPLOYEE_STATUS'];
  for (let i = 1; i <= 450; i++) {
    rows.push(`RECOVER-${String(i).padStart(4, '0')},Recovery Employee ${i},P001,Project One,Active`);
  }
  const csv = rows.join('\n');
  const fd = new FormData();
  fd.append('file', new Blob([csv], { type: 'text/csv' }), 'recovery.csv');
  const uploaded = await fetch(`${BASE}/api/hr/master/preview?project=P001`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: adminCookie },
    body: fd,
  });
  const uploadData = await uploaded.json();
  assert.equal(uploaded.status, 200, JSON.stringify(uploadData));

  let ready = uploadData;
  for (let i = 0; i < 40 && ready.status === 'processing'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    ready = (await req(`/api/hr/master/${uploadData.versionId}/status`)).data;
  }
  assert.equal(ready.status, 'ready', JSON.stringify(ready));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    sqlite.prepare(`
      UPDATE hr_master_versions SET uploaded_at=?,employee_count=0,new_count=0,updated_count=0,
      unchanged_count=0,missing_count=0,duplicate_count=0,invalid_count=0,change_report=?
      WHERE id=?
    `).run(Date.now(), JSON.stringify({ status: 'processing' }), uploadData.versionId);
    sqlite.prepare(`DELETE FROM hr_master_rows WHERE version_id=?`).run(uploadData.versionId);
  } finally {
    sqlite.close();
  }

  const tooSoon = await req(`/api/hr/master/${uploadData.versionId}/reprocess`, { method: 'POST', body: {} });
  assert.equal(tooSoon.status, 409);

  const makeStale = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    makeStale.prepare(`UPDATE hr_master_versions SET uploaded_at=? WHERE id=?`)
      .run(Date.now() - 10 * 60 * 1000, uploadData.versionId);
  } finally {
    makeStale.close();
  }
  const reprocess = await req(`/api/hr/master/${uploadData.versionId}/reprocess`, { method: 'POST', body: {} });
  assert.equal(reprocess.status, 200, JSON.stringify(reprocess.data));
  assert.equal(reprocess.data.status, 'processing');

  let recovered;
  for (let i = 0; i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    recovered = (await req(`/api/hr/master/${uploadData.versionId}/status`)).data;
    if (recovered.status !== 'processing') break;
  }
  assert.equal(recovered.status, 'ready', JSON.stringify(recovered));
  assert.equal(recovered.report.newEmployeeCount, 450);
  const employees = await req('/api/hr/employees?projects=P001');
  assert.equal(employees.status, 200);
  assert.equal(employees.data.employees.some((employee) => employee.person_number === 'RECOVER-0001'), false);
});

test('MASTER DATA compares with the active version and only flags missing employees for review', async () => {
  async function previewCsv(csv, filename) {
    const fd = new FormData();
    fd.append('file', new Blob([csv], { type: 'text/csv' }), filename);
    const response = await fetch(`${BASE}/api/hr/master/preview?project=P001`, {
      method: 'POST',
      headers: { 'x-csrf': '1', Cookie: adminCookie },
      body: fd,
    });
    const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
    let ready = data;
    for (let i = 0; i < 20 && ready.status === 'processing'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      ready = (await req(`/api/hr/master/${data.versionId}/status`)).data;
    }
    assert.equal(ready.status, 'ready', JSON.stringify(ready));
    return ready;
  }

  const updated = await previewCsv(
    'PERSON_NUMBER,EMPLOYEE_NAME,PROJECT_NUMBER,PROJECT_NAME,EMPLOYEE_STATUS\n00123,Ahmed Updated,P001,Project One,Active\n00200,New Employee,P001,Project One,Active\n',
    'master-update.csv',
  );
  assert.equal(updated.storageStatus, 'stored');
  assert.match(updated.fileSha256, /^[a-f0-9]{64}$/);
  assert.equal(updated.report.comparisonBaseline.type, 'approved_version');
  assert.equal(updated.report.newEmployeeCount, 1);
  assert.equal(updated.report.updatedEmployeeCount, 1);
  assert.equal(updated.report.missingEmployeeCount, 0);
  assert.ok(updated.report.updatedEmployees[0].changes.some((change) => change.field === 'employee_name' && change.oldValue === 'Ahmed Ali' && change.newValue === 'Ahmed Updated'));
  const storedVersion = await req(`/api/hr/master/${updated.versionId}/status`);
  assert.equal(storedVersion.data.storageStatus, 'stored');
  assert.equal(Object.hasOwn(storedVersion.data, 'storageFileId'), false);
  assert.equal(Object.hasOwn(storedVersion.data, 'storagePath'), false);
  const { DatabaseSync } = require('node:sqlite');
  const testDb = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    const internalStorageRecord = testDb.prepare(`SELECT storage_file_id,storage_path FROM hr_master_versions WHERE id = ?`).get(updated.versionId);
    assert.match(internalStorageRecord.storage_file_id, /^test-drive-master-/);
    assert.match(internalStorageRecord.storage_path, /^test-hr-master-folder\/master-/);
    testDb.prepare(`UPDATE hr_master_versions SET storage_status = 'failed' WHERE id = ?`).run(updated.versionId);
  } finally {
    testDb.close();
  }
  const limitedUser = await req('/api/users', {
    method: 'POST',
    body: {
      username: 'hr.no.master.view',
      name: 'HR without master-view permission',
      role: 'staff',
      password: 'HrLimited@12345',
      allowedSites: ['Eye'],
      allowedSections: ['hr'],
    },
  });
  assert.equal(limitedUser.status, 200);
  const limitedLogin = await login('hr.no.master.view', 'HrLimited@12345');
  assert.equal(limitedLogin.status, 200);
  assert.equal((await req(`/api/hr/master/${updated.versionId}/status`, { cookie: limitedLogin.cookie })).status, 403);
  const blockedApproval = await req(`/api/hr/master/${updated.versionId}/approve?project=P001`, { method: 'POST', body: {} });
  assert.equal(blockedApproval.status, 400);
  const fixStorage = new DatabaseSync(path.join(tmpDir, 'sraco.db'));
  try {
    fixStorage.prepare(`UPDATE hr_master_versions SET storage_status = 'stored' WHERE id = ?`).run(updated.versionId);
  } finally {
    fixStorage.close();
  }

  const approvedUpdate = await req(`/api/hr/master/${updated.versionId}/approve?project=P001`, { method: 'POST', body: {} });
  assert.equal(approvedUpdate.status, 200);
  const missing = await previewCsv(
    'PERSON_NUMBER,EMPLOYEE_NAME,PROJECT_NUMBER,PROJECT_NAME,EMPLOYEE_STATUS\n00200,New Employee,P001,Project One,Active\n',
    'master-missing.csv',
  );
  assert.equal(missing.report.missingEmployeeCount, 1);
  assert.ok(missing.report.missingEmployees.some((employee) => employee.personNumber === '00123'));

  const approvedMissing = await req(`/api/hr/master/${missing.versionId}/approve?project=P001`, { method: 'POST', body: {} });
  assert.equal(approvedMissing.status, 200);
  const employees = await req('/api/hr/employees?projects=P001');
  const previouslyMissing = employees.data.employees.find((employee) => employee.person_number === '00123');
  assert.ok(previouslyMissing, 'missing employee remains in the employee records');
  assert.equal(previouslyMissing.employee_status, 'Active');
  assert.equal(previouslyMissing.missing_review, 1);

  const restored = await req(`/api/hr/master/${globalThis.__masterVersionId}/restore?project=P001`, { method: 'POST', body: {} });
  assert.equal(restored.status, 200);
  const afterRestore = await req('/api/hr/employees?projects=P001');
  assert.equal(afterRestore.data.employees.find((employee) => employee.person_number === '00123').employee_name, 'Ahmed Ali');
});

test('official warning template generates Excel and printable HTML', async () => {
  const warningCreate = await req('/api/hr/warnings', {
    method: 'POST',
    body: {
      projectNumber: 'P001',
      personNumber: '00123',
      warningType: 'Unexcused absence',
      warningDate: '2026-12-22',
      reason: 'Absence without permission',
      details: 'First written warning',
    },
  });
  assert.equal(warningCreate.status, 200);
  const warningId = warningCreate.data.id;
  const excel = await req(`/api/hr/warnings/${warningId}/xlsx`, { raw: true });
  assert.equal(excel.status, 200);
  assert.equal(excel.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const print = await req(`/api/hr/warnings/${warningId}/print`, { raw: true });
  assert.equal(print.status, 200);
  assert.match(print.headers.get('content-type'), /text\/html/);
  assert.match(await print.text(), /ورقة إنذار/);
});

test('MASTER DATA XLSX preview finds the data sheet and preserves person numbers', async () => {
  const XLSX = require('xlsx');
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Cover'],['No employee data here']]), 'Cover');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([
    { PERSON_NUMBER: '00123', EMPLOYEE_NAME: 'Ahmed Ali', PROJECT_NUMBER: 'P001', PROJECT_NAME: 'Project One', IQAMA_NUMBER: '0012345678' },
  ]), 'MASTER');
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'master.xlsx');
  const preview = await fetch(`${BASE}/api/hr/master/preview?project=P001`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: adminCookie },
    body: fd,
  });
  const data = await preview.json();
  assert.equal(preview.status, 200, JSON.stringify(data));
  let ready = data;
  for (let i = 0; i < 20 && ready.status === 'processing'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    ready = (await req(`/api/hr/master/${data.versionId}/status`)).data;
  }
  assert.equal(ready.status, 'ready', JSON.stringify(ready));
  assert.equal(ready.report.sheetName, 'MASTER');
  assert.ok(
    ready.report.newEmployees.some((row) => row.personNumber === '00123')
    || ready.report.updatedEmployees.some((row) => row.personNumber === '00123'),
  );
});

test('migration 018 preserves existing users effective sections without changing access', () => {
  const { DatabaseSync } = require('node:sqlite');
  const migSql = fs.readFileSync(path.join(ROOT, 'db', 'migrations', '018_section_permissions.sql'), 'utf8');
  const mem = new DatabaseSync(':memory:');
  try {
    mem.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        username TEXT,
        role TEXT,
        is_owner INTEGER DEFAULT 0,
        show_dashboard INTEGER DEFAULT 0,
        show_contractors INTEGER DEFAULT 0,
        show_admin INTEGER DEFAULT 0,
        hidden_sections TEXT DEFAULT ''
      );
      INSERT INTO users (id, username, role, is_owner, show_dashboard, show_contractors, show_admin, hidden_sections) VALUES
        (1, 'owner', 'admin', 1, 1, 1, 1, 'dashboard'),
        (2, 'adm', 'admin', 0, 1, 1, 1, 'activity, import-legacy'),
        (3, 'stf', 'staff', 0, 1, 0, 1, 'reports'),
        (4, 'stf_con', 'staff', 0, 0, 1, 0, 'contracts'),
        (5, 'tech', 'technician', 0, 0, 0, 0, '');
    `);
    mem.exec(migSql);
    const byId = Object.fromEntries(mem.prepare('SELECT id, allowed_sections FROM users').all().map((r) => [r.id, r.allowed_sections]));
    assert.equal(byId[1], 'dashboard,work-orders,contractors,contracts,visits,reports,activity,users,import-legacy');
    assert.equal(byId[2], 'dashboard,work-orders,contractors,contracts,visits,reports,users');
    assert.equal(byId[3], 'dashboard,work-orders,activity');
    assert.equal(byId[4], 'work-orders,contractors,visits');
    assert.equal(byId[5], 'work-orders');
  } finally {
    mem.close();
  }
});

test('MASTER DATA Arabic headers and project name resolve to employee records', async () => {
  const fd = new FormData();
  fd.append('file', new Blob([
    'الموظف,الرقم,المشروع,المسمى,الحالة\nSara Ahmad,P003,P001,Technician,Active\n',
  ], { type: 'text/csv' }), 'arabic-master.csv');
  const uploaded = await fetch(`${BASE}/api/hr/master/preview?project=P001`, {
    method: 'POST',
    headers: { 'x-csrf': '1', Cookie: adminCookie },
    body: fd,
  });
  const uploadData = await uploaded.json();
  assert.equal(uploaded.status, 200, JSON.stringify(uploadData));
  let ready = uploadData;
  for (let i = 0; i < 20 && ready.status === 'processing'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    ready = (await req(`/api/hr/master/${uploadData.versionId}/status`)).data;
  }
  assert.equal(ready.status, 'ready', JSON.stringify(ready));
  assert.equal(ready.report.newEmployeeCount, 1);

  const approved = await req(`/api/hr/master/${uploadData.versionId}/approve?project=P001`, { method: 'POST', body: {} });
  assert.equal(approved.status, 200);
  const employees = await req('/api/hr/employees?projects=P001');
  assert.equal(employees.status, 200);
  const sara = employees.data.employees.find((item) => item.person_number === 'P003');
  assert.ok(sara);
  assert.equal(sara.employee_name, 'Sara Ahmad');
  assert.equal(sara.project_number, 'P001');
  assert.equal(sara.position_name, 'Technician');
  assert.equal(sara.employee_status, 'Active');
});

