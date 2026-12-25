'use strict';

const ROLES = {
  ADMIN: 'admin',
  TECHNICIAN: 'technician',
  STAFF: 'staff',
  STORE_MANAGER: 'store_manager',
};

const ROLE_LABELS = {
  admin: 'مدير النظام',
  technician: 'فني',
  staff: 'موظف',
  store_manager: 'رئيس المستودع',
};

const MAX_WO_ATTACHMENTS = 4;
const MAX_WO_ATTACHMENTS_LIMIT = 50;

const SECTION_KEYS = ['dashboard', 'work-orders', 'warehouse', 'contractors', 'contracts', 'visits', 'reports', 'word-reports', 'activity', 'users', 'import-legacy'];
const ADMIN_ONLY_SECTIONS = new Set(['users', 'import-legacy']);
const ADMIN_ALWAYS_SECTIONS = new Set();
const SECTION_SET = new Set(SECTION_KEYS);
const SECTION_APIS = [
  ['dashboard', /^\/api\/dashboard(?:\/|$)/],
  ['work-orders', /^\/api\/work-orders(?:\/|$)/],
  ['warehouse', /^\/api\/warehouse(?:\/|$)/],
  ['contractors', /^\/api\/(?:contractors|drive)(?:\/|$)/],
  ['contracts', /^\/api\/contracts(?:\/|$)/],
  ['visits', /^\/api\/visits(?:\/|$)/],
  ['reports', /^\/api\/reports(?:\/|$)/],
  ['activity', /^\/api\/activity(?:\/|$)/],
  ['users', /^\/api\/(?:users|sites)(?:\/|$)/],
  ['import-legacy', /^\/api\/legacy(?:\/|$)/],
];

function parseList(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(',');
  return raw.map((s) => String(s).trim()).filter(Boolean);
}

function normalizeAllowedSections(role, value, isOwner = false) {
  if (isOwner) return SECTION_KEYS.slice();
  const wanted = new Set(parseList(value).filter((k) => SECTION_SET.has(k)));
  if (role === ROLES.ADMIN) {
    for (const k of ADMIN_ALWAYS_SECTIONS) wanted.add(k);
  }
  return SECTION_KEYS.filter((k) => wanted.has(k) && (role === ROLES.ADMIN || !ADMIN_ONLY_SECTIONS.has(k)));
}

function deriveLegacySections({ role, isOwner = false, showDashboard = false, showContractors = false, showAdmin = false, hiddenSections = [] } = {}) {
  if (isOwner) return SECTION_KEYS.slice();
  const hidden = new Set(parseList(hiddenSections));
  let base;
  if (role === ROLES.ADMIN) {
    // تقارير Word والأرشيف السنوي لمدير ميثاق (المالك) فقط افتراضياً
    base = SECTION_KEYS.filter((k) => k !== 'word-reports');
  } else if (role === ROLES.TECHNICIAN) {
    base = ['work-orders'];
  } else if (role === ROLES.STORE_MANAGER) {
    base = ['warehouse', 'work-orders'];
  } else if (role === ROLES.STAFF) {
    base = ['work-orders'];
    if (showDashboard) base.push('dashboard');
    if (showContractors) base.push('contractors', 'contracts', 'visits');
    if (showAdmin) base.push('reports', 'activity');
  } else {
    base = [];
  }
  const allowed = new Set(base.filter((k) => !hidden.has(k)));
  if (role === ROLES.ADMIN) {
    for (const k of ADMIN_ALWAYS_SECTIONS) allowed.add(k);
  }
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
  // السماح بجلب مواد المستودع من داخل صفحة أمر العمل لمن لديه صلاحية أوامر العمل
  if (/^\/api\/warehouse\/items(?:\/\d+)?$/.test(pathname) && allowed.has('work-orders')) return false;
  // تقارير Word والأرشيف السنوي محمية بصلاحية مستقلة (word-reports) لمدير ميثاق ومن يمنحها لهم
  if (/^\/api\/reports\/(?:archive|monthly\.docx|generated)(?:\/|$)/.test(pathname)) {
    return !allowed.has('word-reports');
  }
  // السماح بالوصول إلى التقرير الشهري إذا كان لدى المستخدم صلاحية تقارير Word
  if (pathname === '/api/reports/monthly' && allowed.has('word-reports')) return false;
  for (const [key, re] of SECTION_APIS) {
    if (re.test(pathname) && !allowed.has(key)) return true;
  }
  if (pathname === '/api/lookups' && ['work-orders', 'warehouse', 'contractors', 'contracts', 'visits'].every((k) => !allowed.has(k))) return true;
  if (/^\/api\/attachments(?:\/|$)/.test(pathname) && ['work-orders', 'contractors', 'contracts', 'visits'].every((k) => !allowed.has(k))) return true;
  return false;
}

const ADMIN_ACTIONS = new Set([
  'wo.create', 'wo.edit', 'wo.delete', 'wo.archive', 'wo.status', 'wo.deliver', 'wo.note',
  'visit.create', 'visit.edit', 'visit.delete',
  'contractor.manage', 'contract.manage',
  'warehouse.manage', 'warehouse.issue', 'warehouse.export',
  'user.manage', 'user.create', 'user.disable', 'activity.view', 'activity.delete', 'export', 'backup', 'attach.upload', 'attach.delete', 'legacy.import', 'drive.sync',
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
    // المدراء يملكون الوصول الدائم للمستودع
    set.add('warehouse.manage');
    set.add('warehouse.issue');
    set.add('warehouse.export');
    return set;
  }
  if (user.role === ROLES.STORE_MANAGER) {
    const set = new Set(['warehouse.manage', 'warehouse.issue', 'warehouse.export', 'export']);
    if (allowed.has('work-orders')) {
      set.add('wo.note');
      set.add('attach.upload');
      if (user.canCreateWo) set.add('wo.create');
      if (user.canEditWo) set.add('wo.edit');
      if (user.canDeliverWo) set.add('wo.deliver');
      if (user.canDeleteWoAttachments) set.add('attach.delete');
    }
    if (allowed.has('activity')) set.add('activity.view');
    return set;
  }
  if (user.role === ROLES.TECHNICIAN) {
    const set = new Set();
    if (allowed.has('work-orders')) {
      set.add('attach.upload');
      if (user.canDeleteWoAttachments) set.add('attach.delete');
    }
    if (allowed.has('warehouse')) {
      set.add('warehouse.export');
    }
    if (allowed.has('activity')) set.add('activity.view');
    return set;
  }
  if (user.role === ROLES.STAFF) {
    const set = new Set(['wo.status', 'wo.note', 'attach.upload']);
    if (allowed.has('warehouse')) {
      set.add('warehouse.issue');
      set.add('warehouse.export');
    } else if (allowed.has('work-orders') && user.canEditWo) {
      set.add('warehouse.issue');
    }
    if (user.canCreateWo) set.add('wo.create');
    if (user.canEditWo) set.add('wo.edit');
    if (user.canDeliverWo) set.add('wo.deliver');
    if (user.canDeleteWoAttachments) set.add('attach.delete');
    if (allowed.has('activity')) set.add('activity.view');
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
  if (user.role === ROLES.ADMIN || user.role === ROLES.STORE_MANAGER) return true;
  return Array.isArray(user.allowedSites) && user.allowedSites.includes(siteId);
}

/** المواقع المسموحة للاستعلامات */
function allowedSites(user) {
  if (!user) return [];
  if (user.role === ROLES.ADMIN || user.role === ROLES.STORE_MANAGER) return null; // كل المواقع
  return user.allowedSites || [];
}

function canCloseWo(user) {
  if (!user) return false;
  if (user.role === ROLES.ADMIN) return true;
  if (user.role === ROLES.STAFF || user.role === ROLES.STORE_MANAGER) return !!user.canCloseWo;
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
  if (user.role === ROLES.STAFF || user.role === ROLES.STORE_MANAGER) return !!user.canEditWo;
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
    canWarehouseManage: can(user, 'warehouse.manage') && allowed.has('warehouse'),
    canWarehouseIssue: can(user, 'warehouse.issue'),
    canWarehouseExport: can(user, 'warehouse.export') && allowed.has('warehouse'),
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
    woOnly: user.role === ROLES.TECHNICIAN && allowed.size === 1 && allowed.has('work-orders'),
    showDashboard: allowed.has('dashboard'),
    showWarehouse: allowed.has('warehouse'),
    showContractors: allowed.has('contractors') || allowed.has('contracts') || allowed.has('visits'),
    canWordReports: allowed.has('word-reports'),
    showAdmin: allowed.has('reports') || allowed.has('word-reports') || allowed.has('activity') || (user.role === ROLES.ADMIN && (allowed.has('users') || allowed.has('import-legacy'))),
    allowedSections: allowedList,
    hiddenSections: hiddenList,
    attachLimit: workOrderAttachmentLimit(user),
  };
}

const TECHNICIAN_GET = [
  /^\/api\/auth\/me$/,
  /^\/api\/lookups$/,
  /^\/api\/dashboard$/,
  /^\/api\/work-orders(?:\/\d+)?(?:\/materials)?$/,
  /^\/api\/warehouse\/(?:summary|monthly|transactions|export)$/,
  /^\/api\/warehouse\/items(?:\/\d+(?:\/transactions)?)?$/,
  /^\/api\/contractors(?:\/\d+(?:\/activity)?)?$/,
  /^\/api\/drive\/(?:status|files(?:\/[\w-]+\/content)?)$/,
  /^\/api\/contracts(?:\/\d+)?$/,
  /^\/api\/visits(?:\/(?:schedule|plans|\d+))?$/,
  /^\/api\/reports\/(?:daily|monthly|archive|monthly\.docx|generated(?:\/\d+\/download)?)$/,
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
        || (pathname === '/api/reports/generated' && canSection(user, 'word-reports'))
        || pathname === '/api/translate'
        || pathname === '/api/tts';
    }
    if (method === 'DELETE') {
      return pathname === '/api/auth/avatar'
        || (/^\/api\/attachments\/\d+$/.test(pathname) && canSection(user, 'work-orders'))
        || (/^\/api\/reports\/generated\/\d+$/.test(pathname) && canSection(user, 'word-reports'));
    }
    return false;
  }
  if (user.role === ROLES.STAFF || user.role === ROLES.STORE_MANAGER) {
    return true;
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
  ADMIN_ALWAYS_SECTIONS,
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
