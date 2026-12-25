'use strict';

const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');

const TEMPLATES_DIR = path.join(__dirname, 'templates');
const COVER_FILES = {
  Dhahran: path.join(TEMPLATES_DIR, 'CoverDhahran.docx'),
  Eye: path.join(TEMPLATES_DIR, 'CoverEye.docx'),
};

const ARABIC_MONTHS = {
  1: 'يناير', 2: 'فبراير', 3: 'مارس', 4: 'أبريل',
  5: 'مايو', 6: 'يونيو', 7: 'يوليو', 8: 'أغسطس',
  9: 'سبتمبر', 10: 'أكتوبر', 11: 'نوفمبر', 12: 'ديسمبر',
};

// أبعاد مضبوطة لتناسب 3 طلبات + رقم الصفحة في نفس الصفحة دائماً مع الغلاف الأصلي
const CM_TO_EMU = 360000;
const CM_TO_TWIP = 567;
const IMAGE_W_EMU = Math.round(4.6 * CM_TO_EMU);
const IMAGE_H_EMU = Math.round(3.9 * CM_TO_EMU);
const TABLE_W_TWIP = Math.round(12.5 * CM_TO_TWIP);
const COL_W_TWIP = Math.round(TABLE_W_TWIP / 2);
const ORDERS_PER_PAGE = 3;
const IMAGE_CONCURRENCY = 8;

function xmlEscape(str) {
  return String(str ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function detectDirection(text) {
  if (!text) return 'rtl';
  let ar = 0;
  let en = 0;
  for (const ch of String(text)) {
    if (ch >= '\u0600' && ch <= '\u06FF') ar += 1;
    else if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')) en += 1;
  }
  return ar >= en ? 'rtl' : 'ltr';
}

function imageExtFromMime(mime, filename) {
  const m = String(mime || '').toLowerCase();
  if (m === 'image/png') return { ext: 'png', contentType: 'image/png' };
  if (m === 'image/gif') return { ext: 'gif', contentType: 'image/gif' };
  if (m === 'image/webp') return { ext: 'webp', contentType: 'image/webp' };
  if (m === 'image/jpeg' || m === 'image/jpg') return { ext: 'jpeg', contentType: 'image/jpeg' };
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.png')) return { ext: 'png', contentType: 'image/png' };
  if (lower.endsWith('.gif')) return { ext: 'gif', contentType: 'image/gif' };
  if (lower.endsWith('.webp')) return { ext: 'webp', contentType: 'image/webp' };
  return { ext: 'jpeg', contentType: 'image/jpeg' };
}

function buildParagraphXml(text, {
  sizePt = 10,
  bold = false,
  align = 'center',
  dir = 'rtl',
  spaceBeforePt = 0,
  spaceAfterPt = 0,
  color = '0F172A',
  pageBreakBefore = false,
  exactLineTwip = null,
} = {}) {
  const sz = Math.round(sizePt * 2);
  const jc = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center';
  const before = Math.round(spaceBeforePt * 20);
  const after = Math.round(spaceAfterPt * 20);
  const bidi = dir === 'rtl' ? '<w:bidi/>' : '';
  const pb = pageBreakBefore ? '<w:pageBreakBefore/>' : '';
  const lineAttr = exactLineTwip ? ` w:line="${exactLineTwip}" w:lineRule="exact"` : '';
  const b = bold ? '<w:b/><w:bCs/>' : '';
  const lines = String(text ?? '').split('\n');
  const runs = lines.map((line, idx) => {
    const br = idx > 0 ? '<w:br/>' : '';
    return `${br}<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${b}<w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>${dir === 'rtl' ? '<w:rtl/>' : ''}</w:rPr><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r>`;
  }).join('');
  return `<w:p><w:pPr>${bidi}${pb}<w:spacing w:before="${before}" w:after="${after}"${lineAttr}/><w:jc w:val="${jc}"/></w:pPr>${runs}</w:p>`;
}

function buildSpacerParagraphXml(exactLineTwip = 80) {
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${exactLineTwip}" w:lineRule="exact"/></w:pPr></w:p>`;
}

function buildPageBreakXml() {
  return '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';
}

function buildDrawingXml(rId, docPrId, name) {
  const safeName = xmlEscape(name || `image-${docPrId}`);
  return (
    `<w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
    `<wp:extent cx="${IMAGE_W_EMU}" cy="${IMAGE_H_EMU}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:docPr id="${docPrId}" name="${safeName}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${safeName}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${IMAGE_W_EMU}" cy="${IMAGE_H_EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic>` +
    `</a:graphicData>` +
    `</a:graphic>` +
    `</wp:inline>` +
    `</w:drawing>`
  );
}

function buildImageCellXml(rId, docPrId, name, missingLabel = 'لا توجد صورة') {
  const heightTwip = Math.round((4.3 + 0.25) * CM_TO_TWIP);
  const inner = rId
    ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr><w:r>${buildDrawingXml(rId, docPrId, name)}</w:r></w:p>`
    : buildParagraphXml(missingLabel, { sizePt: 9, color: '94A3B8', align: 'center' });
  return (
    `<w:tc><w:tcPr>` +
    `<w:tcW w:w="${COL_W_TWIP}" w:type="dxa"/>` +
    `<w:vAlign w:val="center"/>` +
    `<w:tcMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tcMar>` +
    `</w:tcPr>${inner}</w:tc>`
  );
}

function buildOrderTableXml({ orderNum, woNumber, description, beforeRef, afterRef, addSpacer = true }) {
  const descClean = String(description || '').trim();
  const descShort = descClean.length > 60 ? `${descClean.slice(0, 60)}..` : descClean;
  const infoText = descShort ? `طلب#${orderNum}: ${woNumber}\n${descShort}` : `طلب#${orderNum}: ${woNumber}`;
  const dir = detectDirection(descClean);
  const headerCell = (label) => (
    `<w:tc><w:tcPr><w:tcW w:w="${COL_W_TWIP}" w:type="dxa"/>` +
    `<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>` +
    `<w:vAlign w:val="center"/>` +
    `<w:tcMar><w:top w:w="30" w:type="dxa"/><w:bottom w:w="30" w:type="dxa"/></w:tcMar>` +
    `</w:tcPr>${buildParagraphXml(label, { sizePt: 9.5, bold: true, align: 'center', dir: 'rtl' })}</w:tc>`
  );

  const imgRowH = Math.round(4.05 * CM_TO_TWIP);
  const headerRowH = Math.round(0.52 * CM_TO_TWIP);
  const infoRowH = Math.round(0.75 * CM_TO_TWIP);

  return (
    `<w:tbl>` +
    `<w:tblPr>` +
    `<w:tblW w:w="${TABLE_W_TWIP}" w:type="dxa"/>` +
    `<w:jc w:val="center"/>` +
    `<w:tblBorders>` +
    `<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
    `<w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
    `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
    `<w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
    `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
    `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
    `</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/>` +
    `</w:tblPr>` +
    `<w:tblGrid><w:gridCol w:w="${COL_W_TWIP}"/><w:gridCol w:w="${COL_W_TWIP}"/></w:tblGrid>` +
    `<w:tr><w:trPr><w:trHeight w:val="${headerRowH}" w:hRule="atLeast"/></w:trPr>` +
    `${headerCell('Before قبل')}${headerCell('After بعد')}</w:tr>` +
    `<w:tr><w:trPr><w:trHeight w:val="${imgRowH}" w:hRule="atLeast"/></w:trPr>` +
    `${buildImageCellXml(beforeRef && beforeRef.rId, beforeRef && beforeRef.docPrId, beforeRef && beforeRef.name, 'لا توجد صورة قبل')}` +
    `${buildImageCellXml(afterRef && afterRef.rId, afterRef && afterRef.docPrId, afterRef && afterRef.name, 'لا توجد صورة بعد')}</w:tr>` +
    `<w:tr><w:trPr><w:trHeight w:val="${infoRowH}" w:hRule="atLeast"/></w:trPr>` +
    `<w:tc><w:tcPr><w:tcW w:w="${TABLE_W_TWIP}" w:type="dxa"/><w:gridSpan w:val="2"/>` +
    `<w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/>` +
    `<w:tcMar><w:top w:w="35" w:type="dxa"/><w:bottom w:w="35" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar>` +
    `</w:tcPr>${buildParagraphXml(infoText, { sizePt: 8.5, align: dir === 'ltr' ? 'left' : 'right', dir })}</w:tc></w:tr>` +
    `</w:tbl>` +
    (addSpacer ? buildSpacerParagraphXml(90) : '')
  );
}

function replacePlaceholders(xml, replacements) {
  let out = xml;
  for (const [k, v] of Object.entries(replacements)) {
    out = out.split(k).join(xmlEscape(v));
  }
  return out;
}

function ensureContentTypes(xml, exts) {
  let out = xml;
  const map = {
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
  };
  for (const ext of exts) {
    const ct = map[ext];
    if (!ct) continue;
    const re = new RegExp(`Extension="${ext}"`, 'i');
    if (!re.test(out)) {
      out = out.replace('</Types>', `<Default Extension="${ext}" ContentType="${ct}"/></Types>`);
    }
  }
  return out;
}

function nextRIdStart(relsXml) {
  let maxId = 0;
  const re = /Id="rId(\d+)"/g;
  let m;
  while ((m = re.exec(relsXml)) !== null) {
    const n = Number(m[1]);
    if (n > maxId) maxId = n;
  }
  return maxId + 1;
}

function createMinimalDocxZip() {
  const zip = new JSZip();
  zip.file('[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `</Types>`);
  zip.file('_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`);
  zip.file('word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`);
  zip.file('word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:body><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="680" w:right="680" w:bottom="680" w:left="680"/></w:sectPr></w:body>` +
    `</w:document>`);
  return zip;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

/**
 * إنشاء ملف Word (.docx) بصور قبل وبعد، 3 طلبات في كل صفحة، باستخدام قالب الغلاف الأصلي.
 */
async function buildWordReport({ siteId, siteName, month, year, department, orders, getAttachmentBuffer, periodLabel }) {
  const monNum = Number(String(month || '').split('-')[1] || 1);
  const yearNum = Number(year || String(month || '').split('-')[0] || new Date().getFullYear());
  const monthName = ARABIC_MONTHS[monNum] || String(monNum);
  const customPeriod = String(periodLabel || '').trim();
  const displayPeriod = customPeriod || `${monthName} ${yearNum}`;

  const templatePath = COVER_FILES[siteId];
  let zip;
  let hasCover = false;
  if (templatePath && fs.existsSync(templatePath)) {
    zip = await JSZip.loadAsync(fs.readFileSync(templatePath));
    hasCover = true;
  } else {
    zip = createMinimalDocxZip();
  }

  const rawDept = String(department || '').trim();
  const coverDeptText = rawDept
    ? (rawDept.startsWith('قسم ') ? rawDept : `قسم ${rawDept}`)
    : 'جميع الأقسام';

  // الغلاف يعرض "شهر <اسم الشهر> <السنة>" أو "سنة <السنة>" فقط (بدون نطاق تاريخ مخصص)
  const isFullYearCover = /^سنة\s+\d{4}$/.test(customPeriod);
  const replacements = {
    '{{Month}}': isFullYearCover ? customPeriod : monthName,
    '{{Year}}': isFullYearCover ? '' : String(yearNum),
    '{{Yesr}}': isFullYearCover ? '' : String(yearNum),
    '(قسم الكهرباء)': `(${coverDeptText})`,
    'قسم الكهرباء': coverDeptText,
  };

  // استبدال {{Month}} و{{Year}} وحذف (الشهري) وكلمة "شهر" عند وجود نطاق مخصص أو سنة كاملة
  const xmlTargets = Object.keys(zip.files).filter((f) =>
    f === 'word/document.xml' || /^word\/(?:header|footer)\d+\.xml$/.test(f),
  );
  for (const name of xmlTargets) {
    const file = zip.file(name);
    if (!file) continue;
    let raw = await file.async('string');
    if (hasCover && name === 'word/document.xml') {
      // إزالة كلمة (الشهري) من عنوان الغلاف ووضع اسم المنشأة في سطر جديد
      raw = raw.replace(/<w:t xml:space="preserve"> \(<\/w:t><\/w:r><w:r\b[^>]*>(?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>)?<w:t>الشهري<\/w:t><\/w:r><w:r\b[^>]*>(?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>)?<w:t xml:space="preserve">\) <\/w:t>/, '<w:br/>');
      raw = raw.replace(/\(الشهري\)/g, '');
      // استبدال "مستشفى الظهران العام" باسم المنشأة الجديد "مستشفى الرعاية المديدة"
      if (siteId === 'Dhahran') {
        raw = raw.replace(/<w:t>الظهران<\/w:t>/g, '<w:t>الرعاية</w:t>');
        raw = raw.replace(/<w:t xml:space="preserve"> العام<\/w:t>/g, '<w:t xml:space="preserve"> المديدة</w:t>');
        raw = raw.replace(/مستشفى الظهران العام/g, 'مستشفى الرعاية المديدة');
        raw = raw.replace(/مستشفى الظهران/g, 'مستشفى الرعاية المديدة');
      }
      // إزالة كلمة "شهر " قبل {{Month}} فقط إذا كان التقرير سنة كاملة
      if (isFullYearCover) {
        raw = raw.replace(/(<w:t xml:space="preserve">)شهر (<\/w:t><\/w:r><w:r\b[^>]*>(?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>)?<w:t>\{\{Month\}\})/, '$1$2');
      }
    }
    zip.file(name, replacePlaceholders(raw, replacements));
  }

  // جلب صور قبل وبعد بالتوازي لكل أمر عمل
  const attJobs = [];
  const seenAtt = new Set();
  for (const o of orders) {
    for (const slot of ['before', 'after']) {
      const att = o.files && o.files[slot];
      if (!att || !att.id || seenAtt.has(att.id)) continue;
      if (!String(att.mime || '').startsWith('image/')) continue;
      seenAtt.add(att.id);
      attJobs.push(att);
    }
  }

  const attBuffers = new Map();
  if (attJobs.length && typeof getAttachmentBuffer === 'function') {
    await runPool(attJobs, IMAGE_CONCURRENCY, async (att) => {
      try {
        const buf = await getAttachmentBuffer(att);
        if (buf && buf.length) attBuffers.set(att.id, buf);
      } catch (err) {
        console.warn('[docx] failed loading attachment', att.id, err && err.message ? err.message : err);
      }
    });
  }

  // تجهيز علاقات الصور وإدراجها داخل word/media/
  let relsXml = await zip.file('word/_rels/document.xml.rels').async('string');
  let contentTypesXml = await zip.file('[Content_Types].xml').async('string');
  let nextRId = nextRIdStart(relsXml);
  let docPrId = 100;
  let mediaSeq = 1;
  const usedExts = new Set();
  const relAdditions = [];
  const refByAttId = new Map();

  for (const att of attJobs) {
    const buf = attBuffers.get(att.id);
    if (!buf) continue;
    const { ext } = imageExtFromMime(att.mime, att.original_name);
    usedExts.add(ext);
    const rId = `rId${nextRId++}`;
    const mediaName = `wo_${mediaSeq++}.${ext}`;
    zip.file(`word/media/${mediaName}`, buf);
    relAdditions.push(`<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${mediaName}"/>`);
    refByAttId.set(att.id, { rId, docPrId: docPrId++, name: mediaName });
  }

  if (relAdditions.length) {
    relsXml = relsXml.replace('</Relationships>', `${relAdditions.join('')}</Relationships>`);
    zip.file('word/_rels/document.xml.rels', relsXml);
    contentTypesXml = ensureContentTypes(contentTypesXml, usedExts);
    zip.file('[Content_Types].xml', contentTypesXml);
  }

  // بناء محتوى التقرير (3 طلبات لكل صفحة)
  const deptTitle = department ? `قسم ${department}` : 'جميع الأقسام';
  const facilityTitle = siteName || siteId || 'جميع المنشآت';
  const reportTitle = `تقرير أوامر العمل — ${deptTitle} — ${facilityTitle}`;
  const total = orders.length;
  const pages = Math.max(1, Math.ceil(total / ORDERS_PER_PAGE));

  const bodyParts = [];
  bodyParts.push(buildParagraphXml(reportTitle, {
    sizePt: 13.5, bold: true, align: 'center', dir: 'rtl', spaceAfterPt: 2, pageBreakBefore: hasCover,
  }));
  bodyParts.push(buildParagraphXml(`الفترة: ${displayPeriod} | عدد الطلبات: ${total}`, {
    sizePt: 9, align: 'center', dir: 'rtl', color: '475569', spaceAfterPt: 2,
  }));
  bodyParts.push(buildParagraphXml('─'.repeat(55), {
    sizePt: 7, align: 'center', dir: 'rtl', color: '94A3B8', spaceAfterPt: 3,
  }));

  if (!total) {
    bodyParts.push(buildParagraphXml('لا توجد أوامر عمل مسجلة في هذه الفترة.', { sizePt: 11, align: 'center', dir: 'rtl', color: '64748B', spaceBeforePt: 20 }));
  } else {
    let pageNum = 1;
    for (let i = 0; i < total; i += 1) {
      const o = orders[i];
      const beforeAtt = o.files && o.files.before;
      const afterAtt = o.files && o.files.after;
      const isLastOnPage = (i + 1) % ORDERS_PER_PAGE === 0 || (i + 1) === total;
      bodyParts.push(buildOrderTableXml({
        orderNum: i + 1,
        woNumber: o.wo_number || `ORD-${i + 1}`,
        description: o.description || o.description_en || '',
        beforeRef: beforeAtt ? refByAttId.get(beforeAtt.id) : null,
        afterRef: afterAtt ? refByAttId.get(afterAtt.id) : null,
        addSpacer: !isLastOnPage,
      }));
      if (isLastOnPage) {
        bodyParts.push(buildParagraphXml(`الصفحة ${pageNum} من ${pages}`, {
          sizePt: 8.5, align: 'center', dir: 'rtl', color: '64748B', spaceBeforePt: 4, spaceAfterPt: 0,
        }));
        if ((i + 1) < total) {
          bodyParts.push(buildPageBreakXml());
          pageNum += 1;
        }
      }
    }
  }

  let docXml = await zip.file('word/document.xml').async('string');
  const sectIdx = docXml.lastIndexOf('<w:sectPr');
  if (sectIdx !== -1) {
    let head = docXml.slice(0, sectIdx);
    if (hasCover) {
      // إزالة الفقرات الفارغة وكسر السطر الزائد في نهاية الغلاف فقط دون المساس بمحتوى الغلاف
      const emptyParaRe = /<w:p\b[^>]*>(?:<w:pPr>(?:(?!<\/w:pPr>)[\s\S])*<\/w:pPr>)?<\/w:p>\s*$/;
      while (emptyParaRe.test(head)) {
        head = head.replace(emptyParaRe, '');
      }
      head = head.replace(/<w:r\b[^>]*>(?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>)?<w:br\/><\/w:r>(?=<\/w:p>\s*$)/, '');
    }
    docXml = head + bodyParts.join('') + docXml.slice(sectIdx);
  } else {
    docXml = docXml.replace('</w:body>', `${bodyParts.join('')}</w:body>`);
  }
  zip.file('word/document.xml', docXml);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = { buildWordReport, ARABIC_MONTHS };
