'use strict';

const ROLES = {
  ADMIN: 'admin',
  TECHNICIAN: 'technician',
  STAFF: 'staff',
};

const ROLE_LABELS = {
  admin: 'مدير النظام',
  technician: 'فني',
  staff: 'موظف',
};

const MAX_WO_ATTACHMENTS = 4;
const MAX_WO_ATTACHMENTS_LIMIT = 50;

const SECTION_KEYS = ['dashboard', 'work-orders', 'contractors', 'contracts', 'visits', 'reports', 'activity', 'users', 'import-legacy'];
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
];

function hiddenSectionBlock(user, pathname) {
  if (user.isOwner) return false;
  const hidden = new Set(Array.isArray(user.hiddenSections) ? user.hiddenSections : []);
  if (!hidden.size) return false;
  for (const [key, re] of SECTION_APIS) {
    if (hidden.has(key) && re.test(pathname)) return true;
  }
  if (pathname === '/api/lookups' && ['work-orders', 'contractors', 'contracts', 'visits'].every((k) => hidden.has(k))) return true;
  if (/^\/api\/attachments(?:\/|$)/.test(pathname) && ['work-orders', 'contracts', 'visits'].every((k) => hidden.has(k))) return true;
  return false;
}

const ADMIN_ACTIONS = new Set([
  'wo.create', 'wo.edit', 'wo.delete', 'wo.archive', 'wo.status', 'wo.deliver', 'wo.note',
  'visit.create', 'visit.edit', 'visit.delete',
  'contractor.manage', 'contract.manage',
  'user.manage', 'activity.view', 'activity.delete', 'export', 'backup', 'attach.upload', 'attach.delete', 'legacy.import', 'drive.sync',
]);

const TECHNICIAN_ACTIONS = new Set(['attach.upload']);

function actionSet(user) {
  if (!user) return null;
  if (user.role === ROLES.ADMIN) return ADMIN_ACTIONS;
  if (user.role === ROLES.TECHNICIAN) {
    const set = new Set(TECHNICIAN_ACTIONS);
    if (user.canDeleteWoAttachments) set.add('attach.delete');
    return set;
  }
  if (user.role === ROLES.STAFF) {
    const set = new Set(['wo.status', 'wo.note', 'attach.upload']);
    if (user.canCreateWo) set.add('wo.create');
    if (user.canEditWo) set.add('wo.edit');
    if (user.canDeliverWo) set.add('wo.deliver');
    if (user.canDeleteWoAttachments) set.add('attach.delete');
    if (user.showAdmin) set.add('activity.view');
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
    canManageUsers: can(user, 'user.manage'),
    canImportLegacy: can(user, 'legacy.import'),
    canViewActivity: can(user, 'activity.view'),
    canDeleteActivity: can(user, 'activity.delete'),
    canExport: can(user, 'export'),
    canBackup: can(user, 'backup'),
    canUploadAttachments: can(user, 'attach.upload'),
    canDeleteAttachments: can(user, 'attach.delete'),
    woOnly: user.role === ROLES.TECHNICIAN,
    showDashboard: user.role === ROLES.ADMIN || (user.role === ROLES.STAFF && !!user.showDashboard),
    showContractors: user.role === ROLES.ADMIN || (user.role === ROLES.STAFF && !!user.showContractors),
    showAdmin: user.role === ROLES.ADMIN || (user.role === ROLES.STAFF && !!user.showAdmin),
    hiddenSections: user.isOwner ? [] : (Array.isArray(user.hiddenSections) ? user.hiddenSections : []),
    attachLimit: workOrderAttachmentLimit(user),
  };
}

const TECHNICIAN_GET = [
  /^\/api\/auth\/me$/,
  /^\/api\/(?:lookups|sites)$/,
  /^\/api\/work-orders(?:\/\d+)?$/,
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
        || pathname === '/api/attachments'
        || pathname === '/api/translate';
    }
    if (method === 'DELETE') return pathname === '/api/auth/avatar' || /^\/api\/attachments\/\d+$/.test(pathname);
    return false;
  }
  if (user.role === ROLES.STAFF) {
    if (!user.showDashboard && /^\/api\/dashboard(?:\/|$)/.test(pathname)) return false;
    if (!user.showContractors && /^\/api\/(?:contractors|contracts|visits|drive)(?:\/|$)/.test(pathname)) return false;
    if (!user.showAdmin && /^\/api\/(?:reports|activity)(?:\/|$)/.test(pathname)) return false;
    return true;
  }
  return false;
}

module.exports = {
  ROLES, ROLE_LABELS, MAX_WO_ATTACHMENTS, MAX_WO_ATTACHMENTS_LIMIT, SECTION_KEYS, can, canSite, allowedSites, canCloseWo, canReopenWo, workOrderAttachmentLimit, canAccess, permissionsPayload,
};
