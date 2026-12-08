import { api, qstring } from '../api.js';
import { esc, icon, fmtDateTime, fmtBytes, debounce } from '../utils.js';
import { state } from '../state.js';
import {
  viewHeader, skeletonRows, emptyState, errorToast, toast, setLoading,
} from '../ui.js';

const NATIVE_DOC = 'application/vnd.google-apps.';

function fileActions(row) {
  const actions = [];
  if (!String(row.mime || '').startsWith(NATIVE_DOC)) {
    actions.push(`<a class="btn btn-sm" href="/api/drive/files/${encodeURIComponent(row.id)}/content">${icon('download')} تنزيل</a>`);
  }
  if (row.web_link) {
    actions.push(`<a class="btn btn-sm btn-ghost" href="${esc(row.web_link)}" target="_blank" rel="noopener">${icon('external')} فتح</a>`);
  }
  return actions.join(' ');
}

export async function render(el, ctx) {
  const F = {
    q: ctx.query.q || '',
    folder: ctx.query.folder || '',
    contractorId: ctx.query.contractorId || '',
  };
  let data = null;

  el.innerHTML = `
    ${viewHeader({
      title: 'ملفات مقاولي الباطن — Google Drive',
      sub: 'عرض وتنزيل ملفات المقاولين والزيارات المحفوظة في مجلد Google Drive',
    })}
    <div id="dr-status"></div>
    <div class="toolbar">
      <div class="search-field">
        ${icon('search')}
        <input type="search" id="dr-q" placeholder="بحث باسم الملف…" value="${esc(F.q)}" autocomplete="off">
      </div>
      <div class="spacer"></div>
      ${state.perms.canManageContractors ? `<button type="button" class="btn btn-primary" id="dr-sync">${icon('refresh')} مزامنة من Drive</button>` : ''}
    </div>
    <div class="chips" id="dr-chips" style="margin-top:12px"></div>
    <section class="panel mt-3" style="overflow:hidden">
      <div class="table-wrap"><table class="data">
        <thead><tr><th>الملف</th><th>مجلد المقاول</th><th>المقاول المرتبط</th><th>الحجم</th><th>آخر تعديل</th><th></th></tr></thead>
        <tbody id="dr-body">${skeletonRows(6)}</tbody>
      </table></div>
      <div id="dr-empty"></div>
    </section>`;

  const statusEl = el.querySelector('#dr-status');
  const bodyEl = el.querySelector('#dr-body');
  const chipsEl = el.querySelector('#dr-chips');

  function refreshUrl() {
    history.replaceState(null, '', `#/drive${qstring(F)}`);
  }

  async function load() {
    try {
      const status = await api.get('/api/drive/status');
      if (!status.configured) {
        statusEl.innerHTML = `
          <div class="alert alert-info" style="margin-bottom:14px">
            ${icon('alert')}
            <div>
              <b>Google Drive غير مهيأ بعد.</b> يحتاج المدير إلى إضافة المتغيرات:
              <code>GOOGLE_SA_JSON</code> (مفتاح حساب الخدمة) و <code>GOOGLE_DRIVE_FOLDER_ID</code>
              (مجلد جذر يضم مجلداً لكل مقاول، مع مشاركته مع بريد حساب الخدمة بصلاحية قراءة).
            </div>
          </div>`;
      } else {
        const last = status.lastSyncAt ? fmtDateTime(status.lastSyncAt) : 'لم تتم مزامنة بعد';
        statusEl.innerHTML = `
          <div class="alert alert-info" style="margin-bottom:14px">
            ${icon('check-circle')}
            <div>Drive متصل — <b>${status.files}</b> ملف محفوظ. آخر مزامنة: ${esc(last)}.</div>
          </div>`;
      }

      const res = await api.get(`/api/drive/files${qstring(F)}`);
      data = res;

      chipsEl.innerHTML = `
        <div class="segmented">
          <button type="button" class="seg-btn ${!F.folder ? 'active' : ''}" data-folder="">كل المجلدات</button>
          ${(res.folders || []).map((f) =>
            `<button type="button" class="seg-btn ${F.folder === f.folder_name ? 'active' : ''}" data-folder="${esc(f.folder_name)}">${esc(f.folder_name)} <span class="n">${f.c}</span></button>`).join('')}
        </div>`;

      if (!res.items.length) {
        bodyEl.innerHTML = '';
        el.querySelector('#dr-empty').innerHTML = emptyState({
          iconName: 'folder',
          title: 'لا توجد ملفات',
          sub: status.configured ? 'اضغط «مزامنة من Drive» لجلب ملفات المقاولين.' : 'فعّل Drive أولاً ثم أعد المحاولة.',
        });
        return;
      }
      el.querySelector('#dr-empty').innerHTML = '';
      bodyEl.innerHTML = res.items.map((r) => `
        <tr>
          <td><div class="cell-main">${icon('paperclip')} ${esc(r.name)}</div></td>
          <td>${esc(r.folder_name || '—')}</td>
          <td>${esc(r.contractor_name || '—')}</td>
          <td>${r.size ? fmtBytes(r.size) : '—'}</td>
          <td>${r.modified_at ? fmtDateTime(r.modified_at) : '—'}</td>
          <td class="cell-actions">${fileActions(r)}</td>
        </tr>`).join('');
    } catch (err) {
      errorToast(err);
    }
  }

  const search = debounce(() => {
    F.q = el.querySelector('#dr-q').value.trim();
    refreshUrl();
    load();
  }, 350);
  el.querySelector('#dr-q').addEventListener('input', search);

  chipsEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-folder]');
    if (!btn) return;
    F.folder = btn.getAttribute('data-folder') || '';
    refreshUrl();
    load();
  });

  const syncBtn = el.querySelector('#dr-sync');
  if (syncBtn) {
    syncBtn.addEventListener('click', async () => {
      setLoading(syncBtn, true);
      try {
        const res = await api.post('/api/drive/sync');
        toast(res.message, 'success');
        if (res.unmatchedFolders?.length) {
          toast(`مجلدات بلا مقاول مطابق: ${res.unmatchedFolders.join('، ')}`, 'info');
        }
        await load();
      } catch (err) {
        errorToast(err);
      } finally {
        setLoading(syncBtn, false);
      }
    });
  }

  await load();
}
