'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const IMAGE_EXT = [
  'jpg', 'jpeg', 'png', 'gif', 'svg', 'bmp', 'webp', 'avif',
  'heic', 'heif', 'tif', 'tiff', 'psd',
  'dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'raw'
];

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,

  // 文件与目录
  pickImages: (mode) => ipcRenderer.invoke('dialog:pickImages', { mode }),
  pickDirectory: (title) => ipcRenderer.invoke('dialog:pickDirectory', { title }),
  savePDF: (defaultName) => ipcRenderer.invoke('dialog:savePDF', { defaultName }),

  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  stat: (filePath) => ipcRenderer.invoke('fs:stat', filePath),
  listImages: (dirPath) => ipcRenderer.invoke('fs:listImages', dirPath),
  writeFile: (filePath, data) => ipcRenderer.invoke('fs:writeFile', { filePath, data }),
  exists: (filePath) => ipcRenderer.invoke('fs:exists', filePath),
  rename: (from, to) => ipcRenderer.invoke('fs:rename', { from, to }),

  reveal: (filePath) => ipcRenderer.invoke('shell:reveal', filePath),
  openPath: (target) => ipcRenderer.invoke('shell:openPath', target),
  appInfo: () => ipcRenderer.invoke('app:info'),
  checkUpdate: (opts) => ipcRenderer.invoke('app:checkUpdate', opts || {}),
  openRelease: (url) => ipcRenderer.invoke('app:openRelease', url),
  decodeFallback: (filePath) => ipcRenderer.invoke('img:decodeFallback', filePath),
  imageSize: (filePath) => ipcRenderer.invoke('img:size', filePath),

  buildPDF: (payload) => ipcRenderer.invoke('pdf:build', payload),

  // 拖拽：Electron 32+ 必须走 webUtils 取真实路径
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return file.path || '';
    }
  },
  isImagePath: (p) => IMAGE_EXT.includes(String(p).split('.').pop().toLowerCase()),

  // 菜单事件
  onMenu: (handler) => {
    const channels = [
      'menu:add-viewer', 'menu:add-merge', 'menu:add-compress',
      'menu:export-pdf', 'menu:export-compress', 'menu:clear',
      'menu:page-viewer', 'menu:page-craft', 'menu:page-merge', 'menu:page-compress', 'menu:page-batch',
      'menu:check-update'
    ];
    channels.forEach((channel) => {
      ipcRenderer.on(channel, (_e, ...args) => handler(channel, ...args));
    });
  },

  // 从外部打开文件
  onFilesOpened: (handler) => {
    ipcRenderer.on('files:opened', (_e, files) => handler(files));
  }
});
