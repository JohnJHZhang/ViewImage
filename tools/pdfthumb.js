// 渲染 PDF 指定页为 PNG：node tools/pdfthumb.js --pdf <pdf> --page 0 --out <png> --width 700
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (n, d = null) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d;
};

const pdfPath = path.resolve(arg('pdf'));
const pageIndex = Number(arg('page', '0'));
const outPath = path.resolve(arg('out'));
const width = Number(arg('width', '700'));

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width,
    height: Math.round(width * 1.45),
    webPreferences: { plugins: true, sandbox: false }
  });

  try {
    await win.loadURL(`file://${pdfPath}#page=${pageIndex + 1}&zoom=page-width&toolbar=0`);
    await new Promise((r) => setTimeout(r, 2800));
    const image = await win.webContents.capturePage();
    fs.writeFileSync(outPath, image.toPNG());
    console.log('rendered', outPath, fs.statSync(outPath).size, 'bytes');
  } catch (e) {
    console.log('FAIL', e.message);
  }
  app.quit();
});
