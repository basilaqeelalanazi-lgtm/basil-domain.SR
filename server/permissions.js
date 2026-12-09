'use strict';

const ROLES = {
  ADMIN: 'admin',
  EDITOR: 'editor',
  EYE_FOLLOW_UP: 'eye_follow_up',
  DHAHRAN_FOLLOW_UP: 'dhahran_follow_up',
  VIEWER: 'viewer',
  WO_VIEWER: 'wo_viewer',
};

const ROLE_LABELS = {
  admin: 'مدير النظام',
  editor: 'محرر',
  eye_follow_up: 'متابعة العيون',
  dhahran_follow_up: 'متابعة الظهران',
  viewer: 'مشاهد',
  wo_viewer: 'مشاهد أوامر العمل',
};

const ACTIONS = {
  admin: new Set([
    'wo.create', 'wo.edit', 'wo.delete', 'wo.archive', 'wo.status', 'wo.deliver', 'wo.note',
    'visit.create', 'visit.edit', 'visit.delete',
    'contractor.manage', 'contract.manage',
    'user.manage', 'activity.view', 'activity.delete', 'export', 'backup', 'attach.upload', 'attach.delete', 'legacy.import', 'drive.sync',
  ]),
  editor: new Set([
    'wo.create', 'wo.edit', 'wo.status', 'wo.deliver', 'wo.note',
    'visit.create', 'visit.edit', 'export', 'attach.upload', 'attach.delete',
  ]),
  eye_follow_up: new Set([
    'wo.create', 'wo.edit', 'wo.status', 'wo.note', 'visit.create', 'visit.edit', 'attach.upload',
  ]),
  dhahran_follow_up: new Set([
    'wo.create', 'wo.edit', 'wo.status', 'wo.note', 'visit.create', 'visit.edit', 'attach.upload',
  ]),
  viewer: new Set([]),
};

function can(user, action) {
  if (!user) return false;
  const set = ACTIONS[user.role];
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

function permissionsPayload(user) {
  return {
    canCreateWo: can(user, 'wo.create'),
    canEditWo: can(user, 'wo.edit'),
    canDeleteWo: can(user, 'wo.delete'),
    canArchiveWo: can(user, 'wo.archive'),
    canStatus: can(user, 'wo.status'),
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
    woOnly: user.role === ROLES.WO_VIEWER,
  };
}

module.exports = {
  ROLES, ROLE_LABELS, can, canSite, allowedSites, permissionsPayload,
};
