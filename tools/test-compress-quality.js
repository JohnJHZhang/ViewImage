'use strict';
/**
 * 压缩参数生效性回归
 *   验证「保持原格式」下画质参数是否真实影响输出体积
 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.disableHardwareAcceleration();
const ROOT = path.join(__dirname, '..');

// 必须复用主进程 IPC，否则 renderer 的 window.api.* 全部挂起
const { registerIpc } = require(path.join(ROOT, 'src/main/main.js'));
registerIpc();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1380, height: 880, show: false,
    webPreferences: {
      preload: path.join(ROOT, 'src/main/preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false
    }
  });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await new Promise((r) => setTimeout(r, 900));

  const files = fs.readdirSync('/tmp/samples').filter((f) => !f.startsWith('.'))
    .map((f) => path.join('/tmp/samples', f));

  const res = await win.webContents.executeJavaScript(`
    (async () => {
      switchPage('compress');
      await addCompressPaths(${JSON.stringify(files)});
      await new Promise(r => setTimeout(r, 1500));
      const item = state.compress.items[0];
      const base = { maxEdge: 0, limitSize: false, targetKB: 0 };
      const run = (o) => window.ImageEngine.compress(item, Object.assign({}, base, o));

      const q100 = await run({ format: 'keep', quality: 1.00 });
      const q95  = await run({ format: 'keep', quality: 0.95 });
      const q78  = await run({ format: 'keep', quality: 0.78 });
      const q40  = await run({ format: 'keep', quality: 0.40 });

      const pick = (r) => ({ size: r.size, note: r.note, pt: !!r.passedThrough });
      return {
        source: { name: item.name, size: item.size },
        q100: pick(q100), q95: pick(q95), q78: pick(q78), q40: pick(q40)
      };
    })()
  `);

  console.log('RESULT:', JSON.stringify(res, null, 1));

  // 断言
  const src = res.source.size;
  const checks = [
    ['100% 画质应透传原文件', res.q100.size === src && res.q100.pt === true],
    ['78% 画质应明显压缩', res.q78.size < src * 0.9],
    ['40% 画质应比 78% 更小', res.q40.size < res.q78.size],
    ['画质递减体积应单调不增', res.q100.size >= res.q95.size && res.q95.size >= res.q78.size && res.q78.size >= res.q40.size]
  ];
  let pass = true;
  for (const [name, ok] of checks) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
    if (!ok) pass = false;
  }
  console.log(pass ? 'ALL_PASS' : 'SOME_FAIL');
  app.quit();
});
