import { api, uploadAvatar } from '../api.js';
import { state, siteName, refresh } from '../state.js';
import { esc, icon, fmtDateTime, avatarHtml } from '../utils.js';
import { viewHeader, toast, errorToast, setLoading, field, confirmDialog } from '../ui.js';

function resizeAvatar(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const sw = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = Math.floor((img.naturalWidth - sw) / 2);
        const sy = Math.floor((img.naturalHeight - sw) / 2);
        const size = 400;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const c = canvas.getContext('2d');
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, size, size);
        c.drawImage(img, sx, sy, sw, sw, 0, 0, size, size);
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('تعذر معالجة الصورة.'));
        }, 'image/jpeg', 0.88);
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذر قراءة الصورة.')); };
    img.src = url;
  });
}

export async function render(el, ctx) {
  const u = state.user;
  const sites = (u.allowedSites || []).map((id) => (state.meta.sites || []).some((s) => s.id === id) ? siteName(id) : id);
  const hasAvatar = !!u.avatarUpdatedAt;

  el.innerHTML = `
    ${viewHeader({ title: 'ملفي الشخصي', sub: 'بيانات الحساب وكلمة المرور' })}
    <div class="detail-grid">
      <div style="min-width:0;display:flex;flex-direction:column;gap:16px">
        <section class="panel card-pad">
          <div class="meta-inline" style="align-items:center;gap:14px;flex-wrap:wrap">
            <div id="pf-avatar">${avatarHtml(u, 'lg')}</div>
            <div style="min-width:0;flex:1">
              <h3 style="margin:0;font-size:18px">${esc(u.name)}</h3>
              <div class="text-muted fs-12 mono">${esc(u.username)}${u.position ? ' · ' + esc(u.position) : ''}</div>
              <div class="flex-center gap-2 mt-2" style="flex-wrap:wrap">
                <span class="badge badge-soft">${esc(state.roleLabel || u.role)}</span>
                ${sites.map((s) => `<span class="badge badge-slate">${esc(s)}</span>`).join('')}
              </div>
            </div>
            <div class="flex-center gap-2" style="flex-wrap:wrap">
              <input type="file" id="pf-file" accept="image/png,image/jpeg,image/webp" class="hidden">
              <button type="button" class="btn btn-sm btn-primary" id="pf-upload">${icon('camera')} ${hasAvatar ? 'تغيير الصورة' : 'إضافة صورة'}</button>
              ${hasAvatar ? `<button type="button" class="btn btn-sm btn-danger" id="pf-remove-avatar">${icon('trash')} إزالة الصورة</button>` : ''}
            </div>
          </div>
          <div class="hint" style="margin-top:8px">صورة شخصية بصيغة PNG أو JPG أو WebP (بحد أقصى 4 ميجابايت).</div>
          <div class="info-grid" style="margin-top:18px">
            <div class="info-item"><div class="k">اسم المستخدم</div><div class="v mono">${esc(u.username)}</div></div>
            <div class="info-item"><div class="k">الدور</div><div class="v">${esc(state.roleLabel || u.role)}</div></div>
            <div class="info-item"><div class="k">آخر تسجيل دخول</div><div class="v">${u.lastLoginAt ? esc(fmtDateTime(u.lastLoginAt)) : '—'}</div></div>
            <div class="info-item"><div class="k">حالة كلمة المرور</div><div class="v">${u.mustChangePassword ? '<span class="badge badge-amber">مطلوب تغييرها</span>' : '<span class="badge badge-emerald">محدّثة</span>'}</div></div>
          </div>
          <div class="alert alert-info" style="margin-top:14px">
            ${icon('shield')}
            <div>لتغيير دورك أو مواقعك تواصل مع مدير النظام.</div>
          </div>
        </section>

        <section class="panel card-pad">
          <div class="panel-head" style="padding:0 0 10px;border:0">
            <div><h3 style="margin:0;font-size:15px">${icon('lock')} تغيير كلمة المرور</h3></div>
          </div>
          <div id="pf-err" class="alert alert-error hidden" style="margin-bottom:12px"></div>
          <div id="pf-ok" class="alert alert-success hidden" style="margin-bottom:12px"></div>
          <form id="pf-form" autocomplete="off">
            <div class="form-grid">
              ${field('كلمة المرور الحالية', '<input class="input" name="oldPassword" type="password" autocomplete="current-password" required>', { required: true })}
              ${field('كلمة المرور الجديدة', '<input class="input" name="newPassword" type="password" autocomplete="new-password" minlength="8" required>', { required: true, hint: '8 أحرف على الأقل' })}
              ${field('تأكيد كلمة المرور الجديدة', '<input class="input" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required>', { required: true, span: true })}
            </div>
            <div class="flex-center gap-2 mt-3">
              <button type="submit" class="btn btn-primary" id="pf-save">${icon('check')} حفظ كلمة المرور</button>
              <span class="fs-11 text-muted">عند التغيير تُنهى جلساتك على الأجهزة الأخرى.</span>
            </div>
          </form>
        </section>
      </div>

      <aside class="side-card">
        <div class="mini-card">
          <div class="mc-head">${icon('shield')} نصائح أمان</div>
          <ul class="fs-12 text-muted" style="margin:0;padding-inline-start:18px;line-height:2">
            <li>استخدم كلمة مرور فريدة لا تقل عن 8 أحرف.</li>
            <li>لا تشارك بيانات دخولك مع أي شخص.</li>
            <li>سجّل الخروج عند استخدام جهاز مشترك.</li>
            <li>تُقفل الحساب مؤقتاً بعد محاولات دخول خاطئة متكررة.</li>
          </ul>
        </div>
        <div class="mini-card">
          <div class="mc-head">${icon('clock')} الجلسة</div>
          <div class="fs-12 text-muted">جلسة آمنة تنتهي تلقائياً عند عدم الاستخدام وفق سياسة النظام.</div>
        </div>
      </aside>
    </div>`;

  const form = el.querySelector('#pf-form');
  const err = el.querySelector('#pf-err');
  const ok = el.querySelector('#pf-ok');
  const btn = el.querySelector('#pf-save');
  const fileInput = el.querySelector('#pf-file');
  const uploadBtn = el.querySelector('#pf-upload');
  const removeBtn = el.querySelector('#pf-remove-avatar');

  function applyUser(updated) {
    state.user = { ...state.user, ...updated };
    window.dispatchEvent(new CustomEvent('mithaq:user'));
    refresh();
  }

  uploadBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      errorToast(new Error('صيغة الصورة غير مدعومة (المسموح: PNG أو JPG أو WebP).'));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      errorToast(new Error('حجم الصورة كبير جداً.'));
      return;
    }
    setLoading(uploadBtn, true);
    try {
      const blob = await resizeAvatar(file);
      const fd = new FormData();
      fd.append('file', blob, 'avatar.jpg');
      const res = await uploadAvatar(fd);
      toast(res.message || 'تم تحديث الصورة الشخصية.', 'success');
      applyUser(res.user);
    } catch (e2) {
      errorToast(e2);
      setLoading(uploadBtn, false);
    }
  });

  if (removeBtn) {
    removeBtn.addEventListener('click', async () => {
      const yes = await confirmDialog({
        title: 'إزالة الصورة الشخصية',
        message: 'سيتم إزالة صورتك الشخصية من حسابك.',
        confirmText: 'إزالة',
        danger: true,
      });
      if (!yes) return;
      setLoading(removeBtn, true);
      try {
        const res = await api.del('/api/auth/avatar');
        toast(res.message || 'تمت إزالة الصورة الشخصية.', 'success');
        applyUser(res.user);
      } catch (e2) {
        errorToast(e2);
        setLoading(removeBtn, false);
      }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    ok.classList.add('hidden');
    const oldPassword = form.querySelector('[name=oldPassword]').value;
    const newPassword = form.querySelector('[name=newPassword]').value;
    const confirmPassword = form.querySelector('[name=confirmPassword]').value;
    if (newPassword.length < 8) {
      err.textContent = 'كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف.';
      err.classList.remove('hidden');
      return;
    }
    if (newPassword !== confirmPassword) {
      err.textContent = 'تأكيد كلمة المرور لا يطابق الكلمة الجديدة.';
      err.classList.remove('hidden');
      return;
    }
    setLoading(btn, true);
    try {
      const res = await api.post('/api/auth/password', { oldPassword, newPassword });
      ok.textContent = res.message || 'تم تغيير كلمة المرور بنجاح.';
      ok.classList.remove('hidden');
      toast('تم تغيير كلمة المرور.', 'success');
      form.reset();
      state.user.mustChangePassword = false;
    } catch (e2) {
      err.textContent = e2.message || 'تعذر تغيير كلمة المرور.';
      err.classList.remove('hidden');
    } finally {
      setLoading(btn, false);
    }
  });
}
