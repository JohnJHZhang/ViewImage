'use strict';

/**
 * 自动化验收脚本
 *   node tools/verify.js --page merge --out /tmp/ui.png --seed /tmp/samples
 *   --page 可选 viewer | craft | merge | compress | batch
 *   追加 --slideshow 可在浏览页进入全屏幻灯片后再截图
 *   node tools/verify.js --export-pdf /tmp/out.pdf --seed /tmp/samples
 *   node tools/verify.js --export-compress /tmp/outdir --seed /tmp/samples --target-kb 200 --format jpg
 */

const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const argv = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const idx = argv.indexOf(`--${name}`);
  return idx >= 0 && idx + 1 < argv.length ? argv[idx + 1] : fallback;
};
const has = (name) => argv.includes(`--${name}`);

app.disableHardwareAcceleration();

// 复用主进程的 IPC 注册，避免验证环境与真实运行不一致
const { registerIpc } = require('../src/main/main.js');
registerIpc();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1380,
    height: 880,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../src/main/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  await win.loadFile(path.join(__dirname, '../src/renderer/index.html'));
  await new Promise((r) => setTimeout(r, 900));

  const seed = arg('seed');
  const page = arg('page', 'merge');
  const out = arg('out');

  if (seed) {
    const files = fs.readdirSync(seed)
      .filter((f) => !f.startsWith('.'))
      .map((f) => path.join(seed, f));
    await win.webContents.executeJavaScript(`
      (async () => {
        const paths = ${JSON.stringify(files)};
        const page = ${JSON.stringify(page)};
        if (page === 'compress') {
          switchPage('compress');
          await addCompressPaths(paths);
          await new Promise(r => setTimeout(r, 3000));
        } else if (page === 'viewer') {
          switchPage('viewer');
          await addViewerPaths(paths);
          await new Promise(r => setTimeout(r, 2500));
        } else if (page === 'craft') {
          switchPage('craft');
          await addCraftPaths(paths);
          await new Promise(r => setTimeout(r, 2500));
        } else if (page === 'batch') {
          switchPage('batch');
          await addBatchPaths(paths);
          await new Promise(r => setTimeout(r, 2500));
        } else {
          switchPage('merge');
          await addMergePaths(paths);
          await new Promise(r => setTimeout(r, 2500));
        }
        return 'seeded';
      })()
    `);
  }

  // 等待界面稳定
  await new Promise((r) => setTimeout(r, 1200));

  // 可选：进入全屏幻灯片后截图
  if (has('slideshow')) {
    await win.webContents.executeJavaScript(`
      (async () => {
        if (typeof openSlideshow === 'function') openSlideshow(0);
        await new Promise(r => setTimeout(r, 1600));
        const layer = document.querySelector('#slideshow');
        if (layer) layer.classList.add('ui-visible');   // 固定显示控件，避免自动淡出
        await new Promise(r => setTimeout(r, 500));
        return 'slideshow';
      })()
    `);
  }

  if (has('export-pdf')) {
    const target = arg('export-pdf');
    const res = await win.webContents.executeJavaScript(`
      (async () => {
        const m = state.merge;
        const pages = [];
        for (const item of m.items) {
          const rendered = await window.ImageEngine.renderForPDF(item, {
            maxPixel: 3200, quality: m.quality, compress: m.compress
          });
          const geo = computeGeometry(item);
          pages.push({
            mediaW: geo.mediaW, mediaH: geo.mediaH,
            drawX: geo.drawX, drawY: geo.drawY,
            drawW: geo.drawW, drawH: geo.drawH,
            mime: rendered.mime, bytes: rendered.bytes
          });
        }
        const r = await window.api.buildPDF({ pages, title: 'verify', outputPath: ${JSON.stringify(target)} });
        return { ok: r.ok, size: r.size, pages: pages.length, error: r.error };
      })()
    `);
    console.log('EXPORT_PDF:', JSON.stringify(res));
    app.quit();
    return;
  }

  if (has('export-compress')) {
    const dir = arg('export-compress');
    const kb = arg('target-kb');
    const format = arg('format');
    // 走真实导出路径（含命名去重、命名规则、实际编码）
    const res = await win.webContents.executeJavaScript(`
      (async () => {
        const c = state.compress;
        ${kb ? `c.limitSize = true; c.targetKB = ${Number(kb)};` : ''}
        ${format ? `c.format = ${JSON.stringify(format)};` : ''}
        c.outDir = ${JSON.stringify(dir)};
        renderSettings();
        await exportCompressed();
        return { busy: c.busy, items: c.items.length };
      })()
    `);
    console.log('EXPORT_DONE:', JSON.stringify(res));
    app.quit();
    return;
  }

  if (out) {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(out, image.toPNG());
    console.log('SNAPSHOT:', out, fs.statSync(out).size, 'bytes');
  }

  // 输出诊断信息
  const diag = await win.webContents.executeJavaScript(`
    (() => ({
      page: state.page,
      mergeItems: state.merge.items.length,
      compressItems: state.compress.items.length,
      previewBytes: state.merge.previewBytes,
      mergeBusy: state.merge.busy,
      compressBusy: state.compress.busy,
      estimates: state.compress.items.map(i => ({ name: i.name, size: i.size, est: i.estSize, note: i.note })),
      errors: Array.from(document.querySelectorAll('.console-error')).length
    }))()
  `);
  console.log('DIAG:', JSON.stringify(diag, null, 1));

  app.quit();
});
