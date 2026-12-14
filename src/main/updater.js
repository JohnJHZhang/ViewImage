'use strict';

/**
 * 版本更新检测
 *   从 GitHub Releases 取最新版本，与当前版本比较。
 *   结果落盘缓存，避免每次启动都打接口（GitHub 匿名调用限额 60 次/小时）。
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

const OWNER = 'JohnJHZhang';
const REPO = 'ViewImage';
const API = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${OWNER}/${REPO}/releases/latest`;

const CACHE_FILE = 'update-check.json';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;   // 6 小时内不重复请求
const TIMEOUT_MS = 6000;

/* ---------------------------------------------------------- 版本比较 */

/** 把 "1.5.0" / "v1.5.0" 解析成 [1,5,0]；非法返回 null */
function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)];
}

/** 返回 1 表示 a>b，-1 表示 a<b，0 表示相等 */
function compareVersion(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

/* ---------------------------------------------------------- 网络 */

function fetchJSON(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': 'Yuetu-UpdateChecker',
        'Accept': 'application/vnd.github+json'
      },
      timeout: TIMEOUT_MS
    }, (res) => {
      // 302 等重定向
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        fetchJSON(res.headers.location).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', reject);
  });
}

/* ---------------------------------------------------------- 缓存 */

function cachePath(userDataDir) {
  return path.join(userDataDir, CACHE_FILE);
}

function readCache(userDataDir) {
  try {
    const raw = fs.readFileSync(cachePath(userDataDir), 'utf8');
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

function writeCache(userDataDir, data) {
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(cachePath(userDataDir), JSON.stringify(data, null, 2), 'utf8');
  } catch { /* 缓存写失败不影响主流程 */ }
}

/* ---------------------------------------------------------- 主流程 */

/**
 * 检查更新。
 * @param {object} opts
 * @param {string} opts.currentVersion 当前版本
 * @param {string} opts.userDataDir    缓存目录
 * @param {boolean} opts.force         忽略缓存强制请求（手动检查时用）
 * @returns {Promise<object>} 结果对象
 */
async function checkUpdate({ currentVersion, userDataDir, force = false }) {
  const base = {
    current: currentVersion,
    latest: null,
    hasUpdate: false,
    url: RELEASES_PAGE,
    notes: '',
    publishedAt: '',
    checkedAt: Date.now(),
    source: 'network',
    error: null
  };

  // 1) 命中未过期缓存
  if (!force) {
    const cached = readCache(userDataDir);
    if (cached && cached.checkedAt && Date.now() - cached.checkedAt < CACHE_TTL_MS) {
      const cmp = cached.latest ? compareVersion(cached.latest, currentVersion) : 0;
      return {
        ...base, ...cached,
        current: currentVersion,
        hasUpdate: cmp > 0,
        source: 'cache'
      };
    }
  }

  // 2) 请求 GitHub
  try {
    const rel = await fetchJSON(API);
    const latest = String(rel.tag_name || rel.name || '').replace(/^v/i, '').trim();
    const result = {
      ...base,
      latest,
      hasUpdate: compareVersion(latest, currentVersion) > 0,
      url: rel.html_url || RELEASES_PAGE,
      notes: String(rel.body || '').slice(0, 4000),
      publishedAt: rel.published_at || '',
      source: 'network',
      error: null
    };
    writeCache(userDataDir, {
      latest: result.latest,
      url: result.url,
      notes: result.notes,
      publishedAt: result.publishedAt,
      checkedAt: result.checkedAt
    });
    return result;
  } catch (err) {
    // 3) 网络失败：退回过期缓存，至少让用户看到上次结果
    const cached = readCache(userDataDir);
    if (cached && cached.latest) {
      return {
        ...base, ...cached,
        current: currentVersion,
        hasUpdate: compareVersion(cached.latest, currentVersion) > 0,
        source: 'stale-cache',
        error: err.message
      };
    }
    return { ...base, error: err.message };
  }
}

module.exports = { checkUpdate, compareVersion, parseVersion, RELEASES_PAGE, OWNER, REPO };
