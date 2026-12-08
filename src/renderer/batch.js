'use strict';

/* ============================================================
   批量处理模块
   格式互转 / 批量重命名 / 证件照尺寸模板
   ============================================================ */

const ID_PHOTO_SIZES = {
  inch1: { label: '一寸 25×35mm', w: 295, h: 413 },
  inch1s: { label: '小一寸 22×32mm', w: 260, h: 378 },
  inch1l: { label: '大一寸 33×48mm', w: 390, h: 567 },
  inch2: { label: '二寸 35×49mm', w: 413, h: 579 },
  inch2s: { label: '小二寸 35×45mm', w: 413, h: 531 },
  inch2l: { label: '大二寸 35×53mm', w: 413, h: 626 },
  passport: { label: '护照 33×48mm', w: 390, h: 567 },
  visa: { label: '美签 51×51mm', w: 600, h: 600 },
  driver: { label: '驾驶证 22×32mm', w: 260, h: 378 },
  social: { label: '社保卡 26×32mm', w: 307, h: 378 },
  resume: { label: '简历照 25×35mm', w: 295, h: 413 },
  custom: { label: '自定义尺寸', w: 413, h: 579 }
};

const BATCH_MODES = {
  convert: { title: '格式转换', settingTitle: '转换设置', preview: '转换预览', hint: '选择左侧图片查看处理效果' },
  rename: { title: '批量重命名', settingTitle: '命名规则', preview: '命名预览', hint: '右侧输入规则，预览实时更新' },
  idphoto: { title: '证件照尺寸', settingTitle: '尺寸模板', preview: '证件照预览', hint: '选择标准尺寸，自动居中裁切' }
};

const state_batch = {
  items: [],
  mode: 'convert',
  // 转换
  format: 'jpg',
  quality: 0.88,
  maxEdge: 0,
  keepOriginalIfSame: true,
  // 重命名
  rename: { mode: 'prefix', prefix: 'IMG_', base: 'photo', start: 1, pad: 3, suffix: '' },
  // 证件照
  idSize: 'inch1',
  idW: 295,
  idH: 413,
  idBg: 'keep',      // keep | white | blue | red
  idPadding: 0,
  // 通用
  outDir: null,
  selected: 0,
  busy: false,
  lastResult: null
};
state.batch = state_batch;

/* ---------------------------------------------------------- 素材 */

async function addBatchPaths(paths) {
  const b = state_batch;
  const expanded = [];

  for (const p of paths) {
    const st = await window.api.stat(p);
    if (st && st.isDirectory) expanded.push(...await window.api.listImages(p));
    else if (st && !st.isDirectory) expanded.push(p);
  }

  const existing = new Set(b.items.map((i) => i.path));
  const fresh = expanded.filter((p) => !existing.has(p)).sort(compareNatural);
  if (!fresh.length) {
    if (expanded.length) showToast('这些图片已在列表中');
    return;
  }

  let added = 0;
  for (const p of fresh) {
    try {
      const info = await window.ImageEngine.probe(p);
      b.items.push({ ...info, id: `batch-${Date.now()}-${added}` });
      added += 1;
    } catch (err) {
      console.warn('跳过无法解码的图片', p, err.message);
    }
  }

  if (b.selected >= b.items.length) b.selected = Math.max(0, b.items.length - 1);
  renderBatch();
  scheduleBatchPreview(60);
  if (added) showToast(`已添加 ${added} 张图片`);
}

async function addBatchImages() {
  const paths = await window.api.pickImages('batch');
  if (paths.length) addBatchPaths(paths);
}

/* ---------------------------------------------------------- 渲染 */

function renderBatch() {
  const b = state_batch;
  const meta = BATCH_MODES[b.mode];

  $('#batchSubtitle').textContent = `${meta.title} · 支持 JPG / PNG / WebP / AVIF / HEIC / PSD 等`;
  $('#batchCount').textContent = b.items.length;
  $('#batchSettingsTitle').textContent = meta.settingTitle;
  $('#batchPreviewTitle').textContent = meta.preview;
  $('#batchHint').textContent = meta.hint;

  $$('#batchTabs .batch-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.batch === b.mode);
  });

  renderBatchList();
  renderBatchSettings();
  renderBatchSide();
}

function renderBatchList() {
  const host = $('#batchList');
  const b = state_batch;

  if (!b.items.length) {
    host.innerHTML = `
      <div class="empty-box" style="margin:10px">
        <div class="empty-icon">${iconSVG('batch', { size: 24 })}</div>
        <div class="empty-title">添加待处理图片</div>
        <div class="empty-sub">可一次导入整批文件或整个文件夹</div>
        <button class="btn" id="batchEmptyAdd">${iconSVG('folder', { size: 13 })}选择图片…</button>
      </div>`;
    $('#batchEmptyAdd').onclick = addBatchImages;
    return;
  }

  host.innerHTML = b.items.map((item, i) => `
    <div class="craft-row${i === b.selected ? ' active' : ''}" data-idx="${i}">
      <span class="qrow-index">${i + 1}</span>
      <img class="qrow-thumb" src="${item.thumb || ''}" alt="" loading="lazy" />
      <div class="qrow-body">
        <div class="qrow-name">${esc(item.name)}</div>
        <div class="qrow-meta">${item.width} × ${item.height} · ${item.formatLabel} · ${fmtBytes(item.size)}</div>
      </div>
      <button class="qrow-del" title="移除">${iconSVG('x', { size: 13 })}</button>
    </div>`).join('');

  host.querySelectorAll('.craft-row').forEach((row) => {
    row.onclick = (e) => {
      if (e.target.closest('.qrow-del')) return;
      state_batch.selected = Number(row.dataset.idx);
      renderBatchList();
      scheduleBatchPreview(30);
    };
    row.querySelector('.qrow-del').onclick = (e) => {
      e.stopPropagation();
      const idx = Number(row.dataset.idx);
      state_batch.items.splice(idx, 1);
      if (state_batch.selected >= state_batch.items.length) {
        state_batch.selected = Math.max(0, state_batch.items.length - 1);
      }
      renderBatch();
      scheduleBatchPreview(30);
    };
  });
}

/* ---------------------------------------------------------- 设置 */

function renderBatchSettings() {
  const b = state_batch;
  const host = $('#batchSettings');
  const parts = [];
  const field = (label, inner, hint) => `
    <div class="field">
      <div class="section-label" style="margin-bottom:0">${label}</div>
      ${inner}
      ${hint ? `<div class="hint">${hint}</div>` : ''}
    </div>`;
  const divider = '<div class="divider"></div>';

  if (b.mode === 'convert') {
    parts.push(field('目标格式', `
      <div class="format-row" id="batchFmtRow">
        ${['jpg', 'png', 'webp', 'avif', 'gif'].map((f) => `
          <button class="fmt ${b.format === f ? 'active' : ''}" data-fmt="${f}">${f.toUpperCase()}</button>
        `).join('')}
      </div>`, 'AVIF 编解码走系统能力，体积更小'));

    parts.push(field('画质', `
      <div class="num-row">
        <input type="range" id="batchQuality" min="30" max="100" step="1" value="${Math.round(b.quality * 100)}" />
        <span class="trail" id="batchQualityVal">${Math.round(b.quality * 100)}%</span>
      </div>`, '仅 JPG / WebP / AVIF 生效'));

    parts.push(field('最大边长', `
      <button class="mini-select" id="batchMaxEdge" style="width:100%;justify-content:space-between;height:26px">
        <span id="batchMaxEdgeLabel">${b.maxEdge === 0 ? '不限制' : b.maxEdge + ' px'}</span>
        <span data-icon="chevron-down" data-icon-size="10"></span>
      </button>`));

    parts.push(divider);
    parts.push(field('输出目录', `
      <div class="path-box ${b.outDir ? 'filled' : ''}" id="batchPathBox">
        <span data-icon="folder" data-icon-size="11"></span>
        <span class="path-text" id="batchPathText">${b.outDir ? esc(b.outDir.split(/[\\\\/]/).pop()) : '未选择（处理时询问）'}</span>
        <button class="path-link" id="batchPickPath">更改</button>
      </div>`));
  }

  if (b.mode === 'rename') {
    parts.push(field('命名方式', `
      <select class="mini-select" id="batchRenameMode" style="width:100%;height:26px">
        <option value="prefix" ${b.rename.mode === 'prefix' ? 'selected' : ''}>前缀 + 序号</option>
        <option value="base" ${b.rename.mode === 'base' ? 'selected' : ''}>自定义名 + 序号</option>
        <option value="keep" ${b.rename.mode === 'keep' ? 'selected' : ''}>原名 + 后缀</option>
        <option value="lower" ${b.rename.mode === 'lower' ? 'selected' : ''}>全小写 + 连字符</option>
      </select>`));

    if (b.rename.mode === 'prefix') {
      parts.push(field('前缀', `<input class="mini-input" id="batchPrefix" style="width:100%" value="${esc(b.rename.prefix)}" />`));
    }
    if (b.rename.mode === 'base') {
      parts.push(field('名称', `<input class="mini-input" id="batchBase" style="width:100%" value="${esc(b.rename.base)}" />`));
    }
    if (b.rename.mode === 'keep') {
      parts.push(field('后缀', `<input class="mini-input" id="batchSuffix" style="width:100%" value="${esc(b.rename.suffix)}" placeholder="_new" />`));
    }

    if (b.rename.mode !== 'lower') {
      parts.push(field('序号设置', `
        <div class="num-row">
          <span class="lead auto">起始</span>
          <input class="mini-input sm" id="batchStart" type="number" min="0" value="${b.rename.start}" />
          <span class="lead auto">位数</span>
          <input class="mini-input sm" id="batchPad" type="number" min="1" max="6" value="${b.rename.pad}" />
        </div>`));
    }

    parts.push(divider);
    parts.push(field('规则预览', `
      <div class="rename-preview" id="batchRenamePreview"></div>`));
  }

  if (b.mode === 'idphoto') {
    parts.push(field('尺寸模板', `
      <select class="mini-select" id="batchIdSize" style="width:100%;height:26px">
        ${Object.entries(ID_PHOTO_SIZES).map(([k, v]) => `
          <option value="${k}" ${b.idSize === k ? 'selected' : ''}>${v.label}</option>
        `).join('')}
      </select>`));

    parts.push(field('像素尺寸', `
      <div class="num-row">
        <input class="mini-input" id="batchIdW" type="number" min="50" max="3000" value="${b.idW}" />
        <span>×</span>
        <input class="mini-input" id="batchIdH" type="number" min="50" max="3000" value="${b.idH}" />
      </div>`, '选定模板后自动填充，也可手动微调'));

    parts.push(field('背景色', `
      <div class="format-row" id="batchBgRow">
        <button class="fmt ${b.idBg === 'keep' ? 'active' : ''}" data-bg="keep">保留</button>
        <button class="fmt ${b.idBg === 'white' ? 'active' : ''}" data-bg="white">白底</button>
        <button class="fmt ${b.idBg === 'blue' ? 'active' : ''}" data-bg="blue">蓝底</button>
        <button class="fmt ${b.idBg === 'red' ? 'active' : ''}" data-bg="red">红底</button>
      </div>`));

    parts.push(divider);
    parts.push(field('输出格式', `
      <div class="format-row" id="batchIdFmtRow">
        ${['jpg', 'png'].map((f) => `
          <button class="fmt ${b.format === f ? 'active' : ''}" data-fmt="${f}">${f.toUpperCase()}</button>
        `).join('')}
      </div>`));
  }

  host.innerHTML = parts.join('');
  bindBatchSettings();
  if (b.mode === 'rename') updateRenamePreview();
}

function bindBatchSettings() {
  const b = state_batch;

  // 格式选择
  $$('#batchFmtRow .fmt, #batchIdFmtRow .fmt').forEach((btn) => {
    btn.onclick = () => {
      b.format = btn.dataset.fmt;
      renderBatchSettings();
      scheduleBatchPreview(40);
    };
  });

  // 画质
  const q = $('#batchQuality');
  if (q) {
    q.oninput = () => {
      b.quality = Number(q.value) / 100;
      $('#batchQualityVal').textContent = `${q.value}%`;
      scheduleBatchPreview(40);
    };
  }

  // 最大边长
  const me = $('#batchMaxEdge');
  if (me) {
    me.onclick = (e) => {
      showMenu(e.currentTarget, [0, 4096, 2560, 1920, 1600, 1280, 800].map((v) => ({
        label: v === 0 ? '不限制' : `${v} px`,
        action: () => { b.maxEdge = v; renderBatchSettings(); scheduleBatchPreview(40); }
      })));
    };
  }

  // 输出目录
  const pick = $('#batchPickPath');
  if (pick) {
    pick.onclick = async () => {
      const dir = await window.api.pickDirectory('选择输出文件夹');
      if (dir) { b.outDir = dir; renderBatchSettings(); }
    };
  }

  // 重命名
  const rm = $('#batchRenameMode');
  if (rm) {
    rm.onchange = () => { b.rename.mode = rm.value; renderBatchSettings(); };
  }
  const bindInput = (id, key, transform) => {
    const el = $(`#${id}`);
    if (!el) return;
    el.oninput = () => {
      b.rename[key] = transform ? transform(el.value) : el.value;
      updateRenamePreview();
    };
  };
  bindInput('batchPrefix', 'prefix');
  bindInput('batchBase', 'base');
  bindInput('batchSuffix', 'suffix');
  bindInput('batchStart', 'start', (v) => Math.max(0, parseInt(v, 10) || 0));
  bindInput('batchPad', 'pad', (v) => Math.min(6, Math.max(1, parseInt(v, 10) || 1)));

  // 证件照
  const ids = $('#batchIdSize');
  if (ids) {
    ids.onchange = () => {
      b.idSize = ids.value;
      const preset = ID_PHOTO_SIZES[b.idSize];
      if (preset && b.idSize !== 'custom') {
        b.idW = preset.w;
        b.idH = preset.h;
      }
      renderBatchSettings();
      scheduleBatchPreview(40);
    };
  }
  const iw = $('#batchIdW');
  if (iw) {
    iw.oninput = () => {
      b.idW = Math.max(50, Number(iw.value) || 50);
      b.idSize = 'custom';
      scheduleBatchPreview(60);
    };
  }
  const ih = $('#batchIdH');
  if (ih) {
    ih.oninput = () => {
      b.idH = Math.max(50, Number(ih.value) || 50);
      b.idSize = 'custom';
      scheduleBatchPreview(60);
    };
  }

  $$('#batchBgRow .fmt').forEach((btn) => {
    btn.onclick = () => {
      b.idBg = btn.dataset.bg;
      renderBatchSettings();
      scheduleBatchPreview(40);
    };
  });
}

/* ---------------------------------------------------------- 命名规则 */

function batchNewName(item, index) {
  const r = state_batch.rename;
  const ext = item.ext;
  const num = String(r.start + index).padStart(Math.max(1, r.pad), '0');
  const stem = window.ImageEngine.baseName(item.path);

  switch (r.mode) {
    case 'prefix':
      return `${r.prefix}${num}.${ext}`;
    case 'base':
      return `${(r.base || 'photo')}_${num}.${ext}`;
    case 'keep':
      return `${stem}${r.suffix || ''}.${ext}`;
    case 'lower':
      return `${stem.toLowerCase().replace(/[\s_]+/g, '-')}.${ext}`;
    default:
      return item.name;
  }
}

function updateRenamePreview() {
  const host = $('#batchRenamePreview');
  if (!host) return;
  const b = state_batch;

  if (!b.items.length) {
    host.innerHTML = '<div class="hint">添加图片后显示预览</div>';
    return;
  }

  host.innerHTML = b.items.slice(0, 8).map((item, i) => {
    const newName = batchNewName(item, i);
    const changed = newName !== item.name;
    return `<div class="rn-row">
      <span class="rn-old" title="${esc(item.name)}">${esc(item.name)}</span>
      <span class="rn-arrow">${iconSVG('arrow-right', { size: 9 })}</span>
      <span class="rn-new ${changed ? 'changed' : ''}" title="${esc(newName)}">${esc(newName)}</span>
    </div>`;
  }).join('') + (b.items.length > 8
    ? `<div class="hint" style="margin-top:4px">… 共 ${b.items.length} 张</div>`
    : '');
}

/* ---------------------------------------------------------- 预览 */

let batchTimer = null;
function scheduleBatchPreview(delay = 120) {
  clearTimeout(batchTimer);
  batchTimer = setTimeout(() => drawBatchPreview(), delay);
}

const BG_COLORS = { white: '#ffffff', blue: '#438edb', red: '#d94a4a' };

async function drawBatchPreview() {
  const b = state_batch;
  const host = $('#batchPreview');

  if (b.mode === 'rename') {
    host.innerHTML = '<div class="batch-empty">命名规则在右侧预览，处理后将直接重命名文件</div>';
    $('#batchPreviewTag').textContent = '—';
    $('#batchOutInfo').textContent = '';
    renderBatchSide();
    return;
  }

  const item = b.items[b.selected];
  if (!item) {
    host.innerHTML = '<div class="batch-empty">添加并选择一张图片</div>';
    $('#batchPreviewTag').textContent = '—';
    $('#batchOutInfo').textContent = '';
    renderBatchSide();
    return;
  }

  b.busy = true;
  let decoded;
  try {
    decoded = await window.ImageEngine.decode(item.path, { maxPixel: 1400 });
  } catch (err) {
    host.innerHTML = `<div class="batch-empty">无法解码：${esc(err.message)}</div>`;
    b.busy = false;
    return;
  }

  // 双重画布：左原始、右处理后
  const wrap = document.createElement('div');
  wrap.className = 'batch-compare';

  if (b.mode === 'convert') {
    const outCanvas = renderConvert(decoded.image, decoded.width, decoded.height, b);
    const beforeURL = await window.ImageEngine.canvasToBlobURL(
      scaleCanvas(decoded.image, decoded.width, decoded.height, 520), 'image/jpeg', 0.9);
    const afterURL = await window.ImageEngine.canvasToBlobURL(outCanvas, 'image/jpeg', 0.9);

    const afterKB = await blobSize(outCanvas, b.format, b.quality);

    wrap.innerHTML = `
      <div class="bc-item">
        <div class="bc-label">原图 · ${decoded.width}×${decoded.height}</div>
        <img src="${beforeURL}" alt="" />
        <div class="bc-meta">${fmtBytes(item.size)}</div>
      </div>
      <div class="bc-item">
        <div class="bc-label">转换后 · ${outCanvas.width}×${outCanvas.height}</div>
        <img src="${afterURL}" alt="" />
        <div class="bc-meta">${fmtBytes(afterKB)}</div>
      </div>`;
    $('#batchPreviewTag').textContent = `${b.format.toUpperCase()}`;
    $('#batchOutInfo').textContent = `${fmtBytes(item.size)} → ${fmtBytes(afterKB)}`;
  } else {
    const outCanvas = renderIDPhoto(decoded.image, decoded.width, decoded.height, b);
    const afterURL = await window.ImageEngine.canvasToBlobURL(outCanvas, 'image/jpeg', 0.92);

    wrap.innerHTML = `
      <div class="bc-item">
        <div class="bc-label">原图</div>
        <img src="${await window.ImageEngine.canvasToBlobURL(
          scaleCanvas(decoded.image, decoded.width, decoded.height, 520), 'image/jpeg', 0.9)}" alt="" />
        <div class="bc-meta">${decoded.width}×${decoded.height}</div>
      </div>
      <div class="bc-item">
        <div class="bc-label">证件照 · ${outCanvas.width}×${outCanvas.height}</div>
        <img src="${afterURL}" class="id-photo" alt="" />
        <div class="bc-meta">${ID_PHOTO_SIZES[b.idSize]?.label || '自定义'}</div>
      </div>`;
    $('#batchPreviewTag').textContent = `${b.idW}×${b.idH}`;
    $('#batchOutInfo').textContent = `${b.idW} × ${b.idH} px`;
  }

  host.innerHTML = '';
  host.appendChild(wrap);
  decoded.release && decoded.release();
  b.busy = false;
  renderBatchSide();
}

function scaleCanvas(image, w, h, longEdge) {
  const scale = Math.min(1, longEdge / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, c.width, c.height);
  return c;
}

/** 格式转换：缩放 + 编码 */
function renderConvert(image, w, h, b) {
  let tw = w;
  let th = h;
  if (b.maxEdge > 0 && Math.max(w, h) > b.maxEdge) {
    const s = b.maxEdge / Math.max(w, h);
    tw = Math.round(w * s);
    th = Math.round(h * s);
  }

  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d');

  // JPG/GIF 不支持透明，先补白底
  if (b.format === 'jpg' || b.format === 'gif') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tw, th);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, tw, th);
  return c;
}

/** 证件照：居中裁切到目标比例 + 可选换背景 */
function renderIDPhoto(image, w, h, b) {
  const targetW = b.idW;
  const targetH = b.idH;
  const targetRatio = targetW / targetH;
  const srcRatio = w / h;

  // 居中裁切到目标比例
  let sw = w;
  let sh = h;
  let sx = 0;
  let sy = 0;

  if (srcRatio > targetRatio) {
    sw = Math.round(h * targetRatio);
    sx = Math.round((w - sw) / 2);
  } else {
    sh = Math.round(w / targetRatio);
    sy = Math.round((h - sh) * 0.3); // 略偏上，保留头部
  }

  const c = document.createElement('canvas');
  c.width = targetW;
  c.height = targetH;
  const ctx = c.getContext('2d');

  if (b.idBg !== 'keep') {
    ctx.fillStyle = BG_COLORS[b.idBg] || '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
  }

  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, targetW, targetH);
  return c;
}

function blobSize(canvas, format, quality) {
  const mime = format === 'png' ? 'image/png'
    : format === 'webp' ? 'image/webp'
    : format === 'avif' ? 'image/avif'
    : format === 'gif' ? 'image/gif'
    : 'image/jpeg';
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      // 部分格式（如 avif/gif）不支持时浏览器会回落，用实际类型判断
      resolve(blob ? blob.size : 0);
    }, mime, quality);
  });
}

/* ---------------------------------------------------------- 执行处理 */

async function runBatch() {
  const b = state_batch;
  if (!b.items.length) {
    showToast('请先添加图片');
    return;
  }
  if (b.busy) return;

  // 重命名模式不需要输出目录
  if (b.mode === 'rename') {
    await runRename();
    return;
  }

  let dir = b.outDir;
  if (!dir) {
    dir = await window.api.pickDirectory('选择输出文件夹');
    if (!dir) return;
    b.outDir = dir;
    renderBatchSettings();
  }

  b.busy = true;
  $('#batchRunBtn').disabled = true;

  let written = 0;
  let totalBytes = 0;
  const failures = [];
  const used = new Set();

  for (const [i, item] of b.items.entries()) {
    try {
      const decoded = await window.ImageEngine.decode(item.path, { maxPixel: Math.max(b.maxEdge || 0, 4000) });

      let outCanvas;
      let ext;

      if (b.mode === 'convert') {
        outCanvas = renderConvert(decoded.image, decoded.width, decoded.height, b);
        ext = b.format;
      } else {
        outCanvas = renderIDPhoto(decoded.image, decoded.width, decoded.height, b);
        ext = b.format === 'png' ? 'png' : 'jpg';
      }

      // 编码
      const mime = ext === 'png' ? 'image/png'
        : ext === 'webp' ? 'image/webp'
        : ext === 'avif' ? 'image/avif'
        : ext === 'gif' ? 'image/gif'
        : 'image/jpeg';

      let blob = await new Promise((r) => outCanvas.toBlob(r, mime, b.quality));

      // 若浏览器不支持该格式会返回 PNG，检测并回退命名
      if (blob && blob.type && !blob.type.includes(ext === 'jpg' ? 'jpeg' : ext)) {
        if (ext === 'avif') {
          // AVIF 编码不可用时退化为 WebP（体积同样优秀）
          blob = await new Promise((r) => outCanvas.toBlob(r, 'image/webp', b.quality));
          ext = 'webp';
        }
      }

      if (!blob) throw new Error('编码失败');

      // 命名
      let name;
      if (b.mode === 'idphoto') {
        name = `${window.ImageEngine.baseName(item.path)}_${b.idW}x${b.idH}.${ext}`;
      } else {
        name = `${window.ImageEngine.baseName(item.path)}.${ext}`;
      }

      let target = window.ImageEngine.joinPath(dir, name);
      if (used.has(target.toLowerCase()) || await window.api.exists(target)) {
        const stem = name.slice(0, name.length - ext.length - 1);
        let n = 2;
        while (true) {
          const cand = window.ImageEngine.joinPath(dir, `${stem}-${n}.${ext}`);
          if (!used.has(cand.toLowerCase()) && !await window.api.exists(cand)) {
            target = cand; name = `${stem}-${n}.${ext}`;
            break;
          }
          n += 1;
        }
      }

      const buf = await blob.arrayBuffer();
      await window.api.writeFile(target, buf);
      used.add(target.toLowerCase());
      written += 1;
      totalBytes += blob.size;

      decoded.release && decoded.release();
    } catch (err) {
      failures.push(`${item.name}：${err.message}`);
    }
  }

  b.busy = false;
  $('#batchRunBtn').disabled = false;
  b.lastResult = { dir, written, totalBytes };

  if (failures.length) {
    showToast(`已处理 ${written} 个，${failures.length} 个失败`);
  } else {
    $('#sideToast').innerHTML = `<div class="toast-card">
      <div class="toast-line">${iconSVG('check', { size: 12 })}<span>已处理 ${written} 个文件（${fmtBytes(totalBytes)}）</span></div>
      <button class="toast-action" id="batchReveal">打开文件夹</button>
    </div>`;
    const btn = $('#batchReveal');
    if (btn) btn.onclick = () => window.api.openPath(dir);
  }
}

/** 批量重命名：直接改写磁盘文件名 */
async function runRename() {
  const b = state_batch;
  b.busy = true;

  let done = 0;
  const failures = [];
  const plan = b.items.map((item, i) => ({
    item,
    newName: batchNewName(item, i)
  }));

  for (const { item, newName } of plan) {
    if (newName === item.name) continue;

    try {
      const dir = window.ImageEngine.dirName(item.path);
      let target = window.ImageEngine.joinPath(dir, newName);

      // 冲突则追加序号
      if (await window.api.exists(target)) {
        const ext = item.ext;
        const stem = newName.slice(0, newName.length - ext.length - 1);
        let n = 2;
        while (await window.api.exists(window.ImageEngine.joinPath(dir, `${stem}-${n}.${ext}`))) n += 1;
        target = window.ImageEngine.joinPath(dir, `${stem}-${n}.${ext}`);
      }

      await window.api.rename(item.path, target);
      item.path = target;
      item.name = window.ImageEngine.baseName(target) + '.' + item.ext;
      done += 1;
    } catch (err) {
      failures.push(`${item.name}：${err.message}`);
    }
  }

  b.busy = false;
  renderBatch();
  updateRenamePreview();

  if (failures.length) showToast(`已重命名 ${done} 个，${failures.length} 个失败`);
  else showToast(`已重命名 ${done} 个文件`);
}

/* ---------------------------------------------------------- 侧栏 */

function renderBatchSide() {
  if (state.page !== 'batch') { renderSideSummary(); return; }
  const b = state_batch;
  const host = $('#sideSummary');
  if (!host) return;
  host.innerHTML = `
    <div class="summary-row"><span>模式</span><span class="val">${BATCH_MODES[b.mode].title}</span></div>
    <div class="summary-row"><span>图片</span><span class="val">${b.items.length} 张</span></div>
    <div class="summary-row"><span>源体积</span><span class="val">${fmtBytes(b.items.reduce((a, x) => a + x.size, 0))}</span></div>
    <div class="summary-row"><span>输出</span><span class="val">${
      b.mode === 'convert' ? b.format.toUpperCase()
        : b.mode === 'idphoto' ? `${b.idW}×${b.idH}`
        : '重命名'
    }</span></div>
  `;
}

/* ---------------------------------------------------------- 绑定 */

function bindBatchEvents() {
  $('#batchAddBtn').onclick = addBatchImages;
  $('#batchRunBtn').onclick = runBatch;
  $('#batchRunBtn2').onclick = runBatch;
  $('#batchClear').onclick = () => {
    state_batch.items = [];
    state_batch.selected = 0;
    renderBatch();
    scheduleBatchPreview(30);
  };

  $$('#batchTabs .batch-tab').forEach((btn) => {
    btn.onclick = () => {
      state_batch.mode = btn.dataset.batch;
      renderBatch();
      scheduleBatchPreview(40);
    };
  });
}

window.Batch = {
  addPaths: addBatchPaths,
  bind: bindBatchEvents,
  render: renderBatch
};
