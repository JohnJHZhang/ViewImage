'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const { buildPDF } = require('./pdf');
const { decodeFallback } = require('./decoders');
const { checkUpdate } = require('./updater');
const { maintainCache } = require('./cache-guard');

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';

// Linux/容器环境下 Chromium 沙箱可能不可用；仅在明确需要时降级
if (process.env.PICPDF_NO_SANDBOX === '1') {
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu');
}

let mainWindow = null;

const IMAGE_EXT = [
  'jpg', 'jpeg', 'png', 'gif', 'svg', 'bmp', 'webp', 'avif',
  'heic', 'heif', 'tif', 'tiff', 'psd',
  'dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'raw'
];

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1160,
    minHeight: 740,
    show: false,
    backgroundColor: '#f7f9ff',
    titleBarStyle: IS_MAC ? 'hiddenInset' : 'default',
    trafficLightPosition: IS_MAC ? { x: 16, y: 20 } : undefined,
    icon: IS_WIN ? path.join(__dirname, '../../build/icon.ico') : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.once('ready-to-show', () => mainWindow.show());

  // 外部链接走系统浏览器
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// ---------------------------------------------------------------- 菜单

function buildMenu() {
  const send = (channel) => () => mainWindow?.webContents.send(channel);

  const template = [
    ...(IS_MAC ? [{ role: 'appMenu' }] : []),
    {
      label: '文件',
      submenu: [
        { label: '添加图片到浏览…', accelerator: 'CmdOrCtrl+O', click: send('menu:add-viewer') },
        { label: '添加图片到合并队列…', accelerator: 'CmdOrCtrl+Shift+M', click: send('menu:add-merge') },
        { label: '添加图片到压缩队列…', accelerator: 'CmdOrCtrl+Shift+C', click: send('menu:add-compress') },
        { type: 'separator' },
        { label: '导出 PDF…', accelerator: 'CmdOrCtrl+E', click: send('menu:export-pdf') },
        { label: '导出压缩图片…', accelerator: 'CmdOrCtrl+Shift+E', click: send('menu:export-compress') },
        { type: 'separator' },
        { label: '清空当前队列', accelerator: 'CmdOrCtrl+Shift+Backspace', click: send('menu:clear') },
        { type: 'separator' },
        IS_MAC ? { role: 'close', label: '关闭窗口' } : { role: 'quit', label: '退出' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { label: '图片浏览', accelerator: 'CmdOrCtrl+1', click: send('menu:page-viewer') },
        { label: '图片制作', accelerator: 'CmdOrCtrl+2', click: send('menu:page-craft') },
        { label: '图片合并 PDF', accelerator: 'CmdOrCtrl+3', click: send('menu:page-merge') },
        { label: '图片压缩', accelerator: 'CmdOrCtrl+4', click: send('menu:page-compress') },
        { label: '批量处理', accelerator: 'CmdOrCtrl+5', click: send('menu:page-batch') },
        { type: 'separator' },
        { role: 'reload', label: '重新载入' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' }
      ]
    },
    { role: 'windowMenu', label: '窗口' },
    {
      role: 'help',
      label: '帮助',
      submenu: [
        {
          label: '检查更新…',
          click: () => mainWindow?.webContents.send('menu:check-update')
        },
        { type: 'separator' },
        {
          label: '关于 阅图 · Yuetu',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: '关于 阅图 · Yuetu',
              message: `阅图 · Yuetu  ${app.getVersion()}`,
              detail: `图片浏览、制作、合并 PDF 与批量处理\n\n作者：©️JohnJHZhang\n运行平台：${process.platform} ${process.arch}\n\n所有处理均在本地完成，不会上传任何图片。`,
              buttons: ['好']
            });
          }
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- IPC：文件选择

function registerIpc() {
ipcMain.handle('dialog:pickImages', async (_e, { mode = 'merge' } = {}) => {
  const properties = ['openFile', 'multiSelections'];
  const result = await dialog.showOpenDialog(mainWindow, {
    title: mode === 'compress' ? '选择要压缩的图片' : '选择要合并的图片',
    buttonLabel: '添加',
    properties,
    filters: [
      { name: '图片', extensions: IMAGE_EXT },
      { name: '专业格式 (RAW/PSD/AVIF)', extensions: ['dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'raw', 'psd', 'avif'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });
  if (result.canceled) return [];
  return result.filePaths;
});

ipcMain.handle('dialog:pickDirectory', async (_e, { title = '选择文件夹' } = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title,
    buttonLabel: '选择',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled) return null;
  return result.filePaths[0] || null;
});

ipcMain.handle('dialog:savePDF', async (_e, { defaultName } = {}) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '导出 PDF',
    defaultPath: path.join(app.getPath('downloads'), defaultName || '阅图_合并.pdf'),
    filters: [{ name: 'PDF 文档', extensions: ['pdf'] }]
  });
  if (result.canceled) return null;
  return result.filePath;
});

// ---------------------------------------------------------------- IPC：文件系统

ipcMain.handle('fs:readFile', async (_e, filePath) => {
  const buf = await fsp.readFile(filePath);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

ipcMain.handle('fs:stat', async (_e, filePath) => {
  try {
    const st = await fsp.stat(filePath);
    return { size: st.size, isDirectory: st.isDirectory(), mtime: st.mtimeMs };
  } catch {
    return null;
  }
});

ipcMain.handle('fs:listImages', async (_e, dirPath) => {
  try {
    const entries = await fsp.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && IMAGE_EXT.includes(path.extname(e.name).slice(1).toLowerCase()))
      .map((e) => path.join(dirPath, e.name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  } catch {
    return [];
  }
});

ipcMain.handle('fs:writeFile', async (_e, { filePath, data }) => {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, Buffer.from(data));
  const st = await fsp.stat(filePath);
  return { size: st.size };
});

ipcMain.handle('fs:exists', async (_e, filePath) => {
  try { await fsp.access(filePath); return true; } catch { return false; }
});

// Chromium 不支持 TIFF / HEIC 解码，改由 Node 侧解码后回传原始像素
ipcMain.handle('img:decodeFallback', async (_e, filePath) => {
  try {
    const buf = await fsp.readFile(filePath);
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const res = await decodeFallback(buf, ext);

    // RAW 内嵌 JPEG 预览：直接回传 JPEG 字节，渲染端交给 <img> 解码
    if (res.embeddedJPEG) {
      return { ok: true, embedded: true, jpeg: Buffer.from(res.embeddedJPEG) };
    }

    return {
      ok: true,
      width: res.width,
      height: res.height,
      rgba: Buffer.from(res.rgba.buffer, res.rgba.byteOffset, res.rgba.byteLength)
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// 快速读取图片尺寸（只解析文件头，不解码像素）
ipcMain.handle('img:size', async (_e, filePath) => {
  try {
    const { imageSize } = require('image-size');
    // v2 需要传入 Buffer（读文件头即可，不必全量解码）
    const buf = await fsp.readFile(filePath);
    const size = imageSize(buf);
    return size && size.width ? { width: size.width, height: size.height, type: size.type } : null;
  } catch {
    return null;
  }
});

ipcMain.handle('fs:rename', async (_e, { from, to }) => {
  await fsp.rename(from, to);
  const st = await fsp.stat(to);
  return { path: to, size: st.size };
});

ipcMain.handle('shell:reveal', async (_e, filePath) => {
  if (!filePath) return false;
  shell.showItemInFolder(filePath);
  return true;
});

ipcMain.handle('shell:openPath', async (_e, target) => {
  if (!target) return false;
  await shell.openPath(target);
  return true;
});

ipcMain.handle('app:info', async () => ({
  // app.getVersion() 在未打包运行时会返回 Electron 版本，这里以 package.json 为准
  version: require('../../package.json').version,
  name: app.getName(),
  productName: '阅图 · Yuetu',
  repo: 'JohnJHZhang/ViewImage',
  platform: process.platform,
  arch: process.arch,
  downloads: app.getPath('downloads'),
  home: app.getPath('home'),
  pictures: (() => { try { return app.getPath('pictures'); } catch { return app.getPath('home'); } })(),
  pathSeparator: path.sep
}));

// ---------------------------------------------------------------- IPC：更新检测

ipcMain.handle('app:checkUpdate', async (_e, { force = false } = {}) => {
  try {
    return await checkUpdate({
      currentVersion: require('../../package.json').version,
      userDataDir: app.getPath('userData'),
      force
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('app:openRelease', async (_e, url) => {
  const target = String(url || '').startsWith('https://github.com/JohnJHZhang/ViewImage')
    ? url
    : 'https://github.com/JohnJHZhang/ViewImage/releases/latest';
  await shell.openExternal(target);
  return true;
});

// ---------------------------------------------------------------- IPC：PDF 生成

ipcMain.handle('pdf:build', async (_e, payload) => {
  const { pages, title, outputPath } = payload;
  try {
    const bytes = await buildPDF(pages, title);
    if (outputPath) {
      await fsp.mkdir(path.dirname(outputPath), { recursive: true });
      await fsp.writeFile(outputPath, bytes);
    }
    return { ok: true, size: bytes.length, pageCount: pages.length };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

}

// ---------------------------------------------------------------- 生命周期

function startApp() {
app.whenReady().then(() => {
  // 升级 / 覆盖安装后清掉旧的可再生缓存，避免沿用上一次版本的 Chromium 缓存
  try {
    const version = require('../../package.json').version;
    const res = maintainCache(app.getPath('userData'), version, 1);
    if (res.removed && res.removed.length) {
      console.log('[cache] 已清理升级缓存:', res.removed.join(', '), `(from ${res.prevVersion || 'unknown'})`);
    }
  } catch (err) {
    console.log('[cache] 清理跳过:', err.message);
  }

  buildMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (!IS_MAC) app.quit();
});

// 单实例：重复启动时聚焦已有窗口，并把文件转交过去
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      const files = argv.filter((a) => IMAGE_EXT.includes(path.extname(a).slice(1).toLowerCase()));
      if (files.length) mainWindow.webContents.send('files:opened', files);
    }
  });
}

// macOS 通过“打开方式”传入文件
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (mainWindow && IMAGE_EXT.includes(path.extname(filePath).slice(1).toLowerCase())) {
    mainWindow.webContents.send('files:opened', [filePath]);
  }
});
}

if (require.main === module) {
  registerIpc();
  startApp();
}

module.exports = { registerIpc, IMAGE_EXT };
