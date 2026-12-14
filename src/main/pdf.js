'use strict';

const { PDFDocument, PDFName, PDFString } = require('pdf-lib');

const A4 = { w: 595.28, h: 841.89 };
const LETTER = { w: 612, h: 792 };

/**
 * 把页面描述（尺寸 + 图片矩形/旋转）合成为 PDF。
 * pages: [{ mediaW, mediaH, drawX, drawY, drawW, drawH, mime, bytes, rotate }]
 * 所有几何单位均为 PDF pt，原点在左下角。
 */
async function buildPDF(pages, title) {
  // updateMetadata:false —— 否则 pdf-lib 会用自身默认值覆写下面设置的 Producer/Creator
  const doc = await PDFDocument.create({ updateMetadata: false });

  doc.setTitle(title || '阅图 Yuetu');
  doc.setAuthor('©️JohnJHZhang');
  doc.setCreator(`阅图 Yuetu ${require('../../package.json').version}`);
  doc.setSubject('图片合并 PDF');
  doc.setProducer('阅图 Yuetu (pdf-lib)');
  doc.setCreationDate(new Date());

  for (const page of pages) {
    const mediaW = page.mediaW;
    const mediaH = page.mediaH;
    const pdfPage = doc.addPage([mediaW, mediaH]);

    // 白色底
    pdfPage.drawRectangle({
      x: 0, y: 0, width: mediaW, height: mediaH,
      color: { type: 'RGB', red: 1, green: 1, blue: 1 }
    });

    const mime = page.mime === 'image/jpeg' ? 'jpg' : 'png';
    const image = mime === 'jpg'
      ? await doc.embedJpg(Buffer.from(page.bytes))
      : await doc.embedPng(Buffer.from(page.bytes));

    // 投影：先画一块略大的浅灰圆角矩形模拟阴影
    pdfPage.drawRectangle({
      x: page.drawX - 1.2,
      y: page.drawY - 1.6,
      width: page.drawW + 2.4,
      height: page.drawH + 2.4,
      color: { type: 'RGB', red: 0.90, green: 0.92, blue: 0.96 },
      opacity: 0.5
    });

    pdfPage.drawImage(image, {
      x: page.drawX,
      y: page.drawY,
      width: page.drawW,
      height: page.drawH
    });
  }

  return Buffer.from(await doc.save());
}

/** 页面几何计算（与渲染端共享同一套规则） */
function mediaFor(imageW, imageH, mode, marginPt) {
  if (mode === 'a4' || mode === 'letter') {
    const base = mode === 'a4' ? A4 : LETTER;
    const landscape = imageW > imageH;
    return landscape ? { w: base.h, h: base.w } : { w: base.w, h: base.h };
  }
  // 自适应：按最长边归一到 480..842 pt，比例与原图一致
  const longEdge = Math.max(imageW, imageH);
  const target = Math.min(Math.max(longEdge, 480), 842);
  const scale = target / Math.max(longEdge, 1);
  return {
    w: imageW * scale + marginPt * 2,
    h: imageH * scale + marginPt * 2
  };
}

function fitRect(imageW, imageH, boxW, boxH) {
  if (imageW <= 0 || imageH <= 0 || boxW <= 0 || boxH <= 0) {
    return { x: 0, y: 0, w: boxW, h: boxH };
  }
  const scale = Math.min(boxW / imageW, boxH / imageH);
  const w = imageW * scale;
  const h = imageH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

module.exports = { buildPDF, mediaFor, fitRect, A4, LETTER };
