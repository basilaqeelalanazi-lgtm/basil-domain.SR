'use strict';

const ROLES = {
  ADMIN: 'admin',
  TECHNICIAN: 'technician',
  STAFF: 'staff',
  HR_MANAGER: 'hr_manager',
  HR_STAFF: 'hr_staff',
  HR_VIEWER: 'hr_viewer',
};

const ROLE_LABELS = {
  admin: 'مدير النظام',
  technician: 'فني',
  staff: 'موظف',
  hr_manager: 'مدير موارد بشرية',
  hr_staff: 'موظف موارد بشرية',
  hr_viewer: 'عارض موارد بشرية',
};

const MAX_WO_ATTACHMENTS = 4;
const MAX_WO_ATTACHMENTS_LIMIT = 50;

const SECTION_KEYS = ['dashboard', 'work-orders', 'contractors', 'contracts', 'visits', 'reports', 'activity', 'users', 'import-legacy', 'hr'];
const ADMIN_ONLY_SECTIONS = new Set(['users', 'import-legacy']);
const SECTION_SET = new Set(SECTION_KEYS);
const SECTION_APIS = [
  ['dashboard', /^\/api\/dashboard(?:\/|$)/],
  ['work-orders', /^\/api\/work-orders(?:\/|$)/],
  ['contractors', /^\/api\/(?:contractors|drive)(?:\/|$)/],
  ['contracts', /^\/api\/contracts(?:\/|$)/],
  ['visits', /^\/api\/visits(?:\/|$)/],
  ['reports', /^\/api\/reports(?:\/|$)/],
  ['activity', /^\/api\/activity(?:\/|$)/],
  ['users', /^\/api\/(?:users|sites)(?:\/|$)/],
  ['import-legacy', /^\/api\/legacy(?:\/|$)/],
  ['hr', /^\/api\/hr(?:\/|$)/],
];

function parseList(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(',');
  return raw.map((s) => String(s).trim()).filter(Boolean);
}

function normalizeAllowedSections(role, value, isOwner = false) {
  if (isOwner) return SECTION_KEYS.slice();
  const wanted = new Set(parseList(value).filter((k) => SECTION_SET.has(k)));
  return SECTION_KEYS.filter((k) => wanted.has(k) && (role === ROLES.ADMIN || !ADMIN_ONLY_SECTIONS.has(k)));
}

function deriveLegacySections({ role, isOwner = false, showDashboard = false, showContractors = false, showAdmin = false, hiddenSections = [] } = {}) {
  if (isOwner) return SECTION_KEYS.slice();
  const hidden = new Set(parseList(hiddenSections));
  let base;
  if (role === ROLES.ADMIN) {
    base = SECTION_KEYS.slice();
  } else if (role === ROLES.TECHNICIAN) {
    base = ['work-orders'];
  } else if (role === ROLES.STAFF) {
    base = ['work-orders'];
    if (showDashboard) base.push('dashboard');
    if (showContractors) base.push('contractors', 'contracts', 'visits');
    if (showAdmin) base.push('reports', 'activity');
  } else {
    base = [];
  }
  const allowed = new Set(base.filter((k) => !hidden.has(k)));
  return SECTION_KEYS.filter((k) => allowed.has(k) && (role === ROLES.ADMIN || !ADMIN_ONLY_SECTIONS.has(k)));
}

function allowedSections(user) {
  if (!user) return new Set();
  if (user.isOwner) return new Set(SECTION_KEYS);
  if (Array.isArray(user.allowedSections)) {
    return new Set(normalizeAllowedSections(user.role, user.allowedSections, false));
  }
  return new Set(deriveLegacySections(user));
}

function canSection(user, sectionKey) {
  return allowedSections(user).has(sectionKey);
}

function hiddenSectionBlock(user, pathname) {
  if (!user || user.isOwner) return false;
  const allowed = allowedSections(user);
  for (const [key, re] of SECTION_APIS) {
    if (re.test(pathname) && !allowed.has(key)) return true;
  }
  if (pathname === '/api/lookups' && ['work-orders', 'contractors', 'contracts', 'visits'].every((k) => !allowed.has(k))) return true;
  if (/^\/api\/attachments(?:\/|$)/.test(pathname) && ['work-orders', 'contractors', 'contracts', 'visits'].every((k) => !allowed.has(k))) return true;
  return false;
}

const ADMIN_ACTIONS = new Set([
  'wo.create', 'wo.edit', 'wo.delete', 'wo.archive', 'wo.status', 'wo.deliver', 'wo.note',
  'visit.create', 'visit.edit', 'visit.delete',
  'contractor.manage', 'contract.manage',
  'user.manage', 'user.create', 'user.disable', 'activity.view', 'activity.delete', 'export', 'backup', 'attach.upload', 'attach.delete', 'legacy.import', 'drive.sync',
  'hr.view','hr.employee.view','hr.employee.edit','hr.employee.create','hr.master.view','hr.master.upload','hr.master.preview','hr.master.approve','hr.master.restore','hr.master.edit',
  'hr.warning.view','hr.warning.create','hr.leave.view','hr.leave.create','hr.contract.view','hr.contract.edit','hr.oracle.view','hr.oracle.edit',
]);

function actionSet(user) {
  if (!user) return null;
  const allowed = allowedSections(user);
  if (user.role === ROLES.ADMIN) {
    if (user.isOwner) return ADMIN_ACTIONS;
    const set = new Set(ADMIN_ACTIONS);
    set.delete('user.create');
    set.delete('user.disable');
    if (user.canCreateUsers) set.add('user.create');
    if (user.canDisableUsers) set.add('user.disable');
    if (!allowed.has('activity')) {
      set.delete('activity.view');
      set.delete('activity.delete');
    }
    if (!allowed.has('users')) set.delete('user.manage');
    if (!allowed.has('import-legacy')) set.delete('legacy.import');
    return set;
  }
  if (user.role === ROLES.TECHNICIAN) {
    const set = new Set();
    if (allowed.has('work-orders')) {
      set.add('attach.upload');
      if (user.canDeleteWoAttachments) set.add('attach.delete');
    }
    if (allowed.has('activity')) set.add('activity.view');
    return set;
  }
  if (user.role === ROLES.STAFF) {
    const set = new Set(['wo.status', 'wo.note', 'attach.upload']);
    if (user.canCreateWo) set.add('wo.create');
    if (user.canEditWo) set.add('wo.edit');
    if (user.canDeliverWo) set.add('wo.deliver');
    if (user.canDeleteWoAttachments) set.add('attach.delete');
    if (allowed.has('activity')) set.add('activity.view');
    return set;
  }
  if (user.role === ROLES.HR_MANAGER || user.role === ROLES.HR_STAFF || user.role === ROLES.HR_VIEWER) {
    const set = new Set();
    if (allowed.has('hr')) {
      set.add('hr.view');
      set.add('hr.employee.view');
      set.add('hr.master.view');
      set.add('hr.oracle.view');
      set.add('hr.contract.view');
      set.add('hr.warning.view');
      set.add('hr.leave.view');
      if (user.role === ROLES.HR_MANAGER) {
        set.add('hr.employee.edit');
        set.add('hr.employee.create');
        set.add('hr.master.upload');
        set.add('hr.master.preview');
        set.add('hr.master.approve');
        set.add('hr.master.restore');
        set.add('hr.master.edit');
        set.add('hr.warning.create');
        set.add('hr.leave.create');
        set.add('hr.contract.edit');
        set.add('hr.oracle.edit');
      } else if (user.role === ROLES.HR_STAFF) {
        set.add('hr.employee.edit');
        set.add('hr.warning.create');
        set.add('hr.leave.create');
        set.add('hr.contract.edit');
        set.add('hr.master.upload');
        set.add('hr.master.preview');
      }
    }
    return set;
  }
  return new Set();
}

function can(user, action) {
  const set = actionSet(user);
  return !!set && set.has(action);
}

/** هل يملك المستخدم وصولاً لموقع معيّن (Eye / Dhahran)؟ */
function canSite(user, siteId) {
  if (!user) return false;
  if (user.role === ROLES.ADMIN) return true;
  return Array.isArray(user.allowedSites) && user.allowedSites.includes(siteId);
}

/** المواقع المسموحة للاستعلامات */
function allowedSites(user) {
  if (!user) return [];
  if (user.role === ROLES.ADMIN) return null; // كل المواقع
  return user.allowedSites || [];
}

function canCloseWo(user) {
  if (!user) return false;
  if (user.role === ROLES.ADMIN) return true;
  if (user.role === ROLES.STAFF) return !!user.canCloseWo;
  return false;
}

function workOrderAttachmentLimit(user) {
  if (!user) return 0;
  if (user.role === ROLES.ADMIN) return 0;
  const n = Number(user.maxWoAttachments);
  if (!Number.isInteger(n) || n < 1) return MAX_WO_ATTACHMENTS;
  return Math.min(n, MAX_WO_ATTACHMENTS_LIMIT);
}

function canReopenWo(user) {
  if (!user) return false;
  if (user.role === ROLES.ADMIN) return true;
  if (user.role === ROLES.STAFF) return !!user.canEditWo;
  return false;
}

function permissionsPayload(user) {
  const allowed = allowedSections(user);
  const allowedList = SECTION_KEYS.filter((k) => allowed.has(k));
  const hiddenList = SECTION_KEYS.filter((k) => !allowed.has(k));
  return {
    canCreateWo: can(user, 'wo.create'),
    canEditWo: can(user, 'wo.edit'),
    canDeleteWo: can(user, 'wo.delete'),
    canArchiveWo: can(user, 'wo.archive'),
    canStatus: can(user, 'wo.status'),
    canCloseWo: canCloseWo(user),
    canReopenWo: canReopenWo(user),
    canDeliver: can(user, 'wo.deliver'),
    canNote: can(user, 'wo.note'),
    canVisitCreate: can(user, 'visit.create'),
    canVisitEdit: can(user, 'visit.edit'),
    canVisitDelete: can(user, 'visit.delete'),
    canManageContractors: can(user, 'contractor.manage'),
    canManageContracts: can(user, 'contract.manage'),
    canManageUsers: can(user, 'user.manage') && allowed.has('users'),
    canCreateUsers: can(user, 'user.create') && allowed.has('users'),
    canDisableUsers: can(user, 'user.disable') && allowed.has('users'),
    canImportLegacy: can(user, 'legacy.import') && allowed.has('import-legacy'),
    canViewActivity: can(user, 'activity.view') && allowed.has('activity'),
    canDeleteActivity: can(user, 'activity.delete') && allowed.has('activity'),
    canExport: can(user, 'export'),
    canBackup: can(user, 'backup'),
    canUploadAttachments: can(user, 'attach.upload'),
    canDeleteAttachments: can(user, 'attach.delete'),
    canViewHr: can(user, 'hr.view'),
    canEditHrEmployees: can(user, 'hr.employee.edit'),
    canCreateHrEmployees: can(user, 'hr.employee.create'),
    canUploadMaster: can(user, 'hr.master.upload'),
    canApproveMaster: can(user, 'hr.master.approve'),
    canRestoreMaster: can(user, 'hr.master.restore'),
    canCreateWarnings: can(user, 'hr.warning.create'),
    canCreateLeaves: can(user, 'hr.leave.create'),
    canEditHrContracts: can(user, 'hr.contract.edit'),
    canEditOracle: can(user, 'hr.oracle.edit'),
    woOnly: user.role === ROLES.TECHNICIAN && allowed.size === 1 && allowed.has('work-orders'),
    showDashboard: allowed.has('dashboard'),
    showContractors: allowed.has('contractors') || allowed.has('contracts') || allowed.has('visits'),
    showAdmin: allowed.has('reports') || allowed.has('activity') || (user.role === ROLES.ADMIN && (allowed.has('users') || allowed.has('import-legacy'))),
    allowedSections: allowedList,
    hiddenSections: hiddenList,
    attachLimit: workOrderAttachmentLimit(user),
  };
}

const TECHNICIAN_GET = [
  /^\/api\/auth\/me$/,
  /^\/api\/lookups$/,
  /^\/api\/dashboard$/,
  /^\/api\/work-orders(?:\/\d+)?$/,
  /^\/api\/contractors(?:\/\d+(?:\/activity)?)?$/,
  /^\/api\/drive\/(?:status|files(?:\/[\w-]+\/content)?)$/,
  /^\/api\/contracts(?:\/\d+)?$/,
  /^\/api\/visits(?:\/(?:schedule|plans|\d+))?$/,
  /^\/api\/reports\/daily$/,
  /^\/api\/activity$/,
  /^\/api\/attachments\/\d+$/,
  /^\/api\/avatar\/\d+$/,
  /^\/api\/events(?:\/version)?$/,
];

function canAccess(user, method, pathname) {
  if (!user) return true;
  if (hiddenSectionBlock(user, pathname)) return false;
  if (user.role === ROLES.ADMIN) return true;
  if (user.role === ROLES.TECHNICIAN) {
    if (method === 'GET') return TECHNICIAN_GET.some((re) => re.test(pathname));
    if (method === 'POST') {
      return /^\/api\/auth\/(?:logout|password|avatar)$/.test(pathname)
        || (pathname === '/api/attachments' && canSection(user, 'work-orders'))
        || pathname === '/api/translate';
    }
    if (method === 'DELETE') {
      return pathname === '/api/auth/avatar'
        || (/^\/api\/attachments\/\d+$/.test(pathname) && canSection(user, 'work-orders'));
    }
    return false;
  }
  if (user.role === ROLES.STAFF) {
    return true;
  }
  if (user.role === ROLES.HR_MANAGER || user.role === ROLES.HR_STAFF || user.role === ROLES.HR_VIEWER) {
    return canSection(user, 'hr');
  }
  return false;
}

module.exports = {
  ROLES,
  ROLE_LABELS,
  MAX_WO_ATTACHMENTS,
  MAX_WO_ATTACHMENTS_LIMIT,
  SECTION_KEYS,
  ADMIN_ONLY_SECTIONS,
  normalizeAllowedSections,
  deriveLegacySections,
  allowedSections,
  canSection,
  can,
  canSite,
  allowedSites,
  canCloseWo,
  canReopenWo,
  workOrderAttachmentLimit,
  canAccess,
  permissionsPayload,
};
