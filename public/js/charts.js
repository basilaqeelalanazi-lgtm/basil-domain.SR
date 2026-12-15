import { esc, fmtNum, fmtDayKey } from './utils.js';
import { t, L } from './i18n.js';

function palette() {
  const dark = document.documentElement.dataset.theme === 'dark';
  return dark
    ? { a: '#2dd4bf', b: '#e0b25a', grid: '#1d2b39', text: '#8ba0b4', fillA: 'rgba(45,212,191,0.14)', fillB: 'rgba(224,178,90,0.10)' }
    : { a: '#0f766e', b: '#c08a2e', grid: '#e2e8f0', text: '#6b7a90', fillA: 'rgba(15,118,110,0.10)', fillB: 'rgba(192,138,46,0.08)' };
}

const TONE_COLORS = {
  sky: '#0ea5e9', amber: '#f59e0b', violet: '#8b5cf6', orange: '#f97316', emerald: '#10b981', rose: '#f43f5e', slate: '#94a3b8',
};

export function trendChart(container, data) {
  if (!container) return;
  const p = palette();
  const W = 720, H = 230, padTop = 14, padBottom = 26, padSide = 34;
  const innerW = W - padSide * 2;
  const innerH = H - padTop - padBottom;
  const n = Math.max(data.length, 2);
  const max = Math.max(4, ...data.map((d) => Math.max(d.created || 0, d.closed || 0)));
  const stepX = innerW / (n - 1);
  const y = (v) => padTop + innerH - (v / max) * innerH;
  const x = (i) => padSide + i * stepX;

  const line = (key) => data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d[key] || 0).toFixed(1)}`).join(' ');
  const area = (key) => `${line(key)} L${x(n - 1).toFixed(1)},${padTop + innerH} L${x(0).toFixed(1)},${padTop + innerH} Z`;

  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const gy = (padTop + innerH - f * innerH).toFixed(1);
    return `<line x1="${padSide}" y1="${gy}" x2="${W - padSide}" y2="${gy}" stroke="${p.grid}" stroke-dasharray="3 4" stroke-width="1"/>`
      + `<text x="${W - padSide + 4}" y="${Number(gy) + 3.5}" font-size="9.5" fill="${p.text}" text-anchor="start">${Math.round(max * f)}</text>`;
  }).join('');

  const labelEvery = Math.max(1, Math.ceil(n / 7));
  const labels = data.map((d, i) => (
    i % labelEvery === 0 || i === n - 1
      ? `<text x="${x(i).toFixed(1)}" y="${H - 6}" font-size="9.5" fill="${p.text}" text-anchor="middle">${esc(fmtDayKey(d.date).replace(/ \d{4}$/, ''))}</text>`
      : ''
  )).join('');

  const dots = (key, color) => data.map((d, i) => (
    d[key] ? `<circle cx="${x(i).toFixed(1)}" cy="${y(d[key]).toFixed(1)}" r="2.6" fill="${color}" stroke="var(--surface)" stroke-width="1.2"><title>${esc(fmtDayKey(d.date))}: ${fmtNum(d[key])}</title></circle>` : ''
  )).join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="height:auto;display:block" role="img" aria-label="${t('اتجاه الإنشاء والإغلاق')}">
      ${grid}
      <path d="${area('created')}" fill="${p.fillA}"/>
      <path d="${area('closed')}" fill="${p.fillB}"/>
      <path d="${line('created')}" fill="none" stroke="${p.a}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
      <path d="${line('closed')}" fill="none" stroke="${p.b}" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots('created', p.a)}
      ${dots('closed', p.b)}
      ${labels}
    </svg>`;
}

export function donutChart(container, items, total) {
  if (!container) return;
  const size = 170, r = 58, cx = size / 2, cy = size / 2;
  const c = 2 * Math.PI * r;
  const sum = items.reduce((s, i) => s + (i.count || 0), 0);
  let offset = 0;
  const segs = items.filter((i) => i.count > 0).map((i) => {
    const len = (i.count / (sum || 1)) * c;
    const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${TONE_COLORS[i.tone] || '#94a3b8'}"
      stroke-width="17" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
      transform="rotate(-90 ${cx} ${cy})" stroke-linecap="butt"><title>${esc(i.label)}: ${fmtNum(i.count)}</title></circle>`;
    offset += len;
    return seg;
  }).join('');

  container.innerHTML = `
    <div class="flex-center" style="gap:18px;flex-wrap:wrap;justify-content:center">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${t('توزيع الحالات')}">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="17"/>
        ${segs}
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="24" font-weight="800" fill="var(--text)">${fmtNum(total ?? sum)}</text>
        <text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="10" fill="var(--muted)">${t('أمر عمل')}</text>
      </svg>
      <div style="display:grid;gap:6px;min-width:150px">
        ${items.map((i) => `<div class="flex-center" style="gap:7px;font-size:11.5px;color:var(--text-2)">
          <span style="width:9px;height:9px;border-radius:3px;background:${TONE_COLORS[i.tone] || '#94a3b8'}"></span>
          <span style="flex:1">${esc(i.label)}</span>
          <b class="mono">${fmtNum(i.count)}</b>
        </div>`).join('')}
      </div>
    </div>`;
}

export function visitsChart(container, data) {
  if (!container) return;
  const p = palette();
  const W = 460, H = 190, padTop = 12, padBottom = 30, padSide = 10;
  const innerH = H - padTop - padBottom;
  const n = data.length || 1;
  const max = Math.max(3, ...data.map((d) => d.count || 0));
  const slot = (W - padSide * 2) / n;
  const bw = Math.min(28, slot * 0.52);

  const bars = data.map((d, i) => {
    const h = ((d.count || 0) / max) * innerH;
    const bx = padSide + i * slot + (slot - bw) / 2;
    const by = padTop + innerH - h;
    return `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, 1.5).toFixed(1)}" rx="4"
      fill="${p.a}" opacity="${0.42 + 0.58 * ((d.count || 0) / max)}"><title>${esc(fmtDayKey(d.weekStart))}: ${fmtNum(d.count)} ${L('زيارة', 'visits', 'وزٹس', 'विज़िट')}</title></rect>
      <text x="${(bx + bw / 2).toFixed(1)}" y="${(by - 4).toFixed(1)}" font-size="9.5" fill="${p.text}" text-anchor="middle">${d.count || ''}</text>
      <text x="${(bx + bw / 2).toFixed(1)}" y="${H - 10}" font-size="9" fill="${p.text}" text-anchor="middle">${esc(fmtDayKey(d.weekStart).replace(/ \d{4}$/, ''))}</text>`;
  }).join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="height:auto;display:block" role="img" aria-label="${t('زيارات آخر 8 أسابيع')}">
      <line x1="${padSide}" y1="${padTop + innerH}" x2="${W - padSide}" y2="${padTop + innerH}" stroke="${p.grid}" stroke-width="1"/>
      ${bars}
    </svg>`;
}
