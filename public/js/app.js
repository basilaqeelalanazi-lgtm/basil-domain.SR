import { api, loadLookups, onUnauthorized, clearLookups, CLIENT_ID } from './api.js';
import { state, applySession, resetSession, setRerender, refresh } from './state.js';
import { icon, avatarHtml } from './utils.js';
import { skeletonPage, toast, errorToast } from './ui.js';
import { initI18n, translateText, translateDom } from './i18n.js';
import { startLive, stopLive } from './live.js';
import { isVoiceEnabled, toggleVoice, announceWorkOrder } from './sound.js';
import { ROUTE_SECTION } from './sections.js';

import { render as dashboardView } from './views/dashboard.js';
import { render as workOrdersView } from './views/workorders.js';
import { render as warehouseView } from './views/warehouse.js?v=20261223e';
import { renderDetail as orderDetailView, renderForm as orderFormView } from './views/order.js';
import { render as visitsView } from './views/visits.js';
import { render as scheduleView } from './views/schedule.js';
import { render as contractorsView } from './views/contractors.js';
import { render as contractorProfileView } from './views/contractor.js';
import { render as contractsView } from './views/contracts.js';
import { render as contractDetailView } from './views/contract.js';
import { render as driveView } from './views/drive.js';
import { render as reportsView } from './views/reports.js';
import { render as activityView } from './views/activity.js';
import { render as usersView } from './views/users.js';
import { render as importLegacyView } from './views/import-legacy.js';
import { render as profileView } from './views/profile.js';

const $ = (sel) => document.querySelector(sel);
const loginScreen = $('#login-screen');
const shell = $('#app-shell');
const viewEl = $('#view');
const sidebar = $('#sidebar');
const overlay = $('#sidebar-overlay');
const themeBtn = $('#theme-btn');
const voiceBtn = $('#voice-btn');
const userMenu = $('#user-menu');

let renderSeq = 0;
let entered = false;
let activeHash = '';
const mobileMq = window.matchMedia('(max-width: 900px)');

const ROUTES = [
  { re: /^\/dashboard\/?$/, name: 'dashboard', nav: 'dashboard', section: 'home', title: 'لوحة التحكم', crumbs: 'نظرة عامة على العمليات', view: dashboardView },
  { re: /^\/work-orders\/?$/, name: 'work-orders', nav: 'work-orders', section: 'ops', title: 'أوامر العمل', crumbs: 'إدارة ومتابعة كافة الأوامر', view: workOrdersView },
  { re: /^\/work-orders\/new\/?$/, name: 'order-new', nav: 'work-orders', section: 'ops', title: 'أمر عمل جديد', crumbs: 'إنشاء أمر عمل', view: orderFormView, perm: 'canCreateWo' },
  { re: /^\/work-orders\/(?<id>\d+)\/?$/, name: 'order-detail', nav: 'work-orders', section: 'ops', title: 'تفاصيل أمر العمل', crumbs: 'أوامر العمل', view: orderDetailView },
  { re: /^\/work-orders\/(?<id>\d+)\/edit\/?$/, name: 'order-edit', nav: 'work-orders', section: 'ops', title: 'تعديل أمر العمل', crumbs: 'أوامر العمل', view: orderFormView, perm: 'canEditWo' },
  { re: /^\/word-reports\/?$/, name: 'word-reports', nav: 'word-reports', section: 'ops', title: 'التقارير', crumbs: 'توليد وحفظ تقارير Word في Google Drive', view: (el, ctx) => reportsView(el, { ...ctx, query: { ...ctx.query, mode: 'archive' }, standaloneArchive: true }), perm: 'canWordReports' },
  { re: /^\/warehouse\/?$/, name: 'warehouse', nav: 'warehouse', section: 'ops', title: 'المستودع', crumbs: 'إدارة المواد والوارد والمنصرف الشهري', view: warehouseView },
  { re: /^\/visits\/?$/, name: 'visits', nav: 'visits', section: 'contractors', title: 'زيارات مقاولي الباطن', crumbs: 'تسجيل ومتابعة الزيارات', view: visitsView },
  { re: /^\/visits\/schedule\/?$/, name: 'visit-schedule', nav: 'visits', section: 'contractors', title: 'جدول الزيارات', crumbs: 'زيارات مقاولي الباطن', view: scheduleView },
  { re: /^\/contractors\/?$/, name: 'contractors', nav: 'contractors', section: 'contractors', title: 'مقاولو الباطن', crumbs: 'ملفات وسجلات المقاولين', view: contractorsView },
  { re: /^\/contractors\/(?<id>\d+)\/?$/, name: 'contractor-profile', nav: 'contractors', section: 'contractors', title: 'ملف المقاول', crumbs: 'مقاولو الباطن', view: contractorProfileView },
  { re: /^\/contracts\/?$/, name: 'contracts', nav: 'contracts', section: 'contractors', title: 'إدارة العقود', crumbs: 'العقود والارتباطات', view: contractsView },
  { re: /^\/contracts\/(?<id>\d+)\/?$/, name: 'contract-detail', nav: 'contracts', section: 'contractors', title: 'تفاصيل العقد', crumbs: 'إدارة العقود', view: contractDetailView },
  { re: /^\/drive\/?$/, name: 'drive', nav: 'drive', section: 'contractors', title: 'ملفات المقاولين — Drive', crumbs: 'المقاولات', view: driveView },
  { re: /^\/reports\/?$/, name: 'reports', nav: 'reports', section: 'admin', title: 'التقارير اليومية', crumbs: 'ملخص الحركة اليومية', view: reportsView },
  { re: /^\/activity\/?$/, name: 'activity', nav: 'activity', section: 'admin', title: 'سجل العمليات', crumbs: 'الإدارة والنظام', view: activityView, perm: 'canViewActivity' },
  { re: /^\/users\/?$/, name: 'users', nav: 'users', section: 'admin', title: 'المستخدمون والصلاحيات', crumbs: 'الإدارة والنظام', view: usersView, perm: 'canManageUsers' },
  { re: /^\/import-legacy\/?$/, name: 'import-legacy', nav: 'import-legacy', section: 'admin', title: 'استيراد البيانات القديمة', crumbs: 'الإدارة والنظام', view: importLegacyView, perm: 'canImportLegacy' },
  { re: /^\/profile\/?$/, name: 'profile', nav: '', section: '', title: 'الملف الشخصي', crumbs: 'الحساب', view: profileView },
];

/* ---------------- Theme ---------------- */
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  const use = themeBtn?.querySelector('use');
  if (use) use.setAttribute('href', theme === 'dark' ? '#i-sun' : '#i-moon');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#070d14' : '#f2f5f8');
}

function initTheme() {
  const saved = localStorage.getItem('sraco-theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
}

/* ---------------- Auth screens ---------------- */
function showLogin(message) {
  stopLive();
  clearLiveTimers();
  resetSession();
  entered = false;
  shell.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  const errEl = $('#login-error');
  if (message) {
    errEl.textContent = translateText(message);
    errEl.classList.remove('hidden');
  } else {
    errEl.classList.add('hidden');
    errEl.textContent = '';
  }
  const pwInput = $('#login-password');
  const pwToggle = $('#login-password-toggle');
  if (pwInput) pwInput.type = 'password';
  if (pwToggle) {
    pwToggle.setAttribute('aria-pressed', 'false');
    pwToggle.setAttribute('aria-label', 'إظهار كلمة المرور');
    pwToggle.setAttribute('title', 'إظهار كلمة المرور');
    pwToggle.querySelector('use')?.setAttribute('href', '#i-eye');
  }
  setTimeout(() => $('#login-username')?.focus(), 60);
}

function fillUserUI() {
  const u = state.user;
  if (!u) return;
  for (const id of ['sidebar-avatar', 'top-avatar']) {
    const old = document.getElementById(id);
    if (!old) continue;
    const wrap = document.createElement('div');
    wrap.innerHTML = avatarHtml(u);
    const fresh = wrap.firstElementChild;
    fresh.id = id;
    old.replaceWith(fresh);
  }
  $('#sidebar-name').textContent = u.name;
  $('#sidebar-role').textContent = state.roleLabel;
  $('#top-name').textContent = u.name;
  $('#top-role').textContent = state.roleLabel;
  $('#menu-name').textContent = u.name;
  $('#menu-role').textContent = `${translateText(state.roleLabel)} · ${u.username}`;

  document.querySelectorAll('.admin-only').forEach((el) => {
    const perm = el.dataset.perm;
    el.classList.toggle('hidden', !!perm && !state.perms[perm]);
  });

  const nav = document.querySelector('.sidebar-nav');
  if (nav) {
    nav.querySelectorAll('.nav-item[data-route]').forEach((el) => {
      const routeKey = (el.dataset.route || '').replace(/^#\//, '');
      const secKey = ROUTE_SECTION[routeKey] || routeKey;
      const perm = el.dataset.perm;
      let visible = sectionAllowed(secKey);
      if (perm && !state.perms[perm]) visible = false;
      el.classList.toggle('hidden', !visible);
    });
    nav.querySelectorAll('.nav-section').forEach((secEl) => {
      let hasVisible = false;
      let next = secEl.nextElementSibling;
      while (next && !next.classList.contains('nav-section')) {
        if (next.classList.contains('nav-item') && !next.classList.contains('hidden')) { hasVisible = true; break; }
        next = next.nextElementSibling;
      }
      secEl.classList.toggle('hidden', !hasVisible);
    });
  }
  $('#global-search')?.classList.toggle('hidden', !sectionAllowed('work-orders'));
}

const SECTION_HOME_ORDER = ['dashboard', 'work-orders', 'warehouse', 'contractors', 'contracts', 'visits', 'reports', 'activity', 'users', 'import-legacy'];

function sectionAllowed(key) {
  const p = state.perms;
  if (Array.isArray(p.allowedSections)) return p.allowedSections.includes(key);
  return !(p.hiddenSections || []).includes(key);
}

function navSectionAllowed(key) {
  if (!sectionAllowed(key)) return false;
  const p = state.perms;
  if (key === 'activity') return !!p.canViewActivity;
  if (key === 'users') return !!p.canManageUsers;
  if (key === 'import-legacy') return !!p.canImportLegacy;
  return true;
}

function homeHash() {
  const first = SECTION_HOME_ORDER.find(navSectionAllowed);
  return first ? `#/${first}` : '#/profile';
}

function routeAllowed(found) {
  if (found.perm && !state.perms[found.perm]) return false;
  const section = ROUTE_SECTION[found.name];
  if (section && !sectionAllowed(section)) return false;
  return true;
}

function enterApp() {
  entered = true;
  loginScreen.classList.add('hidden');
  shell.classList.remove('hidden');
  fillUserUI();
  onUnauthorized(handleExpired);
  if (!location.hash) location.hash = homeHash();
  renderRoute();
  loadLookups().catch(() => {});
  startLive(onLiveEvent);
  if (state.user?.mustChangePassword) {
    toast('يرجى تغيير كلمة المرور المؤقتة من صفحة الملف الشخصي.', 'info');
  }
}

function handleExpired() {
  if (!entered) return;
  showLogin('انتهت الجلسة. يرجى تسجيل الدخول من جديد.');
  toast('انتهت الجلسة. تم تسجيل الخروج تلقائياً.', 'error');
}

async function handleLogin(e) {
  e.preventDefault();
  const btn = $('#login-submit');
  const errEl = $('#login-error');
  errEl.classList.add('hidden');
  btn.classList.add('loading');
  btn.disabled = true;
  try {
    const payload = await api.post('/api/auth/login', {
      username: $('#login-username').value.trim(),
      password: $('#login-password').value,
      remember: $('#login-remember').checked,
    });
    applySession(payload);
    $('#login-password').value = '';
    enterApp();
    toast(`مرحباً ${state.user.name}.`, 'success');
  } catch (err) {
    errEl.textContent = err.message || 'تعذر تسجيل الدخول.';
    errEl.classList.remove('hidden');
  } finally {
    btn.classList.remove('loading');
    btn.disabled = false;
  }
}

async function handleLogout() {
  try { await api.post('/api/auth/logout'); } catch (_) { /* ignore */ }
  userMenu.classList.remove('open');
  onUnauthorized(null);
  showLogin('');
  $('#login-username').value = '';
  toast('تم تسجيل الخروج بنجاح.', 'success');
}

/* ---------------- Routing ---------------- */
function parseHash() {
  let raw = location.hash.replace(/^#/, '');
  if (!raw) raw = homeHash().replace(/^#/, '');
  const idx = raw.indexOf('?');
  const path = idx >= 0 ? raw.slice(0, idx) : raw;
  const query = Object.fromEntries(new URLSearchParams(idx >= 0 ? raw.slice(idx + 1) : ''));
  return { path: path || '/dashboard', query };
}

function matchRoute(path) {
  for (const r of ROUTES) {
    const m = path.match(r.re);
    if (m) {
      const groups = m.groups || {};
      return { ...r, params: groups, query: {} };
    }
  }
  return null;
}

function highlightNav(navKey) {
  document.querySelectorAll('.nav-item[data-route]').forEach((b) => {
    b.classList.toggle('active', !!navKey && b.dataset.route === `#/${navKey}`);
  });
}

function setPageTitle(title, crumbs) {
  const tTitle = translateText(title);
  $('#page-title').textContent = tTitle;
  $('#page-crumbs').textContent = translateText(crumbs || '');
  document.title = `${tTitle} | Mithaq Platform`;
}

function closeSidebar() {
  sidebar.classList.remove('open');
  overlay.classList.add('hidden');
}

function toggleSidebar() {
  if (mobileMq.matches) {
    const open = !sidebar.classList.contains('open');
    sidebar.classList.toggle('open', open);
    overlay.classList.toggle('hidden', !open);
    return;
  }
  const collapsed = shell.classList.toggle('sidebar-collapsed');
  localStorage.setItem('sraco-sidebar', collapsed ? 'closed' : 'open');
}

if (localStorage.getItem('sraco-sidebar') === 'closed') shell.classList.add('sidebar-collapsed');

history.replaceState = ((orig) => function (s, t, u) {
  orig.call(history, s, t, u);
  if (entered) activeHash = location.hash;
})(history.replaceState);

function errorPanel(message) {
  return `<div class="panel" style="padding:52px 22px;text-align:center">
    <div style="color:var(--danger)">${icon('alert', 'icon-lg')}</div>
    <h3 style="margin:10px 0 4px">تعذر تحميل الصفحة</h3>
    <div class="text-muted fs-12">${translateText(message || 'حدث خطأ غير متوقع.')}</div>
    <button class="btn btn-primary mt-3" onclick="location.reload()">${icon('refresh')} إعادة المحاولة</button>
  </div>`;
}

/* ---------------- Live updates ---------------- */
let liveTimer = null;
let livePendingEvt = null;
let liveTypingAt = 0;

const NO_LIVE_ROUTES = new Set(['order-new', 'order-edit', 'profile', 'import-legacy']);

function clearLiveTimers() {
  if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
  livePendingEvt = null;
}

function onLiveEvent(evt) {
  if (!entered || !state.user) return;
  if (evt && evt.newOrder) announceWorkOrder(evt.newOrder);
  if (evt && evt.cid && CLIENT_ID && evt.cid === CLIENT_ID) return;
  livePendingEvt = evt || {};
  scheduleLive();
}

function scheduleLive(delay = 200) {
  if (liveTimer) return;
  liveTimer = setTimeout(runLiveRefresh, delay);
}

async function runLiveRefresh() {
  liveTimer = null;
  const evt = livePendingEvt;
  livePendingEvt = null;
  if (!entered || !state.user || !evt) return;
  if (NO_LIVE_ROUTES.has(state.route?.name)) return;
  if (document.body.classList.contains('printing')) {
    livePendingEvt = evt;
    scheduleLive(1200);
    return;
  }
  if (Date.now() - liveTypingAt < 1100) {
    livePendingEvt = evt;
    scheduleLive(260);
    return;
  }

  clearLookups();
  if (evt.path && (evt.path.startsWith('/api/sites') || evt.path.startsWith('/api/users') || evt.path === '/api/auth/avatar')) {
    try {
      applySession(await api.get('/api/auth/me'));
      fillUserUI();
    } catch (_) { /* ignore */ }
    if (!entered || !state.user) return;
  }
  const viewing = renderRoute({ live: true });
  window.dispatchEvent(new CustomEvent('mithaq:live', { detail: evt }));
  await viewing;
}

function captureViewDrafts() {
  const drafts = [];
  viewEl.querySelectorAll('input, textarea').forEach((el) => {
    if (!el.id) return;
    if (['file', 'checkbox', 'radio', 'hidden'].includes(el.type)) return;
    if (el.value === '' && el !== document.activeElement) return;
    drafts.push({ id: el.id, value: el.value });
  });
  viewEl.querySelectorAll('input[type="checkbox"], input[type="radio"]').forEach((el) => {
    if (!el.id) return;
    drafts.push({ id: el.id, checked: el.checked });
  });
  return drafts;
}

function restoreViewDrafts(drafts) {
  for (const d of drafts) {
    const el = document.getElementById(d.id);
    if (!el || !viewEl.contains(el)) continue;
    if (d.checked !== undefined) el.checked = d.checked;
    else if (d.value !== '') el.value = d.value;
  }
}

async function renderRoute(opts = {}) {
  if (!state.user) return;
  const live = !!opts.live;
  const seq = ++renderSeq;
  if (!live) activeHash = location.hash;
  const { path, query } = parseHash();
  const found = matchRoute(path);

  let prevTab = null;
  let prevScroll = 0;
  let prevFocusId = '';
  let prevSel = null;
  let drafts = [];
  let filtersOpen = [];
  if (live) {
    prevTab = viewEl.querySelector('.tabs .tab.active')?.dataset.tab || null;
    prevScroll = window.scrollY;
    const ae = document.activeElement;
    if (ae && viewEl.contains(ae) && ae.id) {
      prevFocusId = ae.id;
      if (typeof ae.selectionStart === 'number') {
        try { prevSel = [ae.selectionStart, ae.selectionEnd]; } catch (_) { prevSel = null; }
      }
    }
    drafts = captureViewDrafts();
    viewEl.querySelectorAll('.filters-panel').forEach((p) => {
      if (!p.classList.contains('hidden')) filtersOpen.push(p.id);
    });
  }

  if (!found) {
    setPageTitle('صفحة غير موجودة', '');
    highlightNav('');
    const home = homeHash();
    const homeMeta = {
      '#/dashboard': ['لوحة التحكم', 'dashboard'],
      '#/work-orders': ['أوامر العمل', 'orders'],
      '#/contractors': ['مقاولو الباطن', 'contractors'],
      '#/contracts': ['العقود', 'contracts'],
      '#/visits': ['زيارات المقاولين', 'visits'],
      '#/reports': ['التقارير اليومية', 'reports'],
      '#/activity': ['سجل العمليات', 'activity'],
      '#/users': ['المستخدمون والصلاحيات', 'users-cog'],
      '#/import-legacy': ['استيراد البيانات', 'upload'],
    };
    const [homeLabel, homeIcon] = homeMeta[home] || ['الملف الشخصي', 'user'];
    viewEl.innerHTML = `<div class="panel" style="padding:70px 20px;text-align:center">
      <div class="text-muted">${icon('search', 'icon-lg')}</div>
      <h2 style="margin:12px 0 6px">الصفحة غير موجودة</h2>
      <p class="text-muted fs-12">تأكد من الرابط أو عد إلى القائمة.</p>
      <a class="btn btn-primary mt-3" href="${home}">${icon(homeIcon)} ${homeLabel}</a>
    </div>`;
    translateDom(viewEl);
    return;
  }

  if (!routeAllowed(found)) {
    toast('ليست لديك صلاحية الوصول لهذه الصفحة.', 'error');
    location.hash = homeHash();
    return;
  }

  state.route = { name: found.name, params: found.params || {}, query };
  highlightNav(found.nav);
  setPageTitle(found.title, found.crumbs);
  closeSidebar();
  const modalRoot = document.getElementById('modal-root');
  if (!live && modalRoot && modalRoot.childElementCount) modalRoot.innerHTML = '';

  const searchInput = $('#global-search-input');
  searchInput.value = query.q || '';

  if (!live) viewEl.innerHTML = skeletonPage();
  try {
    await found.view(viewEl, { params: found.params || {}, query });
    if (seq !== renderSeq) return;
    translateDom(viewEl);
    if (!live) {
      activeHash = location.hash;
      const saved = sessionStorage.getItem('sraco-scroll:' + activeHash);
      if (saved !== null) {
        sessionStorage.removeItem('sraco-scroll:' + activeHash);
        const y = Number(saved);
        if (Number.isFinite(y) && y > 0) requestAnimationFrame(() => window.scrollTo(0, y));
      }
    }
    if (live) {
      restoreViewDrafts(drafts);
      for (const id of filtersOpen) {
        const f = document.getElementById(id);
        if (f && viewEl.contains(f)) f.classList.remove('hidden');
      }
      if (prevTab) {
        const safe = prevTab.replace(/["\\]/g, '');
        const tabBtn = viewEl.querySelector(`.tabs .tab[data-tab="${safe}"]`);
        if (tabBtn && !tabBtn.classList.contains('active')) tabBtn.click();
      }
      if (prevFocusId) {
        const ae = document.getElementById(prevFocusId);
        if (ae && viewEl.contains(ae)) {
          ae.focus({ preventScroll: true });
          if (prevSel && typeof ae.setSelectionRange === 'function') {
            try { ae.setSelectionRange(prevSel[0], prevSel[1]); } catch (_) { /* ignore */ }
          }
        }
      }
      window.scrollTo(0, prevScroll);
    }
  } catch (err) {
    if (seq !== renderSeq) return;
    if (err?.status === 401) return;
    console.error(err);
    if (live) { errorToast(err); return; }
    viewEl.innerHTML = errorPanel(err?.message);
    translateDom(viewEl);
    errorToast(err);
  }
}

/* ---------------- Events ---------------- */
function bindEvents() {
  $('#login-form').addEventListener('submit', handleLogin);

  const pwToggle = $('#login-password-toggle');
  if (pwToggle) {
    pwToggle.addEventListener('click', () => {
      const input = $('#login-password');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      pwToggle.setAttribute('aria-pressed', String(show));
      pwToggle.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
      pwToggle.setAttribute('title', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
      pwToggle.querySelector('use')?.setAttribute('href', show ? '#i-eye-off' : '#i-eye');
    });
  }

  window.addEventListener('mithaq:user', fillUserUI);
  $('#logout-btn').addEventListener('click', handleLogout);

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t && t.closest && t.closest('#view')) liveTypingAt = Date.now();
  }, true);

  window.addEventListener('hashchange', () => {
    if (!entered) return;
    if (activeHash && activeHash !== location.hash) {
      sessionStorage.setItem('sraco-scroll:' + activeHash, String(Math.round(window.scrollY)));
      history.replaceState({ from: activeHash }, '', location.href);
    }
    activeHash = location.hash;
    renderRoute();
  });

  document.querySelectorAll('.nav-item[data-route]').forEach((b) => {
    b.addEventListener('click', () => { location.hash = b.dataset.route; });
  });

  const syncVoiceBtn = () => {
    if (!voiceBtn) return;
    const on = isVoiceEnabled();
    const use = voiceBtn.querySelector('use');
    if (use) use.setAttribute('href', on ? '#i-volume-on' : '#i-volume-off');
    voiceBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const label = on ? 'إيقاف التنبيه الصوتي' : 'تفعيل التنبيه الصوتي';
    voiceBtn.title = translateText(label);
    voiceBtn.setAttribute('aria-label', translateText(label));
  };
  syncVoiceBtn();
  if (voiceBtn) {
    voiceBtn.addEventListener('click', () => {
      const on = toggleVoice();
      syncVoiceBtn();
      toast(on ? 'تم تفعيل التنبيهات الصوتية.' : 'تم إيقاف التنبيهات الصوتية.', 'info');
    });
  }

  themeBtn.addEventListener('click', () => {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    localStorage.setItem('sraco-theme', next);
    if (entered) refresh();
  });

  const chip = $('#user-chip');
  chip.addEventListener('click', (e) => {
    e.stopPropagation();
    userMenu.classList.toggle('open');
  });
  document.addEventListener('click', (e) => {
    if (!userMenu.contains(e.target) && !chip.contains(e.target)) userMenu.classList.remove('open');
  });
  userMenu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => userMenu.classList.remove('open')));

  $('#menu-btn').addEventListener('click', toggleSidebar);
  overlay.addEventListener('click', closeSidebar);

  $('#global-search').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#global-search-input').value.trim();
    location.hash = q ? `#/work-orders?q=${encodeURIComponent(q)}` : '#/work-orders';
  });

  document.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;
    if (e.key === '/' && !typing && entered) {
      e.preventDefault();
      $('#global-search-input')?.focus();
    }
    if (e.key === 'Escape') {
      closeSidebar();
      userMenu.classList.remove('open');
    }
  });

  const yearEl = $('#login-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
}

/* ---------------- Boot ---------------- */
async function boot() {
  initI18n();
  initTheme();
  bindEvents();
  setRerender(renderRoute);
  $('#login-year').textContent = String(new Date().getFullYear());
  try {
    const payload = await api.get('/api/auth/me');
    applySession(payload);
    enterApp();
  } catch (err) {
    if (err?.status === 401) showLogin('');
    else {
      showLogin('تعذر الاتصال بالخادم. تأكد من تشغيل النظام ثم أعد المحاولة.');
    }
  }
}

boot();
