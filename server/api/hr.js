'use strict';

const XLSX = require('xlsx');
const ExcelJS = require('exceljs');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const { db, tx } = require('../../db');
const util = require('../util');
const perms = require('../permissions');
const { hrMasterDriveStore } = require('../hr-master-drive-store');

const EMPLOYEE_FIELDS = [
  'person_number','employee_name','position_name','job_title','invoice_job','employee_status','remarks','sponsor','sponsor_number',
  'business_unit_name','department_name','manager_name','manager_number','project_name','project_number','address_line_1','date_of_birth','age',
  'hire_date','termination_date','last_vacation','nationality','iqama_number','iqama_expiry_date','visa_occupation','iqama_occupation','arabic_name',
  'border_number','gosi_number','passport_number','passport_exp_date','gender','contract_type','contract_status','contract_duration','duration_unit',
  'manager_status','old_number','phone_number','email_address',
];

const HEADER_MAP = {
  personnumber: 'person_number', employeename: 'employee_name', positionname: 'position_name', jobtitle: 'job_title', invoicejob: 'invoice_job',
  employeestatus: 'employee_status', remarks: 'remarks', sponsor: 'sponsor', sponsornumber: 'sponsor_number', businessunitname: 'business_unit_name',
  departmentname: 'department_name', managername: 'manager_name', managernumber: 'manager_number', projectname: 'project_name', projectnumber: 'project_number',
  addressline1: 'address_line_1', dateofbirth: 'date_of_birth', age: 'age', hiredate: 'hire_date', terminationdate: 'termination_date',
  lastvacation: 'last_vacation', nationality: 'nationality', iqamanumber: 'iqama_number', iqamaexpirydate: 'iqama_expiry_date',
  visaoccupation: 'visa_occupation', iqamaoccupation: 'iqama_occupation', arabicname: 'arabic_name', bordernumber: 'border_number',
  gosinumber: 'gosi_number', passportnumber: 'passport_number', passportexpdate: 'passport_exp_date', gender: 'gender',
  contracttype: 'contract_type', contractstatus: 'contract_status', contractduration: 'contract_duration', durationunit: 'duration_unit',
  managerstatus: 'manager_status', oldnumber: 'old_number', phonenumber: 'phone_number', emailaddress: 'email_address',
  الموظف: 'employee_name', الاسم: 'employee_name', الاسمالكامل: 'employee_name',
  الرقم: 'person_number', الرقمالوظيفي: 'person_number', الهوية: 'person_number', رقمالهوية: 'person_number',
  المشروع: 'project_name', المسمى: 'position_name', المسمىالوظيفي: 'position_name', الحالة: 'employee_status',
};
const activeMasterPreviews = new Set();

function normalizeHeader(value) {
  return String(value || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function excelSerialToDate(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return null;
  const d = new Date(Date.UTC(1899, 11, 30 + n));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function normalizeDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  if (/^\d{5,6}$/.test(raw)) return excelSerialToDate(raw);
  let m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(raw);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    const day = a > 12 ? a : b > 12 ? b : a;
    const month = a > 12 ? b : b > 12 ? a : b;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function calculateAge(dateOfBirth) {
  if (!dateOfBirth) return '';
  const d = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const beforeBirthday = now.getUTCMonth() < d.getUTCMonth()
    || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate());
  if (beforeBirthday) age--;
  return age >= 0 ? String(age) : '';
}

function readWorkbook(buffer, filename) {
  if (/\.csv$/i.test(filename)) return XLSX.read(buffer.toString('utf8'), { type: 'string', cellDates: true, raw: false });
  return XLSX.read(buffer, { type: 'buffer', cellDates: true, raw: false, dense: true });
}

function findEmployeeSheet(buffer, filename) {
  const workbook = readWorkbook(buffer, filename);
  if (!workbook.SheetNames.length) throw util.badRequest('لا يحتوي الملف على ورقة بيانات.');
  const PERSON_NUMBER_HEADERS = new Set([
    'personnumber', 'الرقم', 'الرقمالوظيفي', 'الهوية', 'رقمالهوية', 'employeeid',
  ]);
  for (const name of workbook.SheetNames) {
    const records = XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '', raw: false, range: 'A1:ZZ16' });
    if (records.some((record) => Object.keys(record).some((header) => PERSON_NUMBER_HEADERS.has(normalizeHeader(header))))) return name;
  }
  return workbook.SheetNames[0];
}

function parseRows(buffer, filename) {
  const sheetName = findEmployeeSheet(buffer, filename);
  const workbook = readWorkbook(buffer, filename);
  const records = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '', raw: false });
  if (!records.length) throw util.badRequest('الملف لا يحتوي على سجلات موظفين.');

  const mapped = records.map((record) => {
    const out = {};
    for (const [header, value] of Object.entries(record)) {
      const field = HEADER_MAP[normalizeHeader(header)];
      if (!field) continue;
      let text = value === null || value === undefined ? '' : String(value).trim();
      if (field === 'person_number' || field.endsWith('_number') || field.includes('iqama') || field.includes('passport') || field.includes('border') || field.includes('gosi')) {
        text = text.replace(/\.0$/, '');
      }
      if (['date_of_birth','hire_date','termination_date','last_vacation','iqama_expiry_date','passport_exp_date'].includes(field)) {
        text = normalizeDate(text) || '';
      }
      out[field] = text;
    }
    if (out.date_of_birth) out.age = calculateAge(out.date_of_birth);
    return out;
  });
  return { sheetName, records: mapped, filename };
}

function audit(ctx, action, section, projectNumber, personNumber, oldValue, newValue, status = 'success') {
  const now = Date.now();
  return db.prepare(`
    INSERT INTO hr_audit (at,username,name,user_id,action,section,project_number,person_number,entity_type,entity_id,old_value,new_value,status,ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(now, ctx.user.username, ctx.user.name, ctx.user.id, action, section, projectNumber || null, personNumber || null,
    section, null, oldValue ? JSON.stringify(oldValue) : null, newValue ? JSON.stringify(newValue) : null, status, ctx.ip);
}

async function hrProjectPermissions(user) {
  if (!user) return new Map();
  if (user.role === perms.ROLES.ADMIN || user.isOwner) return null;
  const rows = await db.prepare(`
    SELECT * FROM user_hr_project_permissions WHERE user_id = ?
  `).all(user.id);
  return new Map(rows.map((r) => [r.project_number, r]));
}

async function allowedProjects(user, requested) {
  const all = await hrProjectPermissions(user);
  if (all === null) {
    const rows = await db.prepare(`SELECT project_number, project_name FROM hr_projects WHERE active = 1 ORDER BY project_name, project_number`).all();
    const extras = await db.prepare(`SELECT DISTINCT project_number, project_name FROM hr_employees WHERE project_number IS NOT NULL AND project_number <> ''`).all();
    const map = new Map(rows.map((r) => [r.project_number, r.project_name]));
    extras.forEach((r) => map.set(r.project_number, r.project_name || r.project_number));
    const numbers = [...map.keys()];
    if (!requested) return numbers;
    const wanted = String(requested).split(',').map((s) => s.trim()).filter(Boolean);
    return wanted.filter((n) => map.has(n));
  }
  const numbers = [...all.keys()].filter((n) => all.get(n).can_view);
  if (!requested) return numbers;
  const wanted = String(requested).split(',').map((s) => s.trim()).filter(Boolean);
  return wanted.filter((n) => numbers.includes(n));
}

async function canProjectAction(user, projectNumber, action) {
  if (!projectNumber) return false;
  if (user.role === perms.ROLES.ADMIN || user.isOwner) return true;
  const row = await db.prepare(`
    SELECT * FROM user_hr_project_permissions WHERE user_id = ? AND project_number = ?
  `).get(user.id, projectNumber);
  if (!row) return false;
  if (action === 'view') return !!row.can_view;
  if (action === 'edit') return !!row.can_edit;
  if (action === 'upload') return !!row.can_upload;
  if (action === 'approve') return !!row.can_approve;
  if (action === 'restore') return !!row.can_restore;
  if (action === 'manage_settings') return !!row.can_manage_settings;
  return false;
}

function projectFilter(projects) {
  if (!projects.length) return { sql: '1 = 0', args: [] };
  return { sql: `project_number IN (${projects.map(() => '?').join(',')})`, args: projects };
}

function cryptoRandomId() {
  return crypto.randomBytes(12).toString('hex');
}

async function processMasterPreview({ versionId, tempPath, projectNumber, ctx }) {
  try {
    const filename = path.basename(tempPath);
    const parsed = parseRows(fs.readFileSync(tempPath), filename);
    const scopeNames = new Set();
    if (projectNumber) {
      scopeNames.add(String(projectNumber));
      const scopeProject = db.prepare('SELECT project_name FROM hr_projects WHERE project_number = ?').get(projectNumber);
      if (scopeProject && scopeProject.project_name) scopeNames.add(scopeProject.project_name);
    }
    const records = projectNumber
      ? parsed.records.filter((row) => scopeNames.has(row.project_number) || scopeNames.has(row.project_name) || row.project_name === String(projectNumber))
      : parsed.records;
    if (projectNumber && !records.length) {
      throw util.badRequest(`لا يحتوي الملف على سجلات للمشروع ${projectNumber}.`);
    }
    if (!records.some((row) => row.person_number)) {
      throw util.badRequest('العمود PERSON_NUMBER مطلوب ولا يحتوي الملف على أرقام موظفين.');
    }
    const counts = new Map();
    for (const row of records) {
      if (row.person_number) counts.set(row.person_number, (counts.get(row.person_number) || 0) + 1);
    }
    const duplicateRecords = [...counts.entries()].filter(([, count]) => count > 1).map(([number]) => number);
    const invalidRecords = records
      .filter((row, index) => !row.person_number || !row.employee_name)
      .slice(0, 500)
      .map((row, index) => ({ row: index + 2, personNumber: row.person_number || '', reason: 'PERSON_NUMBER أو EMPLOYEE_NAME مفقود' }));
    const invalidCount = records.filter((row) => !row.person_number || !row.employee_name).length;
    const validRows = records.filter((row) => row.person_number);
    const unique = new Map(validRows.map((row) => [row.person_number, row]));
    if (projectNumber) {
      const scopeProject = db.prepare('SELECT project_name FROM hr_projects WHERE project_number = ?').get(projectNumber);
      for (const row of unique.values()) {
        row.project_number = String(projectNumber);
        if (scopeProject && scopeProject.project_name && !row.project_name) row.project_name = scopeProject.project_name;
      }
    }
    const current = await db.prepare(`SELECT * FROM hr_employees`).all();
    const activeVersion = await db.prepare(`
      SELECT id,file_name,approved_at,scope_project_number FROM hr_master_versions
      WHERE status = 'approved' ORDER BY approved_at DESC LIMIT 1
    `).get();
    const canUseVersionBaseline = activeVersion && (
      projectNumber
        ? !activeVersion.scope_project_number || activeVersion.scope_project_number === String(projectNumber)
        : !activeVersion.scope_project_number
    );
    const baselineRows = canUseVersionBaseline
      ? await db.prepare(`SELECT person_number,row_data FROM hr_master_rows WHERE version_id = ?`).all(activeVersion.id)
      : [];
    const currentBaseline = current.filter((row) => !projectNumber || row.project_number === String(projectNumber));
    const baselineMap = canUseVersionBaseline
      ? new Map(baselineRows
        .map((stored) => [stored.person_number, JSON.parse(stored.row_data)])
        .filter(([, row]) => !projectNumber || row.project_number === String(projectNumber)))
      : new Map(currentBaseline.map((row) => [row.person_number, row]));

    let newCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    const newEmployees = [];
    const updatedEmployees = [];
    for (const [number, row] of unique) {
      const old = baselineMap.get(number);
      if (!old) {
        newCount++;
        if (newEmployees.length < 500) newEmployees.push({ personNumber: number, category: 'new', changes: [] });
      } else {
        const fieldChanges = [];
        for (const field of EMPLOYEE_FIELDS) {
          const oldValue = old[field] === null || old[field] === undefined ? '' : String(old[field]);
          const newValue = row[field] === null || row[field] === undefined ? '' : String(row[field]);
          if (oldValue !== newValue && fieldChanges.length < 500) fieldChanges.push({ field, oldValue, newValue });
        }
        if (fieldChanges.length) {
          updatedCount++;
          if (updatedEmployees.length < 500) updatedEmployees.push({ personNumber: number, employeeName: row.employee_name || old.employee_name, category: 'updated', changes: fieldChanges });
        } else {
          unchangedCount++;
        }
      }
    }
    const missingEmployees = [];
    let missingCount = 0;
    for (const row of baselineMap.values()) {
      if (!unique.has(row.person_number)) {
        missingCount++;
        if (missingEmployees.length < 500) missingEmployees.push({ personNumber: row.person_number, employeeName: row.employee_name || row.arabic_name || '', category: 'missing' });
      }
    }

    const report = {
      status: 'ready',
      sheetName: parsed.sheetName,
      newEmployees,
      updatedEmployees,
      newEmployeeCount: newCount,
      updatedEmployeeCount: updatedCount,
      unchangedCount,
      comparisonBaseline: canUseVersionBaseline ? {
        type: 'approved_version',
        versionId: activeVersion.id,
        fileName: activeVersion.file_name,
        approvedAt: activeVersion.approved_at,
        scopeProjectNumber: activeVersion.scope_project_number || null,
      } : { type: 'current_employees' },
      scopeProjectNumber: projectNumber || null,
      missingEmployees,
      missingEmployeeCount: missingCount,
      duplicateRecords: duplicateRecords.slice(0, 500),
      duplicateRecordCount: duplicateRecords.length,
      invalidRecords,
      invalidRecordCount: invalidCount,
    };
    await tx(async () => {
      await db.prepare(`DELETE FROM hr_master_rows WHERE version_id = ?`).run(versionId);
      const rows = [...unique.values()];
      for (let offset = 0; offset < rows.length; offset += 200) {
        const batch = rows.slice(offset, offset + 200);
        const values = batch.flatMap((row) => [versionId, row.person_number, JSON.stringify(row)]);
        const placeholders = batch.map(() => '(?, ?, ?)').join(', ');
        await db.prepare(`INSERT INTO hr_master_rows (version_id,person_number,row_data) VALUES ${placeholders}`).run(...values);
      }
      await db.prepare(`
        UPDATE hr_master_versions SET employee_count=?,new_count=?,updated_count=?,unchanged_count=?,missing_count=?,
        duplicate_count=?,invalid_count=?,change_report=?,file_data=NULL WHERE id=?
      `).run(unique.size, newCount, updatedCount, unchangedCount, missingCount, duplicateRecords.length, invalidCount, JSON.stringify(report), versionId);
    });
    await audit(ctx, 'upload_master_data', 'hr-master', projectNumber, null, null, { fileName: path.basename(tempPath), versionId });
  } finally {
    try { fs.unlinkSync(tempPath); } catch (_) {}
  }
}

function scheduleMasterPreview(args) {
  const versionId = Number(args.versionId);
  if (activeMasterPreviews.has(versionId)) return false;
  activeMasterPreviews.add(versionId);
  setImmediate(() => {
    processMasterPreview(args)
      .catch(async (err) => {
        console.error(`[hr-master] Preview processing failed for version ${versionId}.`);
        await db.prepare(`UPDATE hr_master_versions SET change_report = ? WHERE id = ?`)
          .run(JSON.stringify({ status: 'error', message: err.message || 'تعذر معالجة الملف.' }), versionId)
          .catch(() => console.error(`[hr-master] Could not record processing error for version ${versionId}.`));
        try { fs.unlinkSync(args.tempPath); } catch (_) {}
      })
      .finally(() => activeMasterPreviews.delete(versionId));
  });
  return true;
}

async function employeeDetail(personNumber) {
  return db.prepare(`SELECT * FROM hr_employees WHERE person_number = ?`).get(personNumber);
}

module.exports = (route) => {
  route('GET', '/api/hr/user-project-permissions/:id', { action: 'user.manage' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    if (id === ctx.user.id) throw util.forbidden('لا يمكنك عرض أو تغيير صلاحيات مشروعك عبر هذه العملية.');
    const target = await db.prepare(`SELECT id, name, role, allowed_sections FROM users WHERE id = ?`).get(id);
    if (!target) throw util.notFound('المستخدم غير موجود.');
    const rows = await db.prepare(`SELECT * FROM user_hr_project_permissions WHERE user_id = ? ORDER BY project_number`).all(id);
    const tabs = await db.prepare(`SELECT tab_key FROM user_hr_tabs WHERE user_id = ?`).all(id);
    return { projects: rows, tabs: tabs.map((r) => r.tab_key) };
  });

  route('PUT', '/api/hr/user-project-permissions/:id', { action: 'user.manage' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    if (id === ctx.user.id) throw util.forbidden('لا يمكنك منح نفسك صلاحيات.');
    const target = await db.prepare(`SELECT id, name, role, is_owner FROM users WHERE id = ?`).get(id);
    if (!target) throw util.notFound('المستخدم غير موجود.');
    if (target.is_owner) throw util.forbidden('لا يمكن تعديل صلاحيات مدير نظام محمي.');
    if (target.role === perms.ROLES.ADMIN && ctx.user.role !== perms.ROLES.ADMIN) {
      throw util.forbidden('لا يمكنك تعديل صلاحيات مدير أعلى.');
    }
    const body = await ctx.json();
    const projects = Array.isArray(body.projects) ? body.projects : [];
    const tabs = Array.isArray(body.tabs) ? [...new Set(body.tabs.map((t) => util.cleanStr(t, 30)).filter(Boolean))] : [];
    await tx(async () => {
      await db.prepare(`DELETE FROM user_hr_project_permissions WHERE user_id = ?`).run(id);
      await db.prepare(`DELETE FROM user_hr_tabs WHERE user_id = ?`).run(id);
      for (const project of projects) {
        const projectNumber = util.cleanStr(project.projectNumber, 100);
        if (!projectNumber) continue;
        if (!(ctx.user.role === perms.ROLES.ADMIN || ctx.user.isOwner)) {
          if (!(await canProjectAction(ctx.user, projectNumber, 'manage_settings'))) throw util.forbidden(`ليست لديك صلاحية إدارة المشروع ${projectNumber}.`);
        }
        await db.prepare(`
          INSERT INTO user_hr_project_permissions
          (user_id,project_number,can_view,can_edit,can_upload,can_approve,can_restore,can_manage_settings,updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, projectNumber, project.canView ? 1 : 0, project.canEdit ? 1 : 0, project.canUpload ? 1 : 0,
          project.canApprove ? 1 : 0, project.canRestore ? 1 : 0, project.canManageSettings ? 1 : 0, Date.now());
        await db.prepare(`INSERT OR IGNORE INTO hr_projects (project_number,project_name,active,created_at,updated_at)
          SELECT ?, COALESCE(MAX(project_name), ?), 1, ?, ? FROM hr_employees WHERE project_number = ?`)
          .run(projectNumber, projectNumber, Date.now(), Date.now(), projectNumber);
      }
      for (const tab of tabs) {
        await db.prepare(`INSERT INTO user_hr_tabs (user_id,tab_key) VALUES (?, ?)`).run(id, tab);
      }
    });
    await audit(ctx, 'update_hr_permissions', 'hr-permissions', null, null, null, { projects, tabs });
    return { success: true };
  });
  route('GET', '/api/hr/projects', {}, async (ctx) => {
    if (!perms.canSection(ctx.user, 'hr')) throw util.forbidden();
    const projects = await allowedProjects(ctx.user);
    const rows = await db.prepare(`SELECT project_number, project_name FROM hr_projects WHERE active = 1 ORDER BY project_name, project_number`).all();
    const names = new Map(rows.map((r) => [r.project_number, r.project_name]));
    const extras = await db.prepare(`SELECT DISTINCT project_number, project_name FROM hr_employees WHERE project_number IS NOT NULL AND project_number <> ''`).all();
    extras.forEach((r) => names.set(r.project_number, r.project_name || r.project_number));
    return { projects: projects.map((number) => ({ projectNumber: number, projectName: names.get(number) || number })) };
  });

  route('GET', '/api/hr/dashboard', {}, async (ctx) => {
    if (!perms.can(ctx.user, 'hr.view')) throw util.forbidden();
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    const employeeCounts = await db.prepare(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN employee_status IS NOT NULL AND LOWER(employee_status) LIKE '%active%' THEN 1 ELSE 0 END) AS active_count,
             SUM(CASE WHEN employee_status IS NOT NULL AND LOWER(employee_status) NOT LIKE '%active%' THEN 1 ELSE 0 END) AS inactive_count
      FROM hr_employees WHERE ${pf.sql}
    `).get(...pf.args);
    const contractEnd = await db.prepare(`
      SELECT COUNT(*) AS c FROM hr_contract_records
      WHERE ${pf.sql} AND contract_end_date IS NOT NULL
        AND contract_end_date >= ? AND contract_end_date <= ?
    `).get(...pf.args, new Date().toISOString().slice(0,10), new Date(Date.now()+90*86400000).toISOString().slice(0,10));
    const expiredContracts = await db.prepare(`
      SELECT COUNT(*) AS c FROM hr_contract_records
      WHERE ${pf.sql} AND contract_end_date IS NOT NULL AND contract_end_date < ?
    `).get(...pf.args, new Date().toISOString().slice(0,10));
    const oraclePending = await db.prepare(`
      SELECT COUNT(*) AS c FROM hr_oracle_transactions WHERE ${pf.sql} AND status = 'pending'
    `).get(...pf.args);
    const latest = await db.prepare(`
      SELECT * FROM hr_master_versions WHERE status = 'approved' ORDER BY approved_at DESC LIMIT 1
    `).get();
    return {
      totalEmployees: employeeCounts?.total || 0,
      activeEmployees: employeeCounts?.active_count || 0,
      inactiveEmployees: employeeCounts?.inactive_count || 0,
      totalProjects: projects.length,
      contractsExpiring: contractEnd?.c || 0,
      contractsExpired: expiredContracts?.c || 0,
      oraclePending: oraclePending?.c || 0,
      latestMasterData: latest ? {
        fileName: latest.file_name,
        uploadedName: latest.uploaded_name,
        approvedName: latest.approved_name,
        approvedAt: latest.approved_at,
      } : null,
    };
  });

  route('GET', '/api/hr/employees', {}, async (ctx) => {
    if (!perms.can(ctx.user, 'hr.employee.view')) throw util.forbidden();
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    const search = util.cleanStr(ctx.query.q, 120).toLowerCase();
    let sql = `SELECT * FROM hr_employees WHERE ${pf.sql}`;
    const args = [...pf.args];
    if (search) {
      sql += ` AND (LOWER(person_number) LIKE ? OR LOWER(COALESCE(employee_name,'')) LIKE ? OR LOWER(COALESCE(arabic_name,'')) LIKE ? OR LOWER(COALESCE(iqama_number,'')) LIKE ?)`;
      args.push(`%${search}%`,`%${search}%`,`%${search}%`,`%${search}%`);
    }
    sql += ' ORDER BY employee_name, person_number LIMIT 1000';
    return { employees: await db.prepare(sql).all(...args) };
  });

  route('GET', '/api/hr/employees/:personNumber', {}, async (ctx) => {
    const employee = await employeeDetail(ctx.params.personNumber);
    if (!employee) throw util.notFound('الموظف غير موجود.');
    if (!(await canProjectAction(ctx.user, employee.project_number, 'view'))) throw util.forbidden();
    const [warnings, leaves, oracle, contracts, documents] = await Promise.all([
      db.prepare(`SELECT * FROM hr_warnings WHERE person_number = ? ORDER BY created_at DESC`).all(employee.person_number),
      db.prepare(`SELECT * FROM hr_leaves WHERE person_number = ? ORDER BY created_at DESC`).all(employee.person_number),
      db.prepare(`SELECT * FROM hr_oracle_transactions WHERE person_number = ? ORDER BY created_at DESC`).all(employee.person_number),
      db.prepare(`SELECT * FROM hr_contract_records WHERE person_number = ? ORDER BY updated_at DESC`).all(employee.person_number),
      db.prepare(`SELECT * FROM hr_documents WHERE person_number = ? AND archived = 0 ORDER BY created_at DESC`).all(employee.person_number),
    ]);
    return { employee, warnings, leaves, oracle, contracts, documents };
  });

  route('PATCH', '/api/hr/employees/:personNumber', { action: 'hr.employee.edit' }, async (ctx) => {
    const personNumber = ctx.params.personNumber;
    const existing = await employeeDetail(personNumber);
    if (!existing) throw util.notFound('الموظف غير موجود.');
    if (!(await canProjectAction(ctx.user, existing.project_number, 'edit'))) throw util.forbidden();
    const body = await ctx.json();
    const allowed = new Set(EMPLOYEE_FIELDS.filter((k) => k !== 'person_number'));
    const updates = [];
    const args = [];
    for (const [key, value] of Object.entries(body)) {
      if (!allowed.has(key)) continue;
      if (key.includes('date') || key.endsWith('_date') || key === 'date_of_birth') {
        updates.push(`${key} = ?`);
        args.push(normalizeDate(value));
      } else {
        updates.push(`${key} = ?`);
        args.push(value === null ? null : String(value).trim());
      }
    }
    if (!updates.length) return { success: true };
    if (body.date_of_birth !== undefined) {
      updates.push('age = ?');
      args.push(calculateAge(normalizeDate(body.date_of_birth)));
    }
    updates.push('updated_at = ?');
    args.push(Date.now(), personNumber);
    await db.prepare(`UPDATE hr_employees SET ${updates.join(', ')} WHERE person_number = ?`).run(...args);
    await audit(ctx, 'edit_employee', 'hr-employees', existing.project_number, personNumber, existing, body);
    return { success: true };
  });

  route('GET', '/api/hr/master/versions', {}, async (ctx) => {
    if (!perms.can(ctx.user, 'hr.master.view')) throw util.forbidden();
    const rows = await db.prepare(`SELECT id,file_name,status,uploaded_name,approved_name,uploaded_at,approved_at,employee_count,new_count,updated_count,unchanged_count,missing_count,duplicate_count,invalid_count,archived_at,storage_status,file_sha256,scope_project_number,change_report FROM hr_master_versions ORDER BY uploaded_at DESC`).all();
    const versions = rows.map((row) => {
      let report = null;
      try { report = row.change_report ? JSON.parse(row.change_report) : null; } catch (_) { report = null; }
      const { change_report: _changeReport, ...version } = row;
      return {
        ...version,
        scopeProjectNumber: version.scope_project_number || null,
        processingStatus: report?.status || (version.status === 'approved' || version.status === 'archived' ? 'ready' : 'processing'),
        processingStartedAt: report?.status === 'processing' ? Number(report.retryStartedAt || version.uploaded_at) : null,
        processingError: report?.status === 'error' ? report.message || 'تعذر تحليل الملف.' : null,
      };
    });
    return { versions, hrDriveConfigured: hrMasterDriveStore.isConfigured() };
  });

  route('POST', '/api/hr/master/preview', { action: 'hr.master.upload' }, async (ctx) => {
    const projectNumber = ctx.query.project || ctx.query.projectNumber || '';
    if (projectNumber && !(await canProjectAction(ctx.user, projectNumber, 'upload'))) throw util.forbidden();
    const { fields, files } = await ctx.multipart();
    if (!files.length) throw util.badRequest('اختر ملف Excel أو CSV للرفع.');
    const file = files[0];
    const allowedName = /\.(xlsx|xls|csv)$/i.test(file.filename);
    if (!allowedName) throw util.badRequest('الصيغة المدعومة لملف MASTER DATA هي Excel أو CSV فقط.');
    const now = Date.now();
    const tempDir = path.join(config.UPLOADS_DIR, 'hr-master');
    fs.mkdirSync(tempDir, { recursive: true });
    const tempName = `${now}-${cryptoRandomId()}-${path.basename(file.filename).replace(/[^a-zA-Z0-9._-]/g,'_')}`;
    const tempPath = path.join(tempDir, tempName);
    fs.writeFileSync(tempPath, file.data);
    const fileSha256 = crypto.createHash('sha256').update(file.data).digest('hex');
    const info = await db.prepare(`
      INSERT INTO hr_master_versions (file_name,status,uploaded_by,uploaded_name,uploaded_at,employee_count,new_count,updated_count,unchanged_count,missing_count,duplicate_count,invalid_count,change_report,file_data,storage_status,file_sha256,scope_project_number)
      VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'pending', ?, ?)
    `).run(file.filename, ctx.user.id, ctx.user.name, now, 0, 0, 0, 0, 0, 0, 0, JSON.stringify({ status: 'processing' }), fileSha256, projectNumber || null);
    const versionId = Number(info.lastInsertRowid);
    let storedFile;
    try {
      storedFile = await hrMasterDriveStore.uploadVersion({
        versionId,
        filename: file.filename,
        buffer: file.data,
        contentType: file.mime,
        sha256: fileSha256,
      });
      await db.prepare(`UPDATE hr_master_versions SET storage_status = ?, storage_file_id = ?, storage_path = ? WHERE id = ?`)
        .run(storedFile.status, storedFile.fileId, storedFile.path, versionId);
    } catch (err) {
      console.error('[hr-master] Google Drive upload failed:', err.code || err.message || 'unknown error');
      await db.prepare(`UPDATE hr_master_versions SET storage_status = 'failed', change_report = ? WHERE id = ?`)
        .run(JSON.stringify({ status: 'error', message: `تعذر حفظ النسخة في مجلد HR على Google Drive: ${err.message || 'خطأ غير معروف'}` }), versionId);
      try { fs.unlinkSync(tempPath); } catch (_) {}
      throw new util.HttpError(503, `تعذر حفظ نسخة MASTER DATA في مجلد HR على Google Drive. لم يبدأ اعتماد النسخة. ${err.message || ''}`.trim(), 'hr_drive_upload_failed');
    }
    scheduleMasterPreview({ versionId, tempPath, projectNumber, ctx });
    return { versionId, status: 'processing', storageStatus: storedFile.status };
  });

  route('POST', '/api/hr/master/:id/reprocess', { action: 'hr.master.upload' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const version = await db.prepare(`
      SELECT id,file_name,status,uploaded_at,storage_status,storage_file_id,file_sha256,scope_project_number,change_report
      FROM hr_master_versions WHERE id = ?
    `).get(id);
    if (!version) throw util.notFound('نسخة MASTER DATA غير موجودة.');
    if (version.scope_project_number && !(await canProjectAction(ctx.user, version.scope_project_number, 'upload'))) throw util.forbidden();
    if (version.status !== 'draft' || version.storage_status !== 'stored' || !version.storage_file_id) {
      throw util.badRequest('لا يمكن إعادة معالجة نسخة MASTER DATA ما لم تكن محفوظة في Drive ومسودة.');
    }
    let report;
    try { report = version.change_report ? JSON.parse(version.change_report) : null; } catch (_) { report = null; }
    if (!report || !['processing', 'error'].includes(report.status)) {
      throw util.badRequest('يمكن إعادة معالجة النسخ العالقة أو التي فشلت فقط.');
    }
    if (activeMasterPreviews.has(id)) throw new util.HttpError(409, 'المعالجة ما زالت نشطة على الخادم.', 'hr_master_processing_active');
    if (report.status === 'processing' && Date.now() - Number(version.uploaded_at || 0) < 5 * 60 * 1000) {
      throw new util.HttpError(409, 'انتظر حتى تكتمل المعالجة الحالية قبل إعادة المحاولة.', 'hr_master_processing_recent');
    }

    const buf = await hrMasterDriveStore.downloadVersion(version.storage_file_id);
    const fileSha256 = crypto.createHash('sha256').update(buf).digest('hex');
    if (fileSha256 !== version.file_sha256) {
      throw new util.HttpError(409, 'تعذر التحقق من سلامة الملف المحفوظ في Drive.', 'hr_master_hash_mismatch');
    }
    const tempDir = path.join(config.UPLOADS_DIR, 'hr-master');
    fs.mkdirSync(tempDir, { recursive: true });
    const cleanName = path.basename(version.file_name || 'master-data.xlsx').replace(/[^a-zA-Z0-9._-]/g, '_');
    const tempPath = path.join(tempDir, `${Date.now()}-${cryptoRandomId()}-${cleanName}`);
    fs.writeFileSync(tempPath, buf);
    const claimedReport = JSON.stringify({ status: 'processing', retryStartedAt: Date.now(), retryToken: cryptoRandomId() });
    const claim = await db.prepare(`
      UPDATE hr_master_versions SET change_report = ?
      WHERE id = ? AND change_report = ? AND status = 'draft' AND storage_status = 'stored'
    `).run(claimedReport, id, version.change_report);
    if (claim.changes !== 1) {
      try { fs.unlinkSync(tempPath); } catch (_) {}
      throw new util.HttpError(409, 'تغيرت حالة النسخة أثناء إعادة المحاولة. حدّث الصفحة وحاول مجددًا.', 'hr_master_version_changed');
    }
    if (!scheduleMasterPreview({ versionId: id, tempPath, projectNumber: version.scope_project_number || '', ctx })) {
      await db.prepare(`UPDATE hr_master_versions SET change_report = ? WHERE id = ? AND change_report = ?`)
        .run(version.change_report, id, claimedReport);
      try { fs.unlinkSync(tempPath); } catch (_) {}
      throw new util.HttpError(409, 'المعالجة ما زالت نشطة على الخادم.', 'hr_master_processing_active');
    }
    return { versionId: id, status: 'processing', storageStatus: version.storage_status };
  });

  route('GET', '/api/hr/master/:id/status', {}, async (ctx) => {
    if (!perms.can(ctx.user, 'hr.master.view')) throw util.forbidden();
    const id = util.toInt(ctx.params.id);
    const version = await db.prepare(`SELECT id,file_name,status,employee_count,new_count,updated_count,unchanged_count,missing_count,duplicate_count,invalid_count,change_report,storage_status,file_sha256 FROM hr_master_versions WHERE id = ?`).get(id);
    if (!version) throw util.notFound('نسخة MASTER DATA غير موجودة.');
    let report = null;
    try { report = version.change_report ? JSON.parse(version.change_report) : null; } catch (_) { report = null; }
    const status = report?.status === 'processing'
      ? 'processing'
      : report?.status === 'error'
        ? 'error'
        : report?.status === 'ready'
          ? 'ready'
          : 'ready';
    return { versionId: id, status, storageStatus: version.storage_status, fileSha256: version.file_sha256, report: report || {} };
  });

  route('POST', '/api/hr/master/:id/approve', { action: 'hr.master.approve' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const version = await db.prepare(`SELECT * FROM hr_master_versions WHERE id = ?`).get(id);
    if (!version) throw util.notFound('نسخة MASTER DATA غير موجودة.');
    if (version.status === 'approved') throw util.badRequest('النسخة معتمدة بالفعل.');
    if (version.storage_status !== 'stored' || !version.storage_file_id) {
      throw util.badRequest('لا يمكن اعتماد نسخة لم تُحفظ بنجاح في مجلد HR على Google Drive.');
    }
    let report;
    try { report = version.change_report ? JSON.parse(version.change_report) : null; } catch (_) { report = null; }
    if (report?.status !== 'ready') throw util.badRequest('لا يمكن اعتماد نسخة قبل اكتمال المعاينة بنجاح.');
    const requestedProject = util.cleanStr(ctx.query.project || '', 100);
    if (version.scope_project_number && requestedProject && version.scope_project_number !== requestedProject) {
      throw util.badRequest('المشروع المحدد لا يطابق نطاق النسخة.');
    }
    const projectNumber = version.scope_project_number || requestedProject;
    if (projectNumber && !(await canProjectAction(ctx.user, projectNumber, 'approve'))) throw util.forbidden();
    const rows = await db.prepare(`SELECT * FROM hr_master_rows WHERE version_id = ?`).all(id);
    await tx(async () => {
      await db.prepare(`UPDATE hr_master_versions SET status = 'archived', archived_at = ? WHERE status = 'approved'`).run(Date.now());
      await db.prepare(`UPDATE hr_master_versions SET status = 'approved', approved_by = ?, approved_name = ?, approved_at = ? WHERE id = ?`).run(ctx.user.id, ctx.user.name, Date.now(), id);
      for (const stored of rows) {
        const row = JSON.parse(stored.row_data);
        const existing = await db.prepare(`SELECT id FROM hr_employees WHERE person_number = ?`).get(row.person_number);
        const now = Date.now();
        if (existing) {
          const sets = EMPLOYEE_FIELDS.filter((k) => k !== 'person_number').map((k) => `${k} = ?`).join(', ');
          await db.prepare(`UPDATE hr_employees SET ${sets}, missing_review = 0, source_version_id = ?, updated_at = ? WHERE person_number = ?`)
            .run(...EMPLOYEE_FIELDS.filter((k) => k !== 'person_number').map((k) => row[k] === undefined ? null : row[k]), id, now, row.person_number);
        } else {
          const cols = EMPLOYEE_FIELDS.join(', ');
          const vals = EMPLOYEE_FIELDS.map(() => '?').join(', ');
          await db.prepare(`INSERT INTO hr_employees (${cols},missing_review,source_version_id,created_at,updated_at) VALUES (${vals},0,?,?,?)`)
            .run(...EMPLOYEE_FIELDS.map((k) => row[k] === undefined ? null : row[k]), id, now, now);
        }
        if (row.project_number) {
          await db.prepare(`INSERT OR IGNORE INTO hr_projects (project_number,project_name,active,created_at,updated_at) VALUES (?, ?, 1, ?, ?)`)
            .run(row.project_number, row.project_name || row.project_number, now, now);
        }
      }
      if (projectNumber) {
        await db.prepare(`UPDATE hr_employees SET missing_review = 1 WHERE project_number = ? AND person_number NOT IN (SELECT person_number FROM hr_master_rows WHERE version_id = ?)`).run(projectNumber, id);
      } else {
        await db.prepare(`UPDATE hr_employees SET missing_review = 1 WHERE person_number NOT IN (SELECT person_number FROM hr_master_rows WHERE version_id = ?)`).run(id);
      }
    });
    await audit(ctx, 'approve_master_data', 'hr-master', projectNumber, null, { versionId: id }, { status: 'approved' });
    return { success: true, employeeCount: rows.length };
  });

  route('POST', '/api/hr/master/:id/restore', { action: 'hr.master.restore' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const version = await db.prepare(`SELECT * FROM hr_master_versions WHERE id = ?`).get(id);
    if (!version) throw util.notFound('نسخة MASTER DATA غير موجودة.');
    if (!['approved', 'archived'].includes(version.status)) throw util.badRequest('لا يمكن استعادة نسخة غير معتمدة سابقًا.');
    const requestedProject = util.cleanStr(ctx.query.project || '', 100);
    if (version.scope_project_number && requestedProject && version.scope_project_number !== requestedProject) {
      throw util.badRequest('المشروع المحدد لا يطابق نطاق النسخة.');
    }
    const projectNumber = version.scope_project_number || requestedProject;
    if (projectNumber && !(await canProjectAction(ctx.user, projectNumber, 'restore'))) throw util.forbidden();
    const rows = await db.prepare(`SELECT * FROM hr_master_rows WHERE version_id = ?`).all(id);
    await tx(async () => {
      await db.prepare(`UPDATE hr_master_versions SET status = 'archived', archived_at = ? WHERE status = 'approved'`).run(Date.now());
      await db.prepare(`UPDATE hr_master_versions SET status = 'approved', approved_by = ?, approved_name = ?, approved_at = ? WHERE id = ?`).run(ctx.user.id, ctx.user.name, Date.now(), id);
      for (const stored of rows) {
        const row = JSON.parse(stored.row_data);
        const existing = await db.prepare(`SELECT id FROM hr_employees WHERE person_number = ?`).get(row.person_number);
        const now = Date.now();
        if (existing) {
          const sets = EMPLOYEE_FIELDS.filter((k) => k !== 'person_number').map((k) => `${k} = ?`).join(', ');
          await db.prepare(`UPDATE hr_employees SET ${sets}, missing_review = 0, source_version_id = ?, updated_at = ? WHERE person_number = ?`)
            .run(...EMPLOYEE_FIELDS.filter((k) => k !== 'person_number').map((k) => row[k] === undefined ? null : row[k]), id, now, row.person_number);
        }
      }
    });
    await audit(ctx, 'restore_master_data', 'hr-master', projectNumber, null, null, { versionId: id });
    return { success: true };
  });

  route('POST', '/api/hr/warnings', { action: 'hr.warning.create' }, async (ctx) => {
    const body = await ctx.json();
    if (!(await canProjectAction(ctx.user, body.projectNumber, 'edit'))) throw util.forbidden();
    const person = await employeeDetail(util.cleanStr(body.personNumber, 100));
    if (!person || person.project_number !== body.projectNumber) throw util.badRequest('الموظف غير موجود في المشروع المحدد.');
    const now = Date.now();
    const info = await db.prepare(`
      INSERT INTO hr_warnings (person_number,project_number,warning_type,reason,warning_date,details,status,oracle_status,template_status,created_by,created_name,created_at,updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'draft', 'pending', 'draft', ?, ?, ?, ?)
    `).run(person.person_number, body.projectNumber, util.requireStr(body.warningType, 'نوع الإنذار', 100), util.requireStr(body.reason, 'سبب الإنذار', 3000),
      util.cleanStr(body.warningDate, 20), util.optStr(body.details, 3000), ctx.user.id, ctx.user.name, now, now);
    const warningId = Number(info.lastInsertRowid);
    await db.prepare(`
      INSERT INTO hr_oracle_transactions (person_number,project_number,transaction_type,reference_id,status,internal_approval_status,details,created_by,created_name,created_at,updated_at)
      VALUES (?, ?, 'warning', ?, 'pending', 'draft', ?, ?, ?, ?, ?)
    `).run(person.person_number, body.projectNumber, warningId, util.optStr(body.reason, 3000), ctx.user.id, ctx.user.name, now, now);
    await audit(ctx, 'create_warning', 'hr-warnings', body.projectNumber, person.person_number, null, body);
    return { id: Number(info.lastInsertRowid), message: 'تم حفظ الإنذار كمسودة حتى اعتماد النموذج الرسمي.' };
  });

  route('GET', '/api/hr/warnings', {}, async (ctx) => {
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    return { warnings: await db.prepare(`SELECT * FROM hr_warnings WHERE ${pf.sql} ORDER BY created_at DESC`).all(...pf.args) };
  });

  route('GET', '/api/hr/warnings/:id/print', {}, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const warning = await db.prepare(`SELECT * FROM hr_warnings WHERE id = ?`).get(id);
    if (!warning) throw util.notFound('الإنذار غير موجود.');
    if (!(await canProjectAction(ctx.user, warning.project_number, 'view'))) throw util.forbidden();
    const employee = await employeeDetail(warning.person_number);
    if (!employee) throw util.notFound('بيانات الموظف غير موجودة.');
    const escHtml = (value) => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>إنذار موظف</title>
      <style>@page{size:A4;margin:12mm}body{font-family:Arial,sans-serif;color:#111;background:#fff} .sheet{width:190mm;min-height:270mm;border:1px solid #111;margin:auto;padding:10mm;direction:rtl}.title{text-align:center;font-weight:bold;font-size:20px;margin-bottom:16px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.row{border-bottom:1px solid #ccc;padding:6px}.label{font-weight:bold}.section{margin-top:14px}.signs{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:50px;text-align:center}.sign{border-top:1px solid #111;padding-top:6px}@media print{button{display:none}}</style></head>
      <body><div class="sheet"><button onclick="window.print()">طباعة / حفظ PDF</button><div class="title">WARNING NOTICE — ورقة إنذار</div>
      <div class="grid"><div class="row"><span class="label">التاريخ:</span> ${escHtml(warning.warning_date)}</div><div class="row"><span class="label">من:</span> SRACO</div><div class="row"><span class="label">الى:</span> ${escHtml(employee.employee_name || employee.arabic_name || '')}</div><div class="row"><span class="label">الرقم:</span> ${escHtml(employee.person_number)}</div><div class="row"><span class="label">الوظيفة:</span> ${escHtml(employee.job_title || employee.position_name || '')}</div></div>
      <div class="section"><b>نظراً لتأكد وقوع المخالفة التالية بتاريخ ${escHtml(warning.warning_date)}:</b><p>${escHtml(warning.warning_type)} — ${escHtml(warning.reason)}</p></div>
      ${warning.details ? `<div class="section"><b>تفاصيل الإجراء:</b><p>${escHtml(warning.details)}</p></div>` : ''}
      <div class="section"><b>القرار:</b><p>${escHtml(warning.details || warning.warning_type)}</p></div>
      <div class="section"><b>الأسباب:</b><p>${escHtml(warning.reason)}</p></div>
      <div class="section">وفي حال تكرار ارتكاب أي مخالفة سوف يتخذ في حقك الاجراء المناسب وذلك بموجب النظام المتبع.</div>
      <div class="signs"><div class="sign">توقيع الموظف</div><div class="sign">مدير المشروع</div><div class="sign">مدير الموارد البشرية</div></div></div></body></html>`;
    util.sendText(ctx.res, 200, html, 'text/html; charset=utf-8');
  });

  route('GET', '/api/hr/warnings/:id/xlsx', {}, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const warning = await db.prepare(`SELECT * FROM hr_warnings WHERE id = ?`).get(id);
    if (!warning) throw util.notFound('الإنذار غير موجود.');
    if (!(await canProjectAction(ctx.user, warning.project_number, 'view'))) throw util.forbidden();
    const employee = await employeeDetail(warning.person_number);
    if (!employee) throw util.notFound('بيانات الموظف غير موجودة.');
    const templatePath = path.join(__dirname, '../../public/templates/ورقة الانذار الجديد.xlsx');
    if (!fs.existsSync(templatePath)) throw util.notFound('نموذج الإنذار الرسمي غير متوفر.');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(templatePath);
    const sheet = workbook.getWorksheet('Sheet2') || workbook.worksheets[0];
    if (!sheet) throw util.notFound('ورقة النموذج غير موجودة.');
    const date = util.cleanStr(warning.warning_date, 20);
    sheet.getCell('C11').value = date;
    sheet.getCell('C13').value = 'SRACO';
    sheet.getCell('C15').value = employee.employee_name || employee.arabic_name || '';
    sheet.getCell('C17').value = employee.person_number || '';
    sheet.getCell('C19').value = employee.job_title || employee.position_name || '';
    sheet.getCell('A21').value = `After the investigations, you have been charged with the following offence on ${date}`;
    sheet.getCell('H21').value = `نظراً لتأكد وقوع المخالفة الموضحة فيما يلي بتاريخ ${date}`;
    const type = `${warning.warning_type || ''} ${warning.reason || ''}`.toLowerCase();
    const checkboxRows = [
      ['unexcused|غياب|absence',25],
      ['instruction|تعليمات|instuction|disobed',26],
      ['neglig|إهمال|careless',27],
      ['colleague|تشاجر|quarrel',28],
      ['punctual|متأخر|late',29],
      ['project|موقع|rule',30],
      ['damage|إتلاف|properties',31],
      ['site|مكان العمل|مغادرة',32],
      ['other|اخرى|أخرى',33],
    ];
    for (const [pattern,row] of checkboxRows) {
      if (new RegExp(pattern,'i').test(type)) {
        sheet.getCell(`A${row}`).value = '[  X  ]';
        sheet.getCell(`L${row}`).value = '[  X  ]';
      }
    }
    sheet.getCell('A36').value = warning.reason || '';
    sheet.getCell('H36').value = warning.reason || '';
    sheet.getCell('A35').value = warning.details || warning.warning_type || '';
    sheet.getCell('H35').value = warning.details || warning.warning_type || '';
    const now = Date.now();
    await db.prepare(`UPDATE hr_warnings SET template_status = 'official', updated_at = ? WHERE id = ?`).run(now, id);
    await audit(ctx, 'generate_warning_template', 'hr-warnings', warning.project_number, warning.person_number, null, { warningId: id, template: 'ورقة الانذار الجديد.xlsx' });
    const buffer = await workbook.xlsx.writeBuffer();
    ctx.res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`warning-${id}.xlsx`)}`,
      'Content-Length': buffer.length,
      'Cache-Control': 'private, no-store',
    });
    ctx.res.end(Buffer.from(buffer));
  });

  route('POST', '/api/hr/leaves', { action: 'hr.leave.create' }, async (ctx) => {
    const body = await ctx.json();
    if (!(await canProjectAction(ctx.user, body.projectNumber, 'edit'))) throw util.forbidden();
    const person = await employeeDetail(util.cleanStr(body.personNumber, 100));
    if (!person || person.project_number !== body.projectNumber) throw util.badRequest('الموظف غير موجود في المشروع المحدد.');
    const start = normalizeDate(body.startDate);
    const end = normalizeDate(body.endDate);
    if (!start || !end) throw util.badRequest('تواريخ الإجازة غير صحيحة.');
    const duration = Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1);
    const now = Date.now();
    const info = await db.prepare(`
      INSERT INTO hr_leaves (person_number,project_number,leave_type,start_date,end_date,duration_days,details,status,oracle_status,template_status,created_by,created_name,created_at,updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', 'pending', 'draft', ?, ?, ?, ?)
    `).run(person.person_number, body.projectNumber, util.requireStr(body.leaveType, 'نوع الإجازة', 100),
      start, end, duration, util.optStr(body.details, 3000), ctx.user.id, ctx.user.name, now, now);
    const leaveId = Number(info.lastInsertRowid);
    await db.prepare(`
      INSERT INTO hr_oracle_transactions (person_number,project_number,transaction_type,reference_id,status,internal_approval_status,details,created_by,created_name,created_at,updated_at)
      VALUES (?, ?, 'leave', ?, 'pending', 'draft', ?, ?, ?, ?, ?)
    `).run(person.person_number, body.projectNumber, leaveId, util.optStr(body.details, 3000), ctx.user.id, ctx.user.name, now, now);
    await audit(ctx, 'create_leave', 'hr-leaves', body.projectNumber, person.person_number, null, body);
    return { id: Number(info.lastInsertRowid), durationDays: duration, message: 'تم حفظ الإجازة كمسودة بانتظار اعتماد السياسة الرسمية.' };
  });

  route('GET', '/api/hr/leaves', {}, async (ctx) => {
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    return { leaves: await db.prepare(`SELECT * FROM hr_leaves WHERE ${pf.sql} ORDER BY created_at DESC`).all(...pf.args) };
  });

  route('PATCH', '/api/hr/contracts/:personNumber', { action: 'hr.contract.edit' }, async (ctx) => {
    const person = await employeeDetail(ctx.params.personNumber);
    if (!person) throw util.notFound('الموظف غير موجود.');
    if (!(await canProjectAction(ctx.user, person.project_number, 'edit'))) throw util.forbidden();
    const body = await ctx.json();
    const start = normalizeDate(body.contractStartDate);
    const end = normalizeDate(body.contractEndDate);
    if (!start && !end) throw util.badRequest('يرجى إدخال تاريخ بداية العقد أو تاريخ انتهائه.');
    const now = Date.now();
    await db.prepare(`
      INSERT INTO hr_contract_records (person_number,project_number,contract_start_date,contract_end_date,contract_type,contract_status,contract_duration,duration_unit,notes,updated_by,updated_name,created_at,updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(person.person_number, person.project_number, start, end,
      util.optStr(body.contractType, 100), util.optStr(body.contractStatus, 100), util.optStr(body.contractDuration, 100),
      util.optStr(body.durationUnit, 50), util.optStr(body.notes, 3000), ctx.user.id, ctx.user.name, now, now);
    await db.prepare(`UPDATE hr_employees SET contract_start_date = ?, contract_end_date = ?, contract_type = ?, contract_status = ?, contract_duration = ?, duration_unit = ?, updated_at = ? WHERE person_number = ?`)
      .run(start, end, util.optStr(body.contractType, 100), util.optStr(body.contractStatus, 100), util.optStr(body.contractDuration, 100), util.optStr(body.durationUnit, 50), now, person.person_number);
    await audit(ctx, 'edit_contract', 'hr-contracts', person.project_number, person.person_number, person, body);
    return { success: true };
  });

  route('GET', '/api/hr/contracts', {}, async (ctx) => {
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    const rows = await db.prepare(`SELECT * FROM hr_employees WHERE ${pf.sql} ORDER BY COALESCE(contract_end_date,'9999-12-31'), employee_name`).all(...pf.args);
    const today = new Date().toISOString().slice(0, 10);
    return { contracts: rows.map((row) => {
      const end = row.contract_end_date || row.termination_date;
      let remainingDays = null;
      if (end) remainingDays = Math.round((Date.parse(end) - Date.parse(today)) / 86400000);
      return { ...row, contractEndDate: end, remainingDays };
    }) };
  });

  route('GET', '/api/hr/oracle', {}, async (ctx) => {
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    return { transactions: await db.prepare(`SELECT * FROM hr_oracle_transactions WHERE ${pf.sql} ORDER BY created_at DESC`).all(...pf.args) };
  });

  route('POST', '/api/hr/oracle/:id/confirm', { action: 'hr.oracle.edit' }, async (ctx) => {
    const id = util.toInt(ctx.params.id);
    const transaction = await db.prepare(`SELECT * FROM hr_oracle_transactions WHERE id = ?`).get(id);
    if (!transaction) throw util.notFound('المعاملة غير موجودة.');
    if (!(await canProjectAction(ctx.user, transaction.project_number, 'edit'))) throw util.forbidden();
    const body = await ctx.json();
    const uploaded = body.uploaded === true;
    const now = Date.now();
    await db.prepare(`UPDATE hr_oracle_transactions SET status = ?, confirmed_by = ?, confirmed_name = ?, confirmed_at = ?, updated_at = ? WHERE id = ?`)
      .run(uploaded ? 'completed' : 'pending', uploaded ? ctx.user.id : null, uploaded ? ctx.user.name : null, uploaded ? now : null, now, id);
    await audit(ctx, 'confirm_oracle_upload', 'hr-oracle', transaction.project_number, transaction.person_number,
      { status: transaction.status }, { uploaded, status: uploaded ? 'completed' : 'pending' });
    return { success: true, status: uploaded ? 'completed' : 'pending' };
  });

  route('GET', '/api/hr/archive', {}, async (ctx) => {
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    const [versions, documents] = await Promise.all([
      db.prepare(`SELECT * FROM hr_master_versions WHERE status = 'archived' OR archived_at IS NOT NULL ORDER BY uploaded_at DESC`).all(),
      db.prepare(`SELECT * FROM hr_documents WHERE archived = 1 AND (${pf.sql}) ORDER BY created_at DESC`).all(...pf.args),
    ]);
    return { versions, documents };
  });

  route('GET', '/api/hr/reports', {}, async (ctx) => {
    if (!(await allowedProjects(ctx.user, ctx.query.projects)).length) return { report: { employeeCount: 0, warningCount: 0, leaveCount: 0, oraclePending: 0 } };
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    const employeeCount = await db.prepare(`SELECT COUNT(*) AS c FROM hr_employees WHERE ${pf.sql}`).get(...pf.args);
    const warningCount = await db.prepare(`SELECT COUNT(*) AS c FROM hr_warnings WHERE ${pf.sql}`).get(...pf.args);
    const leaveCount = await db.prepare(`SELECT COUNT(*) AS c FROM hr_leaves WHERE ${pf.sql}`).get(...pf.args);
    const oraclePending = await db.prepare(`SELECT COUNT(*) AS c FROM hr_oracle_transactions WHERE ${pf.sql} AND status = 'pending'`).get(...pf.args);
    return { report: { employeeCount: employeeCount.c, warningCount: warningCount.c, leaveCount: leaveCount.c, oraclePending: oraclePending.c } };
  });

  route('GET', '/api/hr/templates', {}, async () => {
    return { templates: [
      { key: 'warning', nameAr: 'قالب الإنذار الرسمي', nameEn: 'Official Warning Template', status: 'official', officialFileAvailable: true, message: 'النموذج «ورقة الانذار الجديد.xlsx» متوفر ومربوط بالبيانات الفعلية للموظف.' },
      { key: 'leave', nameAr: 'قالب الإجازة — مسودة', nameEn: 'Leave — Draft', status: 'draft', officialFileAvailable: false, message: '' },
    ] };
  });

  route('GET', '/api/hr/audit', {}, async (ctx) => {
    if (!perms.canSection(ctx.user, 'hr')) throw util.forbidden();
    const projects = await allowedProjects(ctx.user, ctx.query.projects);
    const pf = projectFilter(projects);
    const sql = projects.length
      ? `SELECT * FROM hr_audit WHERE project_number IN (${projects.map(() => '?').join(',')}) OR project_number IS NULL ORDER BY at DESC LIMIT 500`
      : `SELECT * FROM hr_audit WHERE 1 = 0`;
    return { audit: await db.prepare(sql).all(...projects) };
  });
};
