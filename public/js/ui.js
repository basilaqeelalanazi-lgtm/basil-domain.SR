import { state, can } from './state.js';
import { esc, icon, fmtBytes, fmtDateTime, fmtNum, fmtDayKey } from './utils.js';
import { api, uploadAttachments, ApiError } from './api.js';
import { translateText, translateDom, L } from './i18n.js';

/* ---------------- Toasts ---------------- */
export function toast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  const ic = type === 'success' ? 'check-circle' : type === 'error' ? 'alert' : 'sparkles';
  t.innerHTML = `${icon(ic)}<div>${esc(translateText(message))}</div>`;
  root.appendChild(t);
  setTimeout(() => {
    t.style.transition = 'opacity 180ms ease, transform 180ms ease';
    t.style.opacity = '0';
    t.style.transform = 'translateY(6px)';
    setTimeout(() => t.remove(), 200);
  }, type === 'error' ? 6000 : 3800);
}

export function errorToast(err) {
  if (err instanceof ApiError) toast(err.message, 'error');
  else toast('حدث خطأ غير متوقع.', 'error');
}

/* ---------------- Modal ---------------- */
export function modal({ title, sub = '', body = '', footer = '', size = '', onClose = null }) {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <div><h3>${esc(title)}</h3>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
        <button class="modal-close" type="button" aria-label="إغلاق">${icon('x')}</button>
      </div>
      <div class="modal-body"></div>
      ${footer ? '<div class="modal-foot"></div>' : ''}
    </div>`;
  const bodyEl = overlay.querySelector('.modal-body');
  const footEl = overlay.querySelector('.modal-foot');
  if (body instanceof Node) bodyEl.appendChild(body);
  else bodyEl.innerHTML = body;
  if (footEl) {
    if (footer instanceof Node) footEl.appendChild(footer);
    else footEl.innerHTML = footer;
  }
  root.appendChild(overlay);
  translateDom(overlay);

  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (typeof onClose === 'function') { try { onClose(); } catch (_) { /* ignore */ } }
  }
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('.modal-close').addEventListener('click', close);
  setTimeout(() => {
    const first = overlay.querySelector('input:not([type=hidden]):not([disabled]), select, textarea, .btn-primary');
    if (first) first.focus();
  }, 40);

  return { overlay, body: bodyEl, foot: footEl, close };
}

export function confirmDialog({
  title = 'تأكيد العملية',
  message = '',
  confirmText = 'تأكيد',
  cancelText = 'إلغاء',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      size: 'narrow',
      body: `<p style="color:var(--text-2);font-size:13.5px;line-height:1.9">${esc(message)}</p>`,
      footer: `<button class="btn" data-cancel>${esc(cancelText)}</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmText)}</button>`,
    });
    let done = false;
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    m.foot.querySelector('[data-cancel]').addEventListener('click', () => finish(false));
    m.foot.querySelector('[data-ok]').addEventListener('click', () => finish(true));
    m.overlay.addEventListener('mousedown', (e) => { if (e.target === m.overlay) finish(false); });
    m.overlay.querySelector('.modal-close').addEventListener('click', () => finish(false));
    document.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape') { finish(false); document.removeEventListener('keydown', onKey); }
    });
  });
}

export function setLoading(btn, on = true) {
  if (!btn) return;
  btn.classList.toggle('loading', on);
  btn.disabled = on;
}

/* ---------------- Badges ---------------- */
function labelOf(list, key, field = 'ar') {
  const item = (list || []).find((x) => x.key === key);
  return item ? item[field] : (key || '—');
}

export function statusBadge(key) {
  const s = (state.meta.statuses || []).find((x) => x.key === key);
  return `<span class="badge badge-${s?.tone || 'slate'}"><span class="dot"></span>${esc(s?.ar || key || '—')}</span>`;
}

export function priorityBadge(key) {
  const p = (state.meta.priorities || []).find((x) => x.key === key);
  return `<span class="badge badge-${p?.tone || 'slate'}">${esc(p?.ar || key || '—')}</span>`;
}

export function visitStatusBadge(key) {
  const s = (state.meta.visitStatuses || []).find((x) => x.key === key);
  return `<span class="badge badge-${s?.tone || 'slate'}"><span class="dot"></span>${esc(s?.ar || key || '—')}</span>`;
}

export function contractorStatusBadge(key) {
  const s = (state.meta.contractorStatuses || []).find((x) => x.key === key);
  return `<span class="badge badge-${s?.tone || 'slate'}">${esc(s?.ar || key || '—')}</span>`;
}

export function contractStatusBadge(key) {
  const s = (state.meta.contractStatuses || []).find((x) => x.key === key);
  return `<span class="badge badge-${s?.tone || 'slate'}">${esc(s?.ar || key || '—')}</span>`;
}

export function expiryBadge(row) {
  const days = row.days_left;
  if (row.status === 'archived') return `<span class="badge badge-slate">${L('مؤرشف', 'Archived', 'آرکائیو شدہ', 'संग्रहीत')}</span>`;
  if (row.status === 'draft') return `<span class="badge badge-slate">${L('مسودة', 'Draft', 'ڈرافٹ', 'ड्राफ़्ट')}</span>`;
  if (days === null || days === undefined) return `<span class="badge badge-slate">${L('بدون تاريخ انتهاء', 'No end date', 'اختتامی تاریخ نہیں', 'कोई समाप्ति तिथि नहीं')}</span>`;
  if (days < 0) {
    const n = fmtNum(Math.abs(days));
    return `<span class="badge badge-rose">${L('منتهي منذ ' + n + ' يوم', 'Expired ' + n + ' day(s) ago', n + ' دن پہلے ختم ہوا', n + ' दिन पहले समाप्त')}</span>`;
  }
  if (days <= (state.meta.contractWarnDays || 30)) {
    const n = fmtNum(days);
    return `<span class="badge badge-amber">${days === 0 ? L('ينتهي اليوم', 'Expires today', 'آج ختم ہو رہا ہے', 'आज समाप्त हो रहा है') : L('ينتهي خلال ' + n + ' يوم', 'Expires in ' + n + ' day(s)', n + ' دن میں ختم ہو گا', n + ' दिनों में समाप्त होगा')}</span>`;
  }
  const n = fmtNum(days);
  return `<span class="badge badge-emerald">${L('متبقي ' + n + ' يوم', n + ' day(s) left', n + ' دن باقی', n + ' दिन शेष')}</span>`;
}

/* ---------------- Empty / skeleton ---------------- */
export function emptyState({ iconName = 'folder', title = 'لا توجد بيانات', sub = '', action = '' } = {}) {
  return `<div class="empty">${icon(iconName)}<div class="t">${esc(title)}</div>
    ${sub ? `<div class="s">${esc(sub)}</div>` : ''}
    ${action ? `<div class="mt-3">${action}</div>` : ''}</div>`;
}

export function skeletonPage() {
  return `
    <div class="kpi-grid">
      ${Array.from({ length: 4 }, () => `<div class="card card-pad"><div class="skeleton" style="width:38px;height:38px;border-radius:10px"></div><div class="skeleton sk-line" style="width:60%;margin-top:14px"></div><div class="skeleton" style="width:40%;height:26px;margin-top:8px"></div></div>`).join('')}
    </div>
    <div class="panel mt-4"><div class="skeleton" style="height:300px;margin:14px"></div></div>`;
}

export function skeletonRows(cols = 6, rows = 8) {
  return Array.from({ length: rows }, () => `<tr class="sk-row">${Array.from({ length: cols }, () => '<td><div class="skeleton sk-line"></div></td>').join('')}</tr>`).join('');
}

/* ---------------- Pagination ---------------- */
function pageList(page, pages) {
  const out = [];
  const push = (p) => { if (!out.includes(p) && p >= 1 && p <= pages) out.push(p); };
  push(1);
  for (let p = page - 2; p <= page + 2; p++) push(p);
  push(pages);
  const sorted = out.sort((a, b) => a - b);
  const withDots = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) withDots.push('…');
    withDots.push(p);
  });
  return withDots;
}

export function pagerHtml({ page, pages, total, size }) {
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  const nums = pageList(page, pages).map((p) => (
    p === '…'
      ? '<span class="text-muted" style="padding:0 4px">…</span>'
      : `<button type="button" class="page-btn ${p === page ? 'active' : ''}" data-go="${p}">${fmtNum(p)}</button>`
  )).join('');
  return `<div class="pager">
    <div class="info">عرض ${fmtNum(from)}–${fmtNum(to)} من ${fmtNum(total)}</div>
    <div class="pages">
      <button type="button" class="page-btn" data-go="${Math.max(1, page - 1)}" ${page <= 1 ? 'disabled' : ''}>السابق</button>
      ${nums}
      <button type="button" class="page-btn" data-go="${Math.min(pages, page + 1)}" ${page >= pages ? 'disabled' : ''}>التالي</button>
    </div>
    <label class="page-size">لكل صفحة
      <select data-size>${[25, 50, 100].map((n) => `<option value="${n}" ${n === size ? 'selected' : ''}>${n}</option>`).join('')}</select>
    </label>
  </div>`;
}

export function bindPager(root, data, { onPage, onSize }) {
  root.querySelectorAll('[data-go]').forEach((b) => {
    b.addEventListener('click', () => {
      const p = Number(b.dataset.go);
      if (p >= 1 && p <= data.pages && p !== data.page) onPage(p);
    });
  });
  const sel = root.querySelector('[data-size]');
  if (sel) sel.addEventListener('change', () => onSize(Number(sel.value)));
}

/* ---------------- Attachments ---------------- */
function canUploadFor(entityType) {
  if (entityType === 'contract') return can('canManageContracts');
  if (entityType === 'contractor') return can('canManageContractors');
  return can('canUploadAttachments');
}

function fileIcon(a) {
  if ((a.mime || '').startsWith('image/')) return 'image';
  if (a.mime === 'application/pdf') return 'contracts';
  return 'note';
}

export function attachmentList(items, entityType) {
  if (!items || !items.length) {
    return `<div class="empty" style="padding:18px"><div class="s">لا توجد مرفقات بعد.</div></div>`;
  }
  const canDeleteAny = canUploadFor(entityType);
  const isAdmin = state.user?.role === 'admin';
  return `<div class="file-list">${items.map((a) => {
    const isImg = (a.mime || '').startsWith('image/');
    const isPdf = a.mime === 'application/pdf';
    const mayDelete = isAdmin || (
      canDeleteAny &&
      a.uploaded_by === state.user?.username &&
      (entityType !== 'work_order' || can('canDeleteAttachments'))
    );
    return `<div class="file-row">
      <div class="file-icon">${icon(fileIcon(a))}</div>
      <div style="min-width:0;flex:1">
        <div class="f-name${isImg ? ' is-viewable' : ''}"${isImg ? ` data-view-img="${a.id}" role="button" tabindex="0"` : ''}>${esc(a.original_name)}</div>
        <div class="f-meta">${esc(fmtBytes(a.size))} · ${esc(a.uploaded_by || '')} · ${esc(fmtDateTime(a.created_at))}</div>
      </div>
      <div class="f-actions">
        ${isImg ? `<a class="row-icon-btn" href="/api/attachments/${a.id}?inline=1" data-view-img="${a.id}" target="_blank" rel="noopener" title="عرض الصورة">${icon('eye')}</a>` : ''}
        ${isPdf ? `<a class="row-icon-btn" href="/api/attachments/${a.id}?inline=1" target="_blank" rel="noopener" title="قراءة الملف">${icon('eye')}</a>` : ''}
        <a class="row-icon-btn" href="/api/attachments/${a.id}" title="تنزيل الملف">${icon('download')}</a>
        ${mayDelete ? `<button type="button" class="row-icon-btn danger" data-del-att="${a.id}" data-name="${esc(a.original_name)}" title="حذف">${icon('trash')}</button>` : ''}
      </div>
    </div>`;
  }).join('')}</div>`;
}

/**
 * عارض صورة بسيط: يعرض الصورة المحددة فقط، مع تنزيل ورجوع.
 * لا يوجد تنقل بين الصور الأخرى.
 */
export function openImageViewer(a) {
  const existing = document.querySelector('.image-viewer-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'image-viewer-overlay';
  overlay.innerHTML = `
    <div class="image-viewer" role="dialog" aria-modal="true" aria-label="${esc(a.original_name)}">
      <div class="image-viewer-bar">
        <div class="name">${esc(a.original_name)}</div>
        <a class="btn btn-sm" href="/api/attachments/${a.id}">${icon('download')} تنزيل</a>
        <button type="button" class="btn btn-sm btn-ghost" data-viewer-close>${icon('x')} رجوع</button>
      </div>
      <div class="image-viewer-stage">
        <div class="image-viewer-hint">جارٍ تحميل الصورة…</div>
        <img src="/api/attachments/${a.id}?inline=1" alt="${esc(a.original_name)}" hidden>
      </div>
    </div>`;

  const stage = overlay.querySelector('.image-viewer-stage');
  const img = overlay.querySelector('img');
  const hint = overlay.querySelector('.image-viewer-hint');
  img.addEventListener('load', () => { img.hidden = false; hint.remove(); });
  img.addEventListener('error', () => {
    hint.textContent = translateText('تعذر عرض الصورة. جرّب تنزيلها.');
    hint.classList.add('is-error');
  });

  function close() {
    window.removeEventListener('keydown', onKey, true);
    overlay.remove();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  }

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-viewer-close]')) close();
  });
  window.addEventListener('keydown', onKey, true);
  (document.getElementById('modal-root') || document.body).appendChild(overlay);
  translateDom(overlay);
  overlay.querySelector('[data-viewer-close]').focus();
}

const IMAGE_MAX_EDGE = 2048;
const IMAGE_SKIP_BELOW = 300 * 1024;

function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file).catch(() => decodeViaTag(file));
  }
  return decodeViaTag(file);
}

function decodeViaTag(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode_failed')); };
    img.src = url;
  });
}

/**
 * يضغط صور الكاميرا/الجوال قبل الرفع: تصغير لأطول ضلع 2048 وتحويل JPEG بجودة عالية،
 * مع الحفاظ على PNG إن كان صغيراً وبدون شفافية مهدورة.
 */
export async function compressImage(file) {
  const type = file.type || '';
  if (!type.startsWith('image/') || type === 'image/gif' || type === 'image/svg+xml') return file;
  if (file.size < IMAGE_SKIP_BELOW) return file;

  let bmp;
  try { bmp = await decodeImage(file); } catch (_) { return file; }
  const w0 = bmp.width || bmp.naturalWidth;
  const h0 = bmp.height || bmp.naturalHeight;
  if (!w0 || !h0) return file;

  const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';

  const draw = (whiteBg) => {
    ctx.clearRect(0, 0, w, h);
    if (whiteBg) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(bmp, 0, 0, w, h);
  };
  const encode = (mime, q) => new Promise((resolve) => canvas.toBlob(resolve, mime, q));

  draw(false);
  let blob = null;
  let mime = 'image/jpeg';
  if (type === 'image/png') {
    const png = await encode('image/png');
    if (png && png.size <= 1.5 * 1024 * 1024) { blob = png; mime = 'image/png'; }
  }
  if (!blob) {
    draw(true);
    blob = await encode('image/jpeg', 0.9);
    if (blob && blob.size > 1.2 * 1024 * 1024) {
      const smaller = await encode('image/jpeg', 0.8);
      if (smaller && smaller.size < blob.size) blob = smaller;
    }
    mime = 'image/jpeg';
  }
  if (bmp.close) bmp.close();
  if (!blob || blob.size >= file.size) return file;

  const ext = mime === 'image/png' ? '.png' : '.jpg';
  const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
  return new File([blob], base + ext, { type: mime, lastModified: Date.now() });
}

/**
 * يرسم قائمة المرفقات + منطقة الرفع داخل الحاوية ويربط أحداثها.
 * opts: { entityType, entityId, items, reload }
 */
export function attachmentsSection(container, opts) {
  const { entityType, entityId, items = [], reload, allowUpload = true } = opts;
  const canUpload = allowUpload && canUploadFor(entityType);
  const limit = entityType === 'work_order' ? (Number(state.perms.attachLimit) || 0) : 0;
  const remaining = limit ? Math.max(0, limit - items.length) : Infinity;
  const limitReached = limit > 0 && remaining <= 0;
  const canUploadNow = canUpload && !limitReached;

  container.innerHTML = `
    <div class="flex-center" style="justify-content:space-between;gap:10px;margin-bottom:10px">
      <div class="fs-12 text-muted">${fmtNum(items.length)}${limit ? ` / ${fmtNum(limit)}` : ''} ${L('ملف مرفق', 'attachment(s)', 'اٹیچمنٹ', 'अटैचमेंट')}</div>
      ${canUploadNow ? `<div class="flex-center" style="gap:6px">
        <button type="button" class="btn btn-sm" data-att-cam>${icon('camera')} ${L('التقاط صورة', 'Take photo', 'تصویر لیں', 'फ़ोटो लें')}</button>
        <button type="button" class="btn btn-sm" data-att-pick>${icon('plus')} ${L('رفع ملفات', 'Upload files', 'فائلیں اپ لوڈ کریں', 'फ़ाइलें अपलोड करें')}</button>
      </div>` : ''}
    </div>
    ${canUploadNow ? `<div class="dropzone" data-drop>${icon('paperclip')}
        <div style="font-weight:600;font-size:12.5px">${L('اسحب الملفات هنا أو اضغط للاختيار', 'Drag files here or click to choose', 'فائلیں یہاں کھینچیں یا منتخب کرنے کے لیے کلک کریں', 'फ़ाइलें यहाँ खींचें या चुनने के लिए क्लिक करें')}</div>
        <div class="fs-11">${L('تُضغط الصور تلقائياً بجودة عالية قبل الرفع، وترتفع الملفات بالتوازي؛ الملفات المضغوطة مسبقاً تبقى كما هي.', 'Images are compressed automatically at high quality before upload, and files are uploaded in parallel; already compressed files remain unchanged.', 'تصاویر بلند کوالٹی کے ساتھ اپ لوڈ سے پہلے خودکار کمپریس ہوتی ہیں، اور فائلیں متوازی اپ لوڈ ہوتی ہیں؛ پہلے سے کمپریس فائلیں ویسی ہی رہتی ہیں۔', 'छवियाँ अपलोड से पहले उच्च गुणवत्ता पर स्वचालित रूप से संपीड़ित होती हैं और फ़ाइलें समानांतर अपलोड होती हैं; पहले से संपीड़ित फ़ाइलें अपरिवर्तित रहती हैं।')}${limit ? ' ' + L(`الحد الأقصى ${limit} مرفقات لكل أمر عمل.`, `Maximum ${limit} attachments per work order.`, `ہر ورک آرڈر کے لیے زیادہ سے زیادہ ${limit} اٹیچمنٹس۔`, `प्रति वर्क ऑर्डर अधिकतम ${limit} अटैचमेंट।`) : ''}</div>
        <div class="fs-11 mt-2 hidden" data-att-status></div>
      </div>` : ''}
    ${canUpload && limitReached ? `<div class="fs-12 text-muted" style="padding:10px 12px;border:1px dashed var(--border, #cbd5e1);border-radius:10px;margin-bottom:10px">${L(`بلغت الحد الأقصى للمرفقات (${limit}).`, `Attachment limit reached (${limit}).`, `اٹیچمنٹ کی حد مکمل (${limit})۔`, `अटैचमेंट सीमा पूरी (${limit})।`)}</div>` : ''}
    ${attachmentList(items, entityType)}
    ${canUploadNow ? '<input type="file" multiple hidden data-att-input><input type="file" accept="image/*" capture="environment" hidden data-att-cam-input>' : ''}`;

  const byId = new Map(items.map((a) => [String(a.id), a]));
  container.querySelectorAll('[data-view-img]').forEach((node) => {
    const open = (e) => {
      e.preventDefault();
      const att = byId.get(node.dataset.viewImg);
      if (att) openImageViewer(att);
    };
    node.addEventListener('click', open);
    if (node.getAttribute('role') === 'button') {
      node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); });
    }
  });

  if (!canUpload && !canUploadFor(entityType)) return;

  if (canUploadNow) {
    const input = container.querySelector('[data-att-input]');
    const camInput = container.querySelector('[data-att-cam-input]');
    const statusEl = container.querySelector('[data-att-status]');
    const drop = container.querySelector('[data-drop]');
    const pick = container.querySelector('[data-att-pick]');
    const cam = container.querySelector('[data-att-cam]');

    async function doUpload(fileList) {
      let files = Array.from(fileList || []);
      if (!files.length) return;
      if (limit && files.length > remaining) {
        const msg = L(`الحد الأقصى لمرفقات أمر العمل ${limit} مرفقات. يمكنك إضافة ${remaining} ملف فقط.`,
          `Maximum ${limit} attachments per work order. You can add ${remaining} more file(s).`,
          `ورک آرڈر کے لیے زیادہ سے زیادہ ${limit} اٹیچمنٹس۔ آپ صرف ${remaining} فائل مزید شامل کر سکتے ہیں۔`,
          `वर्क ऑर्डर के लिए अधिकतम ${limit} अटैचमेंट। आप केवल ${remaining} फ़ाइलें और जोड़ सकते हैं।`);
        toast(msg, 'error');
        return;
      }
      statusEl.classList.remove('hidden');
      if (drop) drop.classList.add('drag');
      const imageCount = files.filter((f) => (f.type || '').startsWith('image/') && f.type !== 'image/gif').length;
      if (imageCount) {
        statusEl.textContent = L('جارٍ ضغط الصور وتحضير الرفع…', 'Compressing images and preparing upload…', 'تصاویر کمپریس کر کے اپ لوڈ تیار کیا جا رہا ہے…', 'छवियाँ संपीड़ित कर अपलोड तैयार किया जा रहा है…');
        files = await Promise.all(files.map((f) => compressImage(f)));
      }
      const n = files.length;
      statusEl.textContent = L(`جارٍ رفع ${n} ملف…`, `Uploading ${n} file(s)…`, `${n} فائلیں اپ لوڈ ہو رہی ہیں…`, `${n} फ़ाइलें अपलोड हो रही हैं…`);
      try {
        const res = await uploadAttachments(entityType, entityId, files);
        toast(res.message || 'تم رفع الملفات.', 'success');
        if (reload) await reload();
      } catch (err) {
        errorToast(err);
        statusEl.textContent = '';
        statusEl.classList.add('hidden');
        if (drop) drop.classList.remove('drag');
      }
    }

    if (pick) pick.addEventListener('click', () => input.click());
    if (cam) cam.addEventListener('click', () => camInput.click());
    if (drop) drop.addEventListener('click', () => input.click());
    input.addEventListener('change', () => { doUpload(input.files); input.value = ''; });
    camInput.addEventListener('change', () => { doUpload(camInput.files); camInput.value = ''; });
    if (drop) {
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drag'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('drag');
        doUpload(e.dataTransfer.files);
      });
    }
  }

  container.querySelectorAll('[data-del-att]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'حذف المرفق',
        message: `سيتم حذف الملف «${btn.dataset.name}» نهائياً. هل تريد المتابعة؟`,
        confirmText: 'حذف',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/api/attachments/${btn.dataset.delAtt}`);
        toast('تم حذف الملف.', 'success');
        if (reload) await reload();
      } catch (err) { errorToast(err); }
    });
  });
}

/* ---------------- Print ---------------- */
export function printHtml(html) {
  const area = document.getElementById('print-area');
  if (!area) return;
  area.innerHTML = html;
  document.body.classList.add('printing');
  const cleanup = () => {
    document.body.classList.remove('printing');
    area.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => window.print(), 80);
  setTimeout(cleanup, 60000);
}

/* ---------------- misc ---------------- */
export function viewHeader({ title, sub = '', actions = '' }) {
  return `<div class="view-header">
    <div class="titles"><h2>${esc(title)}</h2>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
    ${actions ? `<div class="view-actions">${actions}</div>` : ''}
  </div>`;
}

export function field(label, inputHtml, { hint = '', span = false, required = false } = {}) {
  return `<div class="field${span ? ' span-2' : ''}">
    <label>${esc(label)}${required ? ' <span class="req">*</span>' : ''}</label>
    ${inputHtml}${hint ? `<div class="hint">${esc(hint)}</div>` : ''}
  </div>`;
}

export { fmtDayKey };
