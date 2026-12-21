import { api } from '../api.js';
import { translateDom } from '../i18n.js';
import { state, siteShort } from '../state.js';
import { SECTION_DEFS } from '../sections.js';
import { esc, icon, fmtDateTime, avatarHtml } from '../utils.js';
import {
  viewHeader, modal, toast, errorToast, setLoading, emptyState, skeletonRows,
  confirmDialog, field,
} from '../ui.js';

const ROLE_HINTS = {
  admin: 'مدير النظام يملك كافة الصلاحيات في الأقسام المحددة له.',
  technician: 'الفني للعرض فقط في الأقسام المحددة له، ويمكنك تحديد حد الصور وصلاحية الحذف له.',
  staff: 'اختر الأقسام المسموح للموظف بدخولها وما يُسمح له به.',
  hr_manager: 'مدير موارد بشرية يملك صلاحيات HR وفق المشاريع الممنوحة له.',
  hr_staff: 'موظف موارد بشرية ينفذ معاملات HR وفق صلاحيات المشاريع.',
  hr_viewer: 'عرض بيانات HR فقط حسب المشاريع الممنوحة.',
};

const STAFF_ACTION_FLAGS = [
  ['canCreateWo', 'إضافة أوامر العمل', true],
  ['canCloseWo', 'إغلاق أوامر العمل', true],
  ['canEditWo', 'تعديل أمر العمل وإعادة فتحها', true],
  ['canDeliverWo', 'تسليم أوامر العمل', true],
];

const ADMIN_ONLY_SECTIONS = new Set(['users', 'import-legacy']);
const STAFF_LIMIT_MAX = 50;

const FLAG_COLS = {
  canCreateWo: 'can_create_wo', canCloseWo: 'can_close_wo', canEditWo: 'can_edit_wo',
  canDeliverWo: 'can_deliver_wo', canDeleteWoAttachments: 'can_delete_wo_attachments',
};

function initialUserSections(user) {
  if (!user) return new Set();
  if (user.allowed_sections !== null && user.allowed_sections !== undefined) {
    return new Set(String(user.allowed_sections).split(',').map((s) => s.trim()).filter(Boolean));
  }
  const hidden = new Set(String(user.hidden_sections || '').split(',').map((s) => s.trim()).filter(Boolean));
  const out = new Set();
  if (user.role === 'admin') {
    for (const s of SECTION_DEFS) if (!hidden.has(s.key)) out.add(s.key);
  } else if (user.role === 'technician') {
    if (!hidden.has('work-orders')) out.add('work-orders');
  } else if (['hr_manager','hr_staff','hr_viewer'].includes(user.role)) {
    if (!hidden.has('hr')) out.add('hr');
  } else {
    if (!hidden.has('work-orders')) out.add('work-orders');
    if (user.show_dashboard && !hidden.has('dashboard')) out.add('dashboard');
    if (user.show_contractors) {
      for (const k of ['contractors', 'contracts', 'visits']) if (!hidden.has(k)) out.add(k);
    }
    if (user.show_admin) {
      for (const k of ['reports', 'activity']) if (!hidden.has(k)) out.add(k);
    }
  }
  return out;
}

function sitesText(raw) {
  return String(raw || '').split(',').map((s) => s.trim()).filter(Boolean)
    .map((s) => siteShort(s)).join(' · ') || '—';
}

function roleLabel(role, isOwner) {
  if (isOwner) return 'مدير النظام (ميثاق)';
  return (state.meta.roles || {})[role] || role;
}

export async function render(el, ctx) {
  let items = [];
  let q = '';

  el.innerHTML = `
    ${viewHeader({
      title: 'إدارة المستخدمين',
      sub: 'إدارة حسابات المستخدمين وأدوارهم ومواقعهم.',
      actions: `${state.perms.canCreateUsers ? `<button type="button" class="btn btn-primary" id="us-add">${icon('plus')} مستخدم جديد</button>` : ''}`,
    })}
    <div class="toolbar">
      <div class="search-field">${icon('search')}
        <input type="search" id="us-q" placeholder="بحث بالاسم أو اسم المستخدم…" autocomplete="off">
      </div>
      <div class="spacer"></div>
      <span class="fs-12 text-muted" id="us-count"></span>
    </div>
    <section class="panel mt-3" style="overflow:hidden">
      <div class="table-wrap"><table class="data">
        <thead><tr><th>المستخدم</th><th>الدور</th><th>المواقع</th><th>التواصل</th><th>الحالة</th><th>آخر دخول</th><th></th></tr></thead>
        <tbody id="us-body">${skeletonRows(6, 6)}</tbody>
      </table></div>
    </section>

    <section class="panel mt-4" style="overflow:hidden">
      <div class="panel-head">
        <div>
          <h3>${icon('map-pin', 'icon-sm')} مواقع المنشآت</h3>
          <div class="sub">المواقع المتاحة في أوامر العمل والزيارات والفلاتر.</div>
        </div>
        <button type="button" class="btn btn-sm btn-primary" id="site-add">${icon('plus')} إضافة موقع</button>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>الرمز</th><th>الاسم العربي</th><th>الاسم الإنجليزي</th><th></th></tr></thead>
        <tbody id="site-body">${skeletonRows(2, 4)}</tbody>
      </table></div>
    </section>`;

  const body = el.querySelector('#us-body');
  const count = el.querySelector('#us-count');
  const siteBody = el.querySelector('#site-body');
  let sites = [];

  function renderSites() {
    if (!sites.length) {
      siteBody.innerHTML = `<tr><td colspan="4">${emptyState({ iconName: 'map-pin', title: 'لا توجد مواقع' })}</td></tr>`;
      return;
    }
    siteBody.innerHTML = sites.map((s) => `<tr>
      <td class="mono">${esc(s.id)}</td>
      <td>${esc(s.nameAr)}</td>
      <td dir="ltr" style="text-align:right">${esc(s.nameEn)}</td>
      <td class="cell-actions"><button type="button" class="row-icon-btn" data-site-edit="${esc(s.id)}" title="تعديل">${icon('edit')}</button></td>
    </tr>`).join('');
    siteBody.querySelectorAll('[data-site-edit]').forEach((b) => b.addEventListener('click', () => {
      const s = sites.find((x) => x.id === b.dataset.siteEdit);
      if (s) openSiteForm(s);
    }));
  }

  async function loadSites() {
    try {
      const res = await api.get('/api/sites');
      sites = res.sites || [];
      renderSites();
    } catch (err) { errorToast(err); }
  }

  function openSiteForm(site) {
    const isEdit = !!site;
    const m = modal({
      title: isEdit ? 'تعديل موقع' : 'إضافة موقع',
      sub: isEdit ? site.id : 'سيظهر الموقع مباشرة في أوامر العمل والزيارات',
      body: `<div id="sf-err" class="alert alert-error hidden mb-3"></div>
        <div class="form-grid">
          ${field('رمز الموقع (إنجليزي)', `<input class="input mono" name="code" dir="ltr" maxlength="20" ${isEdit ? 'disabled' : 'required'} value="${esc(site?.id || '')}" placeholder="مثال: Riyadh">`, { required: !isEdit, hint: isEdit ? 'لا يمكن تغيير الرمز بعد الإنشاء' : 'حروف/أرقام إنجليزية بطول 2–20 حرفاً' })}
          ${field('الاسم العربي', `<input class="input" name="nameAr" required maxlength="100" value="${esc(site?.nameAr || '')}">`, { required: true })}
          ${field('الاسم الإنجليزي', `<input class="input" name="nameEn" maxlength="100" dir="ltr" value="${esc(site?.nameEn || '')}">`, { span: true })}
        </div>`,
      footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
        <button type="button" class="btn btn-primary" data-save>${icon('check')} ${isEdit ? 'حفظ' : 'إضافة'}</button>`,
    });
    const err = m.body.querySelector('#sf-err');
    m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
    m.foot.querySelector('[data-save]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const form = m.body;
      const payload = {
        code: form.querySelector('[name=code]').value.trim(),
        nameAr: form.querySelector('[name=nameAr]').value.trim(),
        nameEn: form.querySelector('[name=nameEn]').value.trim(),
      };
      err.classList.add('hidden');
      setLoading(btn, true);
      try {
        const res = isEdit
          ? await api.patch(`/api/sites/${encodeURIComponent(site.id)}`, payload)
          : await api.post('/api/sites', payload);
        state.meta.sites = res.sites || state.meta.sites;
        sites = res.sites || [];
        renderSites();
        toast(res.message || 'تم الحفظ.', 'success');
        m.close();
      } catch (e2) {
        err.textContent = e2.message;
        err.classList.remove('hidden');
        errorToast(e2);
        setLoading(btn, false);
      }
    });
  }

  function paint() {
    const term = q.toLowerCase();
    const list = items.filter((u) => {
      if (!term) return true;
      const hay = [
        u.name, u.username, u.position, u.phone, u.email,
        roleLabel(u.role, u.is_owner), sitesText(u.allowed_sites),
        u.active ? 'نشط active' : 'معطل disabled',
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(term);
    });
    count.textContent = `${list.length} من ${items.length}`;
    if (!list.length) {
      body.innerHTML = `<tr><td colspan="7">${emptyState({ iconName: 'users-cog', title: 'لا يوجد مستخدمون مطابقون' })}</td></tr>`;
      return;
    }
    body.innerHTML = list.map((u) => `<tr>
      <td>
        <div class="meta-inline">
          ${avatarHtml({ id: u.id, name: u.name, avatarUpdatedAt: u.avatar_mime ? u.avatar_updated_at : null }, 'sm')}
          <div>
            <div class="cell-main">${esc(u.name)}${u.must_change_password ? ' <span class="badge badge-amber fs-11">تغيير كلمة المرور</span>' : ''}</div>
            <div class="cell-sub mono">${esc(u.username)}${u.position ? ' · ' + esc(u.position) : ''}</div>
          </div>
        </div>
      </td>
      <td class="cell-nowrap"><span class="badge badge-soft">${esc(roleLabel(u.role, u.is_owner))}</span></td>
      <td class="cell-nowrap fs-12">${esc(sitesText(u.allowed_sites))}</td>
      <td>
        <div class="fs-12">${u.phone ? esc(u.phone) : '<span class="text-muted">—</span>'}</div>
        <div class="cell-sub">${u.email ? esc(u.email) : ''}</div>
      </td>
      <td class="cell-nowrap">${u.active ? '<span class="badge badge-emerald"><span class="dot"></span>نشط</span>' : '<span class="badge badge-slate">معطّل</span>'}</td>
      <td class="cell-nowrap fs-11">${u.last_login_at ? esc(fmtDateTime(u.last_login_at)) : '—'}</td>
      <td class="cell-actions">
        ${u.is_owner ? `<span class="badge badge-amber" title="حساب محمي لا يمكن تعديله أو تعطيله أو حذفه">${icon('lock', 'icon-sm')} محمي</span>` : `
        <button type="button" class="row-icon-btn" data-edit="${u.id}" title="تعديل">${icon('edit')}</button>
        ${state.perms.canDisableUsers && u.id !== state.user.id ? (u.active
          ? `<button type="button" class="row-icon-btn danger" data-disable="${u.id}" title="تعطيل">${icon('lock')}</button>`
          : `<button type="button" class="row-icon-btn" data-enable="${u.id}" title="تفعيل">${icon('check-circle')}</button>`) : ''}
        ${state.perms.canDisableUsers && u.id !== state.user.id ? `<button type="button" class="row-icon-btn danger" data-del="${u.id}" title="حذف نهائي">${icon('trash')}</button>` : ''}`}
      </td>
    </tr>`).join('');

    body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const u = items.find((x) => x.id === Number(b.dataset.edit));
      if (u) openForm(u, paintAndLoad);
    }));
    body.querySelectorAll('[data-disable]').forEach((b) => b.addEventListener('click', async () => {
      const u = items.find((x) => x.id === Number(b.dataset.disable));
      const ok = await confirmDialog({
        title: 'تعطيل المستخدم',
        message: `سيتم تعطيل حساب «${u.name}» وإنهاء جلساته الحالية.`,
        confirmText: 'تعطيل', danger: true,
      });
      if (!ok) return;
      try {
        await api.patch(`/api/users/${u.id}`, { active: false });
        toast('تم تعطيل المستخدم.', 'success');
        load();
      } catch (err) { errorToast(err); }
    }));
    body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const u = items.find((x) => x.id === Number(b.dataset.del));
      if (!u) return;
      const ok = await confirmDialog({
        title: 'حذف المستخدم',
        message: `سيتم حذف المستخدم «${u.name}» نهائياً ولا يمكن التراجع.`,
        confirmText: 'حذف نهائي', danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/api/users/${u.id}`);
        toast('تم حذف المستخدم نهائياً.', 'success');
        load();
      } catch (err) { errorToast(err); }
    }));
    body.querySelectorAll('[data-enable]').forEach((b) => b.addEventListener('click', async () => {
      const u = items.find((x) => x.id === Number(b.dataset.enable));
      try {
        await api.patch(`/api/users/${u.id}`, { active: true });
        toast('تم تفعيل المستخدم.', 'success');
        load();
      } catch (err) { errorToast(err); }
    }));
  }

  async function load() {
    try {
      const res = await api.get('/api/users');
      items = res.items;
      paint();
    } catch (err) { errorToast(err); }
  }

  function paintAndLoad() { load(); }

  el.querySelector('#us-q').addEventListener('input', (e) => { q = e.target.value.trim(); paint(); });
  el.querySelector('#us-add')?.addEventListener('click', () => openForm(null, load));
  el.querySelector('#site-add').addEventListener('click', () => openSiteForm(null));

  await Promise.all([load(), loadSites()]);
}

export function openForm(user, onDone) {
  if (user?.is_owner) return;
  const isNew = !user;
  const roleKeys = Object.keys(state.meta.roles || {});
  const sites = state.meta.sites || [];

  const bodyHtml = `
    <div id="uf-err" class="alert alert-error hidden" style="margin-bottom:12px"></div>
    <div class="form-grid">
      ${field('الاسم الكامل', `<input class="input" name="name" required maxlength="120" value="${esc(user?.name || '')}">`, { required: true })}
      ${field('اسم المستخدم (إنجليزي)', `<input class="input mono" name="username" ${isNew ? 'required' : 'disabled'} maxlength="60" dir="ltr" value="${esc(user?.username || '')}">`, {
        required: isNew,
        hint: isNew ? 'حروف/أرقام إنجليزية بطول 3 أحرف على الأقل' : 'لا يمكن تغيير اسم المستخدم',
      })}
      ${field('المسمى الوظيفي', `<input class="input" name="position" maxlength="120" value="${esc(user?.position || '')}">`)}
      ${field('الدور', `<select class="input" name="role">
        ${roleKeys.map((k) => `<option value="${k}" ${user?.role === k ? 'selected' : ''}>${esc(state.meta.roles[k])}</option>`).join('')}
      </select><div class="hint" id="uf-role-hint"></div>`, { required: true })}
      ${field('الجوال', `<input class="input" name="phone" maxlength="50" dir="ltr" value="${esc(user?.phone || '')}">`)}
      ${field('البريد الإلكتروني', `<input class="input" name="email" type="email" maxlength="150" dir="ltr" value="${esc(user?.email || '')}">`)}
      ${field(isNew ? 'كلمة المرور' : 'إعادة تعيين كلمة المرور', `<input class="input" name="password" type="password" autocomplete="new-password" minlength="8" ${isNew ? 'required' : ''} placeholder="${isNew ? '' : 'اتركه فارغاً للإبقاء على الحالية'}">`, {
        span: true,
        required: isNew,
        hint: isNew ? '8 أحرف على الأقل — سيُطلب من المستخدم تغييرها عند أول دخول' : 'عند التعيين سيُطلب من المستخدم تغييرها عند أول دخول',
      })}
    </div>
    <div id="uf-admin-user-box" style="display:none;margin-top:10px">
      <div class="field">
        <label>صلاحيات إدارة حسابات المستخدمين</label>
        <div style="display:grid;gap:8px">
          <label class="checkbox"><input type="checkbox" name="canCreateUsers" ${isNew ? '' : (user?.can_create_users ? 'checked' : '')}> السماح بإنشاء حسابات مستخدمين جديدة</label>
          <label class="checkbox"><input type="checkbox" name="canDisableUsers" ${isNew ? '' : (user?.can_disable_users ? 'checked' : '')}> السماح بتعطيل وتفعيل وحذف حسابات المستخدمين</label>
        </div>
      </div>
    </div>
    <div id="uf-hr-permissions" style="display:none;margin-top:10px">
      <div class="field">
        <label>مشاريع الموارد البشرية والصلاحيات</label>
        <div class="hint" style="margin-bottom:8px">اختر عددًا غير محدود من المشاريع وحدد صلاحيات كل مشروع بصورة منفصلة.</div>
        <div id="uf-hr-project-list">جارٍ تحميل المشاريع…</div>
      </div>
    </div>
    <div id="uf-staff-box" style="display:none;margin-top:6px">
      <div class="field" id="uf-staff-actions">
        <label>صلاحيات أوامر العمل</label>
        <div style="display:grid;gap:8px" id="uf-action-flags">
          ${STAFF_ACTION_FLAGS.map(([k, label, dflt]) => {
            const checked = isNew ? dflt : !!user[FLAG_COLS[k]];
            return `<label class="checkbox"><input type="checkbox" name="${k}" ${checked ? 'checked' : ''}> ${label}</label>`;
          }).join('')}
        </div>
      </div>
      <div class="field" id="uf-staff-images" style="margin-top:10px">
        <label>الصور والمرفقات على أمر العمل</label>
        <div class="form-grid" style="align-items:start">
          ${field('حد الصور على أمر العمل الواحد', `<input class="input" type="number" name="maxWoAttachments" min="1" max="${STAFF_LIMIT_MAX}" step="1" dir="ltr" value="${esc(String(user?.max_wo_attachments ?? 4))}">`, { hint: `اختر عدد الصور/المرفقات المسموح بها لكل أمر عمل (من 1 إلى ${STAFF_LIMIT_MAX}).` })}
          <div class="field">
            <label>حذف الصور على أمر العمل</label>
            <label class="checkbox"><input type="checkbox" name="canDeleteWoAttachments" ${(isNew ? true : !!user?.can_delete_wo_attachments) ? 'checked' : ''}> السماح للموظف بحذف الصور والمرفقات</label>
            <div class="hint">إذا لم يتم التحديد لا يستطيع الموظف حذف أي صورة/مرفق على أمر العمل حتى التي رفعها.</div>
          </div>
        </div>
      </div>
    </div>
    <div class="field" id="uf-sections-box" style="margin-top:10px">
      <label>إظهار الأقسام</label>
      <div class="hint" style="margin-bottom:6px">ضع علامة «صح» على كل قسم تريد إظهاره والسماح للمستخدم بدخوله — أي قسم بدون «صح» سيختفي ويُرفض الدخول إليه.</div>
      <label class="checkbox" style="font-weight:600"><input type="checkbox" id="uf-select-all"> تحديد الكل</label>
      <div style="display:grid;gap:8px;margin-top:8px" id="uf-allowed-sections">
        ${(() => {
          const initial = initialUserSections(user);
          return SECTION_DEFS.map((s) => {
            const adminOnly = ADMIN_ONLY_SECTIONS.has(s.key);
            const checked = !isNew && initial.has(s.key);
            return `<label class="checkbox"><input type="checkbox" name="allowSection" value="${esc(s.key)}" ${adminOnly ? 'data-admin-only="1"' : ''} ${checked ? 'checked' : ''}> <span>${esc(s.group)}</span> — <span>${esc(s.label)}</span>${adminOnly ? ' <span class="fs-11 text-muted">(للمدير فقط)</span>' : ''}</label>`;
          }).join('');
        })()}
      </div>
    </div>
    <div class="field" style="margin-top:6px">
      <label>المواقع المسموحة</label>
      <div class="flex-center gap-3" id="uf-sites" style="flex-wrap:wrap">
        ${sites.map((s) => `<label class="checkbox"><input type="checkbox" value="${s.id}" ${String(user?.allowed_sites || 'Eye,Dhahran').split(',').includes(s.id) ? 'checked' : ''}> ${esc(s.nameAr)}</label>`).join('')}
      </div>
    </div>
    ${user ? `<div class="field"><label class="checkbox" style="font-weight:500"><input type="checkbox" name="active" ${user.active ? 'checked' : ''}> الحساب نشط</label></div>` : ''}`;

  const m = modal({
    title: isNew ? 'إضافة مستخدم' : 'تعديل المستخدم',
    sub: isNew ? 'سيتم إنشاء الحساب مع صلاحيات الدور المحدد' : user.username,
    body: bodyHtml,
    footer: `<button type="button" class="btn" data-cancel>إلغاء</button>
             <button type="button" class="btn btn-primary" data-save>${icon('check')} ${isNew ? 'إنشاء الحساب' : 'حفظ التغييرات'}</button>`,
  });

  const form = m.overlay.querySelector('.modal-body');
  const err = m.overlay.querySelector('#uf-err');
  const roleSel = form.querySelector('[name=role]');
  const roleHint = form.querySelector('#uf-role-hint');
  const staffBox = form.querySelector('#uf-staff-box');
  const hrBox = form.querySelector('#uf-hr-permissions');
  const siteBoxes = [...form.querySelectorAll('#uf-sites input')];
  const sectionBoxes = [...form.querySelectorAll('input[name=allowSection]')];
  const selectAll = form.querySelector('#uf-select-all');
  let sectionsDirty = !isNew;

  async function loadHrProjectPermissions(role) {
    if (!hrBox) return;
    hrBox.style.display = ['hr_manager','hr_staff','hr_viewer'].includes(role) ? '' : 'none';
    if (!['hr_manager','hr_staff','hr_viewer'].includes(role)) return;
    const list = hrBox.querySelector('#uf-hr-project-list');
    try {
      const [projectRes, permissionRes] = await Promise.all([
        api.get('/api/hr/projects'),
        isNew ? Promise.resolve({projects:[],tabs:[]}) : api.get(`/api/hr/user-project-permissions/${user.id}`),
      ]);
      const granted = new Map((permissionRes.projects || []).map((p) => [p.project_number, p]));
      list.innerHTML = (projectRes.projects || []).map((p) => {
        const g = granted.get(p.projectNumber) || {};
        return `<div class="panel mb-2" style="padding:10px">
          <label class="checkbox"><input type="checkbox" name="hrProject" value="${esc(p.projectNumber)}" ${g.project_number ? 'checked' : ''}>
            <b>${esc(p.projectName)}</b> <span class="mono text-muted">${esc(p.projectNumber)}</span>
          </label>
          <div class="form-grid mt-2" style="grid-template-columns:repeat(3,minmax(120px,1fr))">
            ${[
              ['canView','مشاهدة',g.can_view !== undefined ? !!g.can_view : true],
              ['canEdit','تعديل',!!g.can_edit],
              ['canUpload','رفع',!!g.can_upload],
              ['canApprove','اعتماد',!!g.can_approve],
              ['canRestore','استعادة',!!g.can_restore],
              ['canManageSettings','إعدادات',!!g.can_manage_settings],
            ].map(([key,label,checked]) => `<label class="checkbox"><input type="checkbox" data-project="${esc(p.projectNumber)}" data-perm="${key}" ${checked ? 'checked' : ''}> ${label}</label>`).join('')}
          </div>
        </div>`;
      }).join('') || '<div class="text-muted fs-12">لا توجد مشاريع HR بعد. ستظهر المشاريع عند استيراد MASTER DATA.</div>';
    } catch (err) {
      list.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  }

  function syncSelectAll() {
    const enabled = sectionBoxes.filter((b) => !b.disabled);
    selectAll.checked = enabled.length > 0 && enabled.every((b) => b.checked);
  }

  selectAll.addEventListener('change', () => {
    sectionsDirty = true;
    sectionBoxes.forEach((b) => {
      if (!b.disabled) b.checked = selectAll.checked;
    });
  });
  sectionBoxes.forEach((b) => b.addEventListener('change', () => {
    sectionsDirty = true;
    syncSelectAll();
  }));

  function applyRoleRule() {
    const role = roleSel.value;
    roleHint.textContent = ROLE_HINTS[role] || '';
    translateDom(roleHint);
    const showImages = role === 'staff' || role === 'technician';
    staffBox.style.display = showImages ? '' : 'none';
    loadHrProjectPermissions(role);
    form.querySelector('#uf-admin-user-box').style.display = role === 'admin' ? '' : 'none';
    form.querySelector('#uf-staff-actions').style.display = role === 'staff' ? '' : 'none';
    if (!sectionsDirty) {
      const isHrRole = ['hr_manager','hr_staff','hr_viewer'].includes(role);
      sectionBoxes.forEach((b) => { b.checked = role === 'admin' || (isHrRole && b.value === 'hr'); });
    }
    sectionBoxes.forEach((b) => {
      const adminOnly = b.dataset.adminOnly === '1';
      b.disabled = adminOnly && role !== 'admin';
      if (b.disabled) b.checked = false;
      const lbl = b.closest('label');
      if (lbl) lbl.style.opacity = b.disabled ? '0.55' : '';
    });
    syncSelectAll();
  }
  roleSel.addEventListener('change', applyRoleRule);
  applyRoleRule();

  m.foot.querySelector('[data-cancel]').addEventListener('click', m.close);
  const saveBtn = m.foot.querySelector('[data-save]');

  saveBtn.addEventListener('click', async () => {
    err.classList.add('hidden');
    const get = (n) => form.querySelector(`[name=${n}]`);
    const name = get('name').value.trim();
    if (!name) { err.textContent = 'الاسم مطلوب.'; err.classList.remove('hidden'); return; }
    const password = get('password').value;
    if (isNew && password.length < 8) { err.textContent = 'كلمة المرور يجب ألا تقل عن 8 أحرف.'; err.classList.remove('hidden'); return; }
    if (!isNew && password && password.length < 8) { err.textContent = 'كلمة المرور يجب ألا تقل عن 8 أحرف.'; err.classList.remove('hidden'); return; }

    const selectedRole = roleSel.value;
    const payload = {
      name,
      position: get('position').value.trim() || null,
      role: selectedRole,
      phone: get('phone').value.trim() || null,
      email: get('email').value.trim() || null,
      allowedSites: siteBoxes.filter((c) => c.checked).map((c) => c.value),
      allowedSections: sectionBoxes.filter((c) => c.checked && !c.disabled).map((c) => c.value),
    };
    if (selectedRole === 'admin') {
      payload.canCreateUsers = !!get('canCreateUsers').checked;
      payload.canDisableUsers = !!get('canDisableUsers').checked;
    }
    if (selectedRole === 'staff' || selectedRole === 'technician') {
      if (selectedRole === 'staff') {
        for (const [k] of STAFF_ACTION_FLAGS) payload[k] = !!get(k).checked;
      }
      payload.canDeleteWoAttachments = !!get('canDeleteWoAttachments').checked;
      const maxRaw = String(get('maxWoAttachments').value).trim();
      const maxVal = Number(maxRaw);
      if (!maxRaw || !Number.isInteger(maxVal) || maxVal < 1 || maxVal > STAFF_LIMIT_MAX) {
        err.textContent = `حد الصور على أمر العمل يجب أن يكون رقماً من 1 إلى ${STAFF_LIMIT_MAX}.`;
        err.classList.remove('hidden');
        return;
      }
      payload.maxWoAttachments = maxVal;
    }
    if (isNew) {
      payload.username = get('username').value.trim();
      if (!payload.username) { err.textContent = 'اسم المستخدم مطلوب.'; err.classList.remove('hidden'); return; }
    }
    if (password) payload.password = password;
    const activeBox = get('active');
    if (activeBox) payload.active = activeBox.checked;

    setLoading(saveBtn, true);
    try {
      let savedId = user?.id;
      if (isNew) {
        const created = await api.post('/api/users', payload);
        savedId = created.id;
        toast('تم إنشاء الحساب.', 'success');
      } else {
        await api.patch(`/api/users/${user.id}`, payload);
        toast('تم تحديث المستخدم.', 'success');
      }
      if (['hr_manager','hr_staff','hr_viewer'].includes(selectedRole) && savedId) {
        const selectedProjects = [...form.querySelectorAll('input[name=hrProject]:checked')];
        const projects = selectedProjects.map((box) => {
          const number = box.value;
          const getPerm = (key) => [...form.querySelectorAll('input[data-project][data-perm]')]
            .some((p) => p.dataset.project === number && p.dataset.perm === key && p.checked);
          return { projectNumber:number, canView:getPerm('canView'), canEdit:getPerm('canEdit'), canUpload:getPerm('canUpload'), canApprove:getPerm('canApprove'), canRestore:getPerm('canRestore'), canManageSettings:getPerm('canManageSettings') };
        });
        await api.put(`/api/hr/user-project-permissions/${savedId}`, {
          projects,
          tabs: ['dashboard','employees','master','files','warnings','leaves','oracle','contracts','archive','reports','templates','audit'],
        });
      }
      m.close();
      if (onDone) onDone();
    } catch (e) {
      err.textContent = e.message || 'تعذر حفظ البيانات.';
      err.classList.remove('hidden');
      setLoading(saveBtn, false);
    }
  });
}
