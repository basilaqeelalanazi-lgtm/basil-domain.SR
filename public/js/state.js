import { isEn, getLang, translateTo } from './i18n.js';

export const state = {
  user: null,
  perms: {},
  roleLabel: '',
  meta: {
    statuses: [],
    priorities: [],
    visitStatuses: [],
    contractorStatuses: [],
    contractStatuses: [],
    departments: [],
    sites: [],
    roles: {},
    slaDays: 7,
    contractWarnDays: 30,
  },
  route: { name: '', params: {}, query: {} },
  theme: 'light',
};

let rerenderFn = () => {};

export function setRerender(fn) { rerenderFn = fn; }

export function refresh() { return rerenderFn(); }

export function go(hash) {
  if (location.hash === hash) return refresh();
  location.hash = hash;
}

export function can(key) { return !!state.perms[key]; }

export function applySession(payload) {
  if (!payload) return;
  state.user = payload.user;
  state.perms = payload.permissions || {};
  state.roleLabel = payload.roleLabel || '';
  if (payload.meta) state.meta = { ...state.meta, ...payload.meta };
}

export function resetSession() {
  state.user = null;
  state.perms = {};
  state.roleLabel = '';
}

export function siteName(id) {
  const s = (state.meta.sites || []).find((x) => x.id === id);
  if (!s) return id || '—';
  if (isEn()) return (s.nameEn ? s.nameEn : s.nameAr);
  if (getLang() === 'ur' || getLang() === 'hi') return translateTo(s.nameAr, getLang());
  return s.nameAr;
}

export function siteShort(id) {
  const s = (state.meta.sites || []).find((x) => x.id === id);
  if (!s) return id || '—';
  const lang = getLang();
  if (lang === 'en') return id === 'Eye' ? 'Eye' : id === 'Dhahran' ? 'Dhahran' : (s.nameEn || s.nameAr);
  if (lang === 'ur') {
    if (id === 'Eye') return 'العیون';
    if (id === 'Dhahran') return 'الظہران';
    return translateTo(s.nameAr, 'ur');
  }
  if (lang === 'hi') {
    if (id === 'Eye') return 'अल-ऐन';
    if (id === 'Dhahran') return 'धहरान';
    return translateTo(s.nameAr, 'hi');
  }
  return id === 'Eye' ? 'العيون' : id === 'Dhahran' ? 'الظهران' : s.nameAr;
}

/** مواقع الزيارة (قد تشمل أكثر من موقع) */
export function visitSites(v) {
  if (!v) return [];
  if (v.site_ids) {
    const list = String(v.site_ids).split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length) return [...new Set(list)];
  }
  return v.site_id ? [v.site_id] : [];
}

export function visitSitesShort(v) {
  return visitSites(v).map(siteShort).join(' + ') || '—';
}

export function visitSitesName(v) {
  return visitSites(v).map(siteName).join(' + ') || '—';
}

export function metaLabel(list, key, field = 'ar') {
  const item = (list || []).find((x) => x.key === key);
  return item ? item[field] : (key || '—');
}
