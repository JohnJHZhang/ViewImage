'use strict';

/**
 * 启动时的本地缓存维护
 *   覆盖安装 / 升级后，旧版本遗留的 Chromium 缓存（Cache、Code Cache、
 *   GPUCache、Service Worker 等）可能与新版本的资源指纹不匹配，表现为
 *   界面样式错乱、脚本命中旧缓存、或磁盘占用只增不减。
 *   这里在版本号变化时清掉这些可再生缓存，保证升级后拿到干净的运行环境。
 *
 *   注意：只清缓存，不动用户数据（导出的文件、偏好设置、更新检查缓存）。
 */

const fs = require('fs');
const path = require('path');

// Chromium 生成的可再生缓存目录（相对 userData 根）
// 只列纯缓存：不含 Local Storage / Session Storage 等可能存放用户偏好的目录
const CACHE_DIRS = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'ShaderCache',
  'GrShaderCache',
  'GraphiteDawnCache',
  'Service Worker',
  'blob_storage'
];

const VERSION_FILE = 'runtime-version.json';

function readPrevVersion(userDataDir) {
  try {
    const raw = fs.readFileSync(path.join(userDataDir, VERSION_FILE), 'utf8');
    return JSON.parse(raw).version || null;
  } catch {
    return null;
  }
}

function writeVersion(userDataDir, version) {
  try {
    fs.writeFileSync(
      path.join(userDataDir, VERSION_FILE),
      JSON.stringify({ version, at: new Date().toISOString() }, null, 2),
      'utf8'
    );
  } catch { /* 写入失败不阻塞启动 */ }
}

function removeDirQuiet(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 3 });
    return true;
  } catch {
    return false;
  }
}

/**
 * 版本变化时清理缓存。
 * @param {string} userDataDir
 * @param {string} currentVersion
 * @param {number} [cacheGeneration] 缓存代数，改动资源结构时可手动递增强制清理
 * @returns {{cleared:boolean, removed:string[], sweptOnly:boolean, prevVersion:string|null}}
 */
function maintainCache(userDataDir, currentVersion, cacheGeneration = 1) {
  if (!userDataDir) return { cleared: false, removed: [], prevVersion: null };

  const prevVersion = readPrevVersion(userDataDir);
  const prevGen = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(userDataDir, VERSION_FILE), 'utf8')).generation || 0;
    } catch { return 0; }
  })();

  // 首次运行（无标记）：仍清一次可再生缓存，避免"覆盖安装后沿用旧缓存"的现场
  const isFirstRun = prevVersion === null;
  const versionChanged = prevVersion !== null && prevVersion !== currentVersion;
  const genChanged = prevGen !== cacheGeneration;

  if (!isFirstRun && !versionChanged && !genChanged) {
    return { cleared: false, removed: [], prevVersion };
  }

  const removed = [];
  for (const dir of CACHE_DIRS) {
    const target = path.join(userDataDir, dir);
    if (fs.existsSync(target) && removeDirQuiet(target)) removed.push(dir);
  }

  // 更新版本标记（generation 一并写入）
  try {
    fs.writeFileSync(
      path.join(userDataDir, VERSION_FILE),
      JSON.stringify({ version: currentVersion, generation: cacheGeneration, at: new Date().toISOString() }, null, 2),
      'utf8'
    );
  } catch { /* ignore */ }

  return { cleared: removed.length > 0, removed, sweptOnly: isFirstRun, prevVersion };
}

module.exports = { maintainCache, CACHE_DIRS };
