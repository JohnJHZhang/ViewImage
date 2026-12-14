'use strict';

/* ============================================================
   ViewImage 渲染进程主逻辑
   ============================================================ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const PRESETS = {
  light: { quality: 0.92, maxEdge: 4096 },
  standard: { quality: 0.78, maxEdge: 2560 },
  strong: { quality: 0.60, maxEdge: 1920 },
  extreme: { quality: 0.40, maxEdge: 1280 }
};

const NAMING_MODES = [
  { id: 'keep', label: '保留原文件名' },
  { id: 'suffix', label: '原名 + 后缀' },
  { id: 'prefix', label: '前缀 + 序号' },
  { id: 'custom', label: '自定义名 + 序号' }
];

const MAX_EDGE_OPTIONS = [0, 4096, 2560, 1920, 1600, 1280, 1080, 800];

const CRAFT_LABEL = {
  stitch: '图片拼接', grid: '多图合成', gif: 'GIF 制作', photo: '照片拼版'
};

const BATCH_MODE_LABEL = {
  convert: '格式转换', rename: '批量重命名', idphoto: '证件照尺寸'
};

/* ---------------------------------------------------------- 工具 */

function fmtBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function esc(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function compareNatural(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

let toastTimer = null;
function showToast(text, page) {
  const host = $('#sideToast');
  host.innerHTML = `<div class="toast-card"><div class="toast-line">${iconSVG('check', { size: 12 })}<span>${esc(text)}</span></div></div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { host.innerHTML = ''; }, 3200);
}

/* ---------------------------------------------------------- 应用状态 */

const state = {
  page: 'merge',
  appInfo: null,

  merge: {
    items: [],
    pageSize: 'fit',
    margin: 16,
    compress: true,
    quality: 0.86,
    sortMode: 'asc',
    previewBytes: 0,
    previewPages: [],
    lastExport: null,
    busy: false,
    seq: 0,
    selecting: false,
    selected: new Set(),
    lastClicked: null
  },

  compress: {
    items: [],
    preset: 'standard',
    quality: 0.78,
    maxEdge: 2560,
    limitSize: false,
    targetKB: 300,
    format: 'keep',
    naming: { mode: 'suffix', suffix: '_compressed', prefix: 'compressed_', base: 'pic', start: 1, pad: 2 },
    outDir: null,
    defaultDir: '',
    busy: false,
    seq: 0
  }
};

/* ---------------------------------------------------------- 页面切换 */

const PAGE_ELEMENT = {
  viewer: '#pageViewer',
  craft: '#pageCraft',
  batch: '#pageBatch',
  merge: '#pageMerge',
  compress: '#pageCompress'
};

function switchPage(page) {
  if (!PAGE_ELEMENT[page]) return;
  state.page = page;
  $$('.page').forEach((el) => el.classList.remove('active'));
  $(PAGE_ELEMENT[page]).classList.add('active');

  $$('.nav-item').forEach((btn) => {
    const active = btn.dataset.page === page;
    btn.classList.toggle('active', active);
    $(`[data-dot="${btn.dataset.page}"]`, btn).style.display = active ? '' : 'none';
  });

  renderSideSummary();

  // 浏览页从隐藏切回可见时，需要重新测量舞台尺寸
  if (page === 'viewer' && window.Viewer) {
    requestAnimationFrame(() => {
      window.Viewer.onResize();
      window.Viewer.renderSide();
    });
  }
}

/* ---------------------------------------------------------- 侧边栏概览 */

function renderSideSummary() {
  const host = $('#sideSummary');
  if (state.page === 'viewer') {
    const v = state.viewer;
    const item = v.items[v.index] || null;
    host.innerHTML = `
      ${row('图片', `${v.items.length} 张`)}
      ${row('当前', v.items.length ? `${v.index + 1} / ${v.items.length}` : '—')}
      ${row('尺寸', item ? `${item.width} × ${item.height}` : '—')}
      ${row('体积', item ? fmtBytes(item.size) : '—')}
    `;
    return;
  }

  if (state.page === 'batch') {
    const b = state.batch;
    host.innerHTML = `
      ${row('模式', b ? (BATCH_MODE_LABEL[b.mode] || '—') : '—')}
      ${row('图片', b ? `${b.items.length} 张` : '0 张')}
      ${row('源体积', b ? fmtBytes(b.items.reduce((a, x) => a + x.size, 0)) : '—')}
      ${row('输出', b ? (b.mode === 'convert' ? b.format.toUpperCase() : b.mode === 'idphoto' ? `${b.idW}×${b.idH}` : '重命名') : '—')}
    `;
    return;
  }

  if (state.page === 'craft') {
    if (window.Craft) {
      const c = state.craft;
      host.innerHTML = `
        ${row('方式', c ? (CRAFT_LABEL[c.mode] || '—') : '—')}
        ${row('素材', c ? `${c.items.length} 张` : '0 张')}
        ${row('源体积', c ? fmtBytes(c.items.reduce((a, b) => a + b.size, 0)) : '—')}
        ${row('输出', (() => {
          const cv = document.querySelector('#craftCanvas');
          return cv && cv.width ? `${cv.width} × ${cv.height}` : '—';
        })())}
      `;
    }
    return;
  }

  if (state.page === 'merge') {
    const m = state.merge;
    host.innerHTML = `
      ${row('图片', `${m.items.length} 张`)}
      ${row('页数', `${m.items.length} 页`)}
      ${row('素材', fmtBytes(m.items.reduce((s, i) => s + i.size, 0)))}
      ${row('输出', m.previewBytes ? fmtBytes(m.previewBytes) : '—')}
    `;
  } else {
    const c = state.compress;
    const total = c.items.reduce((s, i) => s + i.size, 0);
    const est = c.items.reduce((s, i) => s + (i.estSize ?? i.size), 0);
    const save = total > 0 ? (1 - est / total) * 100 : 0;
    host.innerHTML = `
      ${row('图片', `${c.items.length} 张`)}
      ${row('源体积', fmtBytes(total))}
      ${row('预计输出', c.items.length ? fmtBytes(est) : '—')}
      ${row('预计节省', c.items.length ? (Math.abs(save) < 0.5 ? '持平' : save > 0 ? `−${Math.round(save)}%` : '增加') : '—')}
    `;
  }

  function row(label, value) {
    return `<div class="summary-row"><span>${label}</span><span class="val">${esc(value)}</span></div>`;
  }
}

/* ---------------------------------------------------------- 统计卡 */

function statCard(icon, label, value, unit, detail, progress) {
  return `
    <div class="stat-card">
      <div class="stat-head">
        <span class="stat-icon">${iconSVG(icon)}</span>
        <span class="stat-label">${esc(label)}</span>
      </div>
      <div class="stat-value">
        <span class="num">${esc(value)}</span>
        ${unit ? `<span class="unit">${esc(unit)}</span>` : ''}
      </div>
      <div class="stat-detail">${esc(detail)}</div>
      ${progress != null
        ? `<div class="progress-track"><div class="progress-fill" style="width:${Math.max(2, Math.round(progress * 100))}%"></div></div>`
        : '<div style="height:8px"></div>'}
    </div>`;
}

/* ============================================================
   合并页
   ============================================================ */

function renderMergeStats() {
  const m = state.merge;
  const total = m.items.reduce((s, i) => s + i.size, 0);
  const formats = {};
  m.items.forEach((i) => { formats[i.formatLabel] = (formats[i.formatLabel] || 0) + 1; });
  const fmtText = Object.entries(formats).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([k, v]) => `${k} ${v}`).join(' · ') || '支持 JPG / PNG / HEIC 等';

  const ratioText = m.previewBytes && total
    ? `为素材体积的 ${Math.round((m.previewBytes / total) * 100)}%`
    : '生成后自动统计';

  $('#mergeStats').innerHTML = [
    statCard('photo-on-rect', '图片数量', String(m.items.length), '张', fmtText),
    statCard('doc', 'PDF 页数', String(m.items.length), '页',
      { fit: '自适应图片', a4: 'A4', letter: 'Letter' }[m.pageSize]),
    statCard('drive', '素材体积', fmtBytes(total), '', '原始图片总大小'),
    statCard('arrow-down-circle', '输出体积', m.previewBytes ? fmtBytes(m.previewBytes) : '—', '',
      ratioText, m.busy ? 0.6 : null)
  ].join('');

  $('#mergeCount').textContent = m.items.length;
  $('#mergePages').textContent = `${m.items.length} 页`;
  $('#mergeOutSize').textContent = m.previewBytes ? fmtBytes(m.previewBytes) : '—';
  $('#mergeFootText').textContent = m.items.length
    ? '上下拖动可调整顺序，导出按当前顺序生成'
    : '尚未导入图片';

  const status = $('#mergeStatus');
  if (m.busy) {
    status.innerHTML = `<span class="spinner"></span><span>正在生成预览…</span>`;
  } else if (!m.items.length) {
    status.innerHTML = `${iconSVG('seal', { size: 12 })}<span>等待添加图片</span>`;
  } else {
    status.innerHTML = `${iconSVG('seal', { size: 12 })}<span>预览已同步</span>`;
  }

  $('#mergeExportBtn').disabled = !m.items.length;
  renderSideSummary();
}

function renderMergeList() {
  const wrap = $('#mergeListWrap');
  const m = state.merge;

  if (!m.items.length) {
    wrap.innerHTML = `
      <div class="empty-box">
        <div class="empty-icon">${iconSVG('photo-stack', { size: 26 })}</div>
        <div class="empty-title">把图片拖到这里</div>
        <div class="empty-sub">支持 JPG、PNG、HEIC、TIFF、BMP、GIF、WebP</div>
        <button class="btn" id="emptyAddBtn">${iconSVG('folder', { size: 13 })}选择图片…</button>
      </div>`;
    $('#emptyAddBtn').onclick = addMergeImages;
    updateBulkBar();
    return;
  }

  wrap.innerHTML = `<div class="list-scroll${m.selecting ? ' selecting' : ''}" id="mergeScroll"></div>`;
  const scroll = $('#mergeScroll');

  m.items.forEach((item, index) => {
    const row = document.createElement('div');
    const selected = m.selected.has(item.id);
    row.className = `qrow${selected ? ' selected' : ''}`;
    row.draggable = !m.selecting; // 勾选模式下禁用拖拽，避免误排序
    row.dataset.id = item.id;
    row.dataset.index = index;
    row.innerHTML = `
      <label class="qcheck" title="选择">
        <input type="checkbox" ${selected ? 'checked' : ''} />
        <span class="cbox"></span>
      </label>
      <span class="qrow-index">${String(index + 1).padStart(2, '0')}</span>
      ${item.thumb
        ? `<img class="qrow-thumb" src="${item.thumb}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'qrow-thumb ph',innerHTML:window.iconSVG('photo', { size: 15 })}))" />`
        : `<span class="qrow-thumb ph">${iconSVG('photo', { size: 15 })}</span>`}
      <div class="qrow-body">
        <div class="qrow-name-row">
          <span class="qrow-name">${esc(item.name)}</span>
          ${item.isVector ? '<span class="chip">矢量</span>' : ''}
        </div>
        <div class="qrow-meta">
          <span>${item.width} × ${item.height}</span><span>·</span>
          <span>${fmtBytes(item.size)}</span><span>·</span>
          <span>${esc(item.formatLabel)}</span>
        </div>
      </div>
      <button class="qrow-del" title="移除">${iconSVG('x', { size: 13 })}</button>`;

    // 复选框：支持 Shift 连选 / Cmd(Ctrl) 多选
    const checkbox = row.querySelector('.qcheck input');
    checkbox.onclick = (e) => {
      e.stopPropagation();
      toggleSelect(item.id, index, { shift: e.shiftKey, meta: e.metaKey || e.ctrlKey, force: checkbox.checked });
    };

    // 勾选模式下点击整行也可切换
    row.onclick = (e) => {
      if (!state.merge.selecting) return;
      if (e.target.closest('.qrow-del') || e.target.closest('.qcheck')) return;
      const next = !state.merge.selected.has(item.id);
      toggleSelect(item.id, index, { shift: e.shiftKey, meta: e.metaKey || e.ctrlKey, force: next });
    };

    row.querySelector('.qrow-del').onclick = (e) => {
      e.stopPropagation();
      removeMergeItems([item.id]);
    };

    if (!m.selecting) attachDrag(row);
    scroll.appendChild(row);
  });

  updateBulkBar();
}

/* ---------------- 批量选择 ---------------- */

function setSelecting(on) {
  const m = state.merge;
  m.selecting = on;
  if (!on) {
    m.selected.clear();
    m.lastClicked = null;
  }
  renderMergeList();
}

function toggleSelect(id, index, { shift = false, meta = false, force = null } = {}) {
  const m = state.merge;

  if (shift && m.lastClicked != null) {
    // 区间连选：以最近点击项为锚点
    const a = m.lastClicked;
    const b = index;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    for (let i = lo; i <= hi; i++) {
      const it = m.items[i];
      if (it) m.selected.add(it.id);
    }
    state.merge.lastClicked = index;
    renderMergeList();
    return;
  }

  const want = force == null ? !m.selected.has(id) : force;

  if (want) {
    // 直接点复选框或整行时都允许多选累加，只有 Cmd/Ctrl 才切换单选语义已无必要，
    // 这里统一按"累加"处理，取消单选清空逻辑，避免误清除已选项
    m.selected.add(id);
  } else {
    m.selected.delete(id);
  }

  m.lastClicked = index;
  renderMergeList();
}

function updateBulkBar() {
  const m = state.merge;
  const bar = $('#mergeBulkBar');
  if (!bar) return;

  bar.classList.toggle('show', m.selecting);

  const total = m.items.length;
  const count = m.selected.size;
  $('#mergeSelCount').textContent = `已选 ${count} / ${total} 张`;

  const all = $('#mergeSelectAll');
  all.checked = total > 0 && count === total;
  all.indeterminate = count > 0 && count < total;

  $('#mergeDeleteSelected').disabled = count === 0;

  const toggleBtn = $('#mergeSelectToggle');
  if (toggleBtn) {
    toggleBtn.classList.toggle('active', m.selecting);
    toggleBtn.innerHTML = m.selecting
      ? `${iconSVG('check-square', { size: 13 })}批量中`
      : `${iconSVG('check-square', { size: 13 })}批量`;
  }
}

function removeMergeItems(ids) {
  const m = state.merge;
  const set = new Set(ids);
  m.items = m.items.filter((i) => !set.has(i.id));
  ids.forEach((id) => m.selected.delete(id));
  m.lastClicked = null;
  renderMerge();
  schedulePreview();
  if (ids.length > 1) showToast(`已删除 ${ids.length} 张图片`);
}

function deleteSelected() {
  const ids = Array.from(state.merge.selected);
  if (!ids.length) return;
  removeMergeItems(ids);
}

/* 拖拽排序 */
let dragId = null;
function attachDrag(row) {
  row.addEventListener('dragstart', (e) => {
    dragId = row.dataset.id;
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  row.addEventListener('dragend', () => {
    row.classList.remove('dragging');
    $$('.qrow').forEach((r) => r.classList.remove('drop-above', 'drop-below'));
    dragId = null;
  });
  row.addEventListener('dragover', (e) => {
    if (!dragId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = row.getBoundingClientRect();
    const above = e.clientY < rect.top + rect.height / 2;
    row.classList.toggle('drop-above', above);
    row.classList.toggle('drop-below', !above);
  });
  row.addEventListener('dragleave', () => row.classList.remove('drop-above', 'drop-below'));
  row.addEventListener('drop', (e) => {
    if (!dragId) return;
    e.preventDefault();
    e.stopPropagation();
    const targetId = row.dataset.id;
    if (targetId === dragId) return;

    const rect = row.getBoundingClientRect();
    const above = e.clientY < rect.top + rect.height / 2;
    const items = state.merge.items;
    const from = items.findIndex((i) => i.id === dragId);
    let to = items.findIndex((i) => i.id === targetId);
    if (from < 0 || to < 0) return;

    const [moved] = items.splice(from, 1);
    to = items.findIndex((i) => i.id === targetId);
    items.splice(above ? to : to + 1, 0, moved);

    state.merge.sortMode = 'manual';
    renderMerge();
    schedulePreview();
  });
}

/* 预览渲染：按真实 PDF 版面几何等比缩放绘制 */
let previewTimer = null;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, 180);
}

function renderPreview() {
  const m = state.merge;
  const area = $('#previewArea');

  if (!m.items.length) {
    area.innerHTML = `
      <div class="preview-empty">
        ${iconSVG('doc', { size: 30 })}
        <div class="t1">合并结果将在这里实时预览</div>
        <div class="t2">导入图片后自动生成</div>
      </div>`;
    m.previewBytes = 0;
    $('#previewBusy').style.display = 'none';
    renderMergeStats();
    return;
  }

  m.busy = true;
  $('#previewBusy').style.display = 'flex';
  $('#previewBusyText').textContent = '渲染中';
  renderMergeStats();

  // 用 DOM 复算版面，几何与 PDF 生成完全一致
  const margin = m.margin;
  const containerWidth = Math.max(260, (area.clientWidth || 380) - 40);

  const pages = m.items.map((item) => {
    let mediaW;
    let mediaH;
    if (m.pageSize === 'a4' || m.pageSize === 'letter') {
      const base = m.pageSize === 'a4' ? { w: 595.28, h: 841.89 } : { w: 612, h: 792 };
      const landscape = item.width > item.height;
      mediaW = landscape ? base.h : base.w;
      mediaH = landscape ? base.w : base.h;
    } else {
      const longEdge = Math.max(item.width, item.height);
      const target = Math.min(Math.max(longEdge, 480), 842);
      const scale = target / Math.max(longEdge, 1);
      mediaW = item.width * scale + margin * 2;
      mediaH = item.height * scale + margin * 2;
    }

    const boxW = mediaW - margin * 2;
    const boxH = mediaH - margin * 2;
    const fitScale = Math.min(boxW / item.width, boxH / item.height);
    const drawW = item.width * fitScale;
    const drawH = item.height * fitScale;
    const drawX = (mediaW - drawW) / 2;
    const drawY = (mediaH - drawH) / 2;

    return { item, mediaW, mediaH, drawX, drawY, drawW, drawH };
  });

  // 同时受宽度与可用高度约束，保证首屏能看全一整页
  const areaHeight = Math.max(220, (area.clientHeight || 420) - 56);
  const widest = Math.max(...pages.map((p) => p.mediaW));
  const tallest = Math.max(...pages.map((p) => p.mediaH));
  const scaleToFit = Math.min(
    1,
    containerWidth / widest,
    areaHeight / tallest
  );

  const html = pages.map((p, i) => {
    const w = Math.round(p.mediaW * scaleToFit);
    const h = Math.round(p.mediaH * scaleToFit);
    return `
      <div class="preview-page" style="width:${w}px;height:${h}px">
        <img src="${p.item.previewImage || p.item.thumb}" style="
          left:${(p.drawX / p.mediaW) * 100}%;
          top:${(p.drawY / p.mediaH) * 100}%;
          width:${(p.drawW / p.mediaW) * 100}%;
          height:${(p.drawH / p.mediaH) * 100}%;
          box-shadow:0 1px 5px rgba(15,36,87,0.16);" alt="" />
      </div>
      <div class="preview-label">第 ${i + 1} 页 · ${Math.round(p.mediaW)} × ${Math.round(p.mediaH)} pt</div>`;
  }).join('');

  area.innerHTML = `<div class="preview-scroll" id="previewScroll">${html}</div>`;

  // 异步计算真实输出体积
  buildPreviewPDF();
}

async function buildPreviewPDF() {
  const m = state.merge;
  const token = ++m.seq;

  try {
    const pages = [];
    for (const item of m.items) {
      const rendered = await window.ImageEngine.renderForPDF(item, {
        maxPixel: 3200,
        quality: m.quality,
        compress: m.compress
      });
      if (token !== m.seq) return; // 已被新的渲染取代

      const geo = computeGeometry(item);
      pages.push({
        mediaW: geo.mediaW,
        mediaH: geo.mediaH,
        drawX: geo.drawX,
        drawY: geo.drawY,
        drawW: geo.drawW,
        drawH: geo.drawH,
        mime: rendered.mime,
        bytes: rendered.bytes
      });
    }

    const res = await window.api.buildPDF({
      pages,
      title: suggestedPDFName().replace(/\.pdf$/i, '')
    });

    if (token !== m.seq) return;

    if (res.ok) {
      m.previewBytes = res.size;
    } else {
      m.previewBytes = 0;
    }
  } catch (err) {
    m.previewBytes = 0;
  } finally {
    if (token === m.seq) {
      m.busy = false;
      $('#previewBusy').style.display = 'none';
      renderMergeStats();
    }
  }
}

function computeGeometry(item) {
  const m = state.merge;
  const margin = m.margin;
  let mediaW;
  let mediaH;

  if (m.pageSize === 'a4' || m.pageSize === 'letter') {
    const base = m.pageSize === 'a4' ? { w: 595.28, h: 841.89 } : { w: 612, h: 792 };
    const landscape = item.width > item.height;
    mediaW = landscape ? base.h : base.w;
    mediaH = landscape ? base.w : base.h;
  } else {
    const longEdge = Math.max(item.width, item.height);
    const target = Math.min(Math.max(longEdge, 480), 842);
    const scale = target / Math.max(longEdge, 1);
    mediaW = item.width * scale + margin * 2;
    mediaH = item.height * scale + margin * 2;
  }

  const boxW = mediaW - margin * 2;
  const boxH = mediaH - margin * 2;
  const fitScale = Math.min(boxW / item.width, boxH / item.height);
  const drawW = item.width * fitScale;
  const drawH = item.height * fitScale;

  return {
    mediaW,
    mediaH,
    drawW,
    drawH,
    drawX: (mediaW - drawW) / 2,
    // PDF 原点在左下角
    drawY: (mediaH - drawH) / 2
  };
}

function suggestedPDFName() {
  if (state.merge.items.length) {
    const first = window.ImageEngine.baseName(state.merge.items[0].path);
    return `${first}_合并.pdf`;
  }
  return '图片合并.pdf';
}

function renderMerge() {
  renderMergeList();
  renderMergeStats();
}

/* 导入 */
async function addMergePaths(paths) {
  const m = state.merge;
  const expanded = [];
  for (const p of paths) {
    const st = await window.api.stat(p);
    if (st && st.isDirectory) {
      expanded.push(...await window.api.listImages(p));
    } else if (st && !st.isDirectory) {
      expanded.push(p);
    }
  }

  const existing = new Set(m.items.map((i) => i.path));
  const fresh = expanded.filter((p) => !existing.has(p));
  if (!fresh.length) {
    if (expanded.length) showToast('这些图片已在队列中');
    return;
  }

  let added = 0;
  for (const p of fresh) {
    try {
      const info = await window.ImageEngine.probe(p, { preview: true });
      m.items.push({ ...info, id: `${Date.now()}-${added}` });
      added += 1;
    } catch (err) {
      console.warn('跳过无法解码的图片', p, err.message);
    }
  }

  if (m.sortMode !== 'manual') applyMergeSort();
  renderMerge();
  schedulePreview();
  if (added) showToast(`已添加 ${added} 张图片`);
}

function applyMergeSort() {
  const m = state.merge;
  const dir = m.sortMode === 'desc' ? -1 : 1;
  m.items.sort((a, b) => compareNatural(a.name, b.name) * dir);
}

async function addMergeImages() {
  const paths = await window.api.pickImages('merge');
  if (paths.length) addMergePaths(paths);
}

/* 导出 PDF */
async function exportMergePDF() {
  const m = state.merge;
  if (!m.items.length) return;

  const target = await window.api.savePDF(suggestedPDFName());
  if (!target) return;

  const pages = [];
  for (const item of m.items) {
    const rendered = await window.ImageEngine.renderForPDF(item, {
      maxPixel: 3200,
      quality: m.quality,
      compress: m.compress
    });
    const geo = computeGeometry(item);
    pages.push({
      mediaW: geo.mediaW,
      mediaH: geo.mediaH,
      drawX: geo.drawX,
      drawY: geo.drawY,
      drawW: geo.drawW,
      drawH: geo.drawH,
      mime: rendered.mime,
      bytes: rendered.bytes
    });
  }

  const res = await window.api.buildPDF({
    pages,
    title: window.ImageEngine.baseName(target),
    outputPath: target
  });

  if (res.ok) {
    m.lastExport = target;
    showToast(`已导出 ${target.split(/[\\/]/).pop()}（${fmtBytes(res.size)}）`);
    $('#mergeLastExport').style.display = 'flex';
    $('#mergeLastExport').innerHTML = `<span style="width:9.5px;height:9.5px;display:inline-flex">${iconSVG('clock', { size: 10 })}</span>
      <span>上次导出 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>`;
  } else {
    showToast(`导出失败：${res.error}`);
  }
}

/* ============================================================
   压缩页
   ============================================================ */

function renderCompressStats() {
  const c = state.compress;
  const total = c.items.reduce((s, i) => s + i.size, 0);
  const est = c.items.reduce((s, i) => s + (i.estSize ?? i.size), 0);
  const save = total > 0 ? (1 - est / total) * 100 : 0;
  const saveText = !c.items.length ? '—' : Math.abs(save) < 0.5 ? '持平' : save > 0 ? `−${Math.round(save)}%` : '增加';

  const formats = {};
  c.items.forEach((i) => { formats[i.formatLabel] = (formats[i.formatLabel] || 0) + 1; });
  const fmtText = Object.entries(formats).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([k, v]) => `${k} ${v}`).join(' · ') || '支持 JPG / PNG / GIF / SVG';

  const okCount = c.items.filter((i) => i.estSize != null && i.estSize <= i.size).length;

  $('#compressStats').innerHTML = [
    statCard('photo-stack', '待压缩图片', String(c.items.length), '张', fmtText),
    statCard('drive', '源体积', fmtBytes(total), '', '原始文件总大小'),
    statCard('arrow-down-circle', '预计输出', c.items.length ? fmtBytes(est) : '—', '',
      c.limitSize ? `单张≤${c.targetKB} KB` : '按当前强度估算', c.busy ? 0.5 : null),
    statCard('percent', '预计节省', saveText, '',
      c.items.length ? `${c.items.length} 张中 ${okCount} 张可减小` : '导入后自动试算')
  ].join('');

  $('#compressCount').textContent = c.items.length;
  $('#settingsEstimate').textContent = c.items.length ? fmtBytes(est) : '—';
  $('#settingsSaving').textContent = saveText;
  $('#compressFootPath').textContent = c.outDir || '';
  $('#compressExportBtn').disabled = !c.items.length || c.busy;
  $('#settingsExportBtn').disabled = !c.items.length || c.busy;
  $('#estimateStatus').style.display = c.busy ? 'flex' : 'none';

  renderSideSummary();
}

function renderCompressList() {
  const wrap = $('#compressListWrap');
  const c = state.compress;

  if (!c.items.length) {
    wrap.innerHTML = `
      <div class="empty-box">
        <div class="empty-icon">${iconSVG('compress', { size: 26 })}</div>
        <div class="empty-title">把图片拖到这里批量压缩</div>
        <div class="empty-sub">支持 JPG、PNG、GIF、SVG、HEIC、TIFF、BMP、WebP</div>
        <button class="btn" id="emptyCompressBtn">${iconSVG('folder', { size: 13 })}选择图片…</button>
      </div>`;
    $('#emptyCompressBtn').onclick = addCompressImages;
    return;
  }

  wrap.innerHTML = `<div class="list-scroll" id="compressScroll"></div>`;
  const scroll = $('#compressScroll');

  c.items.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'qrow';

    const est = item.estSize;
    const saved = est == null || !item.size ? null : (1 - est / item.size) * 100;
    const cls = saved == null ? 'same' : Math.abs(saved) < 0.5 ? 'same' : saved > 0 ? 'good' : 'bad';
    const pctText = saved == null ? '' : Math.abs(saved) < 0.5 ? '持平' : saved > 0 ? `−${Math.round(saved)}%` : '增加';

    const dimText = item.estWidth && item.estHeight
      && (Math.abs(item.estWidth - item.width) > 2 || Math.abs(item.estHeight - item.height) > 2)
      ? `${item.width} × ${item.height} → ${item.estWidth} × ${item.estHeight}`
      : `${item.width} × ${item.height}`;

    row.innerHTML = `
      <span class="qrow-index">${String(index + 1).padStart(2, '0')}</span>
      ${item.thumb
        ? `<img class="qrow-thumb" src="${item.thumb}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'qrow-thumb ph',innerHTML:window.iconSVG('photo', { size: 15 })}))" />`
        : `<span class="qrow-thumb ph">${iconSVG('photo', { size: 15 })}</span>`}
      <div class="qrow-body">
        <div class="qrow-name-row">
          <span class="qrow-name">${esc(item.name)}</span>
          ${item.isVector ? '<span class="chip">矢量</span>' : ''}
          ${item.animated ? '<span class="chip">动图</span>' : ''}
        </div>
        <div class="qrow-meta">
          <span>${fmtBytes(item.size)}</span>
          <span class="arrow">${iconSVG('arrow-right', { size: 9 })}</span>
          <span class="est ${cls}">${est == null ? '试算中…' : fmtBytes(est)}</span>
          <span>·</span>
          <span>${dimText}</span>
          ${item.note ? `<span>·</span><span class="note">${esc(item.note)}</span>` : ''}
        </div>
      </div>
      ${pctText ? `<span class="qrow-pct ${cls}">${pctText}</span>` : ''}
      <button class="qrow-del" title="移除">${iconSVG('x', { size: 13 })}</button>`;

    row.querySelector('.qrow-del').onclick = () => {
      c.items = c.items.filter((i) => i.id !== item.id);
      renderCompress();
      scheduleEstimate();
    };
    scroll.appendChild(row);
  });
}

function renderCompress() {
  renderCompressList();
  renderCompressStats();
  $('#compressFootText').textContent = state.compress.items.length
    ? '导出体积为实际编码结果，透明图输出 JPG 时自动补白底'
    : '尚未导入图片';
}

/* 试算 */
let estimateTimer = null;
function scheduleEstimate(delay = 400) {
  clearTimeout(estimateTimer);
  estimateTimer = setTimeout(runEstimate, delay);
}

async function runEstimate() {
  const c = state.compress;
  if (!c.items.length) {
    renderCompressStats();
    return;
  }

  c.busy = true;
  $('#estimateStatus').style.display = 'flex';
  renderCompressStats();

  const token = ++c.seq;
  const options = compressOptions();

  for (const item of c.items) {
    if (token !== c.seq) return;
    try {
      const res = await window.ImageEngine.compress(item, options);
      item.estSize = res.size;
      item.estWidth = res.width;
      item.estHeight = res.height;
      item.note = res.note;
    } catch (err) {
      item.estSize = null;
      item.note = '无法处理';
    }
    if (token !== c.seq) return;
    renderCompressList();
    renderCompressStats();
  }

  if (token === c.seq) {
    c.busy = false;
    $('#estimateStatus').style.display = 'none';
    renderCompressStats();
  }
}

function compressOptions() {
  const c = state.compress;
  return {
    quality: c.quality,
    maxEdge: c.maxEdge,
    limitSize: c.limitSize,
    targetKB: c.targetKB,
    format: c.format
  };
}

/* 导入压缩图片 */
async function addCompressPaths(paths) {
  const c = state.compress;
  const expanded = [];
  for (const p of paths) {
    const st = await window.api.stat(p);
    if (st && st.isDirectory) expanded.push(...await window.api.listImages(p));
    else if (st && !st.isDirectory) expanded.push(p);
  }

  const existing = new Set(c.items.map((i) => i.path));
  const fresh = expanded.filter((p) => !existing.has(p)).sort(compareNatural);
  if (!fresh.length) {
    if (expanded.length) showToast('这些图片已在列表中');
    return;
  }

  let added = 0;
  for (const p of fresh) {
    try {
      const info = await window.ImageEngine.probe(p);
      c.items.push({
        ...info,
        id: `${Date.now()}-${added}`,
        animated: info.ext === 'gif'
      });
      added += 1;
    } catch (err) {
      console.warn('跳过无法解码的图片', p, err.message);
    }
  }

  renderCompress();
  scheduleEstimate(60);
  if (added) showToast(`已添加 ${added} 张图片`);
}

async function addCompressImages() {
  const paths = await window.api.pickImages('compress');
  if (paths.length) addCompressPaths(paths);
}

/* 命名 */
function namingFileName(item, index, ext) {
  const n = state.compress.naming;
  const stem = window.ImageEngine.baseName(item.path);
  const num = String(n.start + index).padStart(Math.max(1, n.pad), '0');
  let base;
  switch (n.mode) {
    case 'keep': base = stem; break;
    case 'suffix': base = stem + n.suffix; break;
    case 'prefix': base = n.prefix + num; break;
    case 'custom': base = (n.base || 'pic') + '_' + num; break;
    default: base = stem;
  }
  return `${base.replace(/\//g, '-')}.${ext}`;
}

function renderNamingFields() {
  const n = state.compress.naming;
  const host = $('#namingFields');
  const sample = state.compress.items[0];
  const sampleExt = state.compress.format !== 'keep'
    ? state.compress.format
    : (sample ? sample.ext : 'jpg');

  if (n.mode === 'suffix') {
    host.innerHTML = `<div class="num-row"><span class="lead">后缀</span>
      <input class="mini-input" id="namingSuffix" style="flex:1;width:auto" value="${esc(n.suffix)}" /></div>`;
    $('#namingSuffix').oninput = (e) => { n.suffix = e.target.value; updateNamingSample(); };
  } else if (n.mode === 'prefix') {
    host.innerHTML = `<div class="num-row"><span class="lead">前缀</span>
      <input class="mini-input" id="namingPrefix" style="flex:1;width:auto" value="${esc(n.prefix)}" /></div>
      ${indexFieldsHTML()}`;
    $('#namingPrefix').oninput = (e) => { n.prefix = e.target.value; updateNamingSample(); };
    bindIndexFields();
  } else if (n.mode === 'custom') {
    host.innerHTML = `<div class="num-row"><span class="lead">名称</span>
      <input class="mini-input" id="namingBase" style="flex:1;width:auto" value="${esc(n.base)}" /></div>
      ${indexFieldsHTML()}`;
    $('#namingBase').oninput = (e) => { n.base = e.target.value; updateNamingSample(); };
    bindIndexFields();
  } else {
    host.innerHTML = '';
  }

  updateNamingSample(sample, sampleExt);
}

function indexFieldsHTML() {
  const n = state.compress.naming;
  return `<div class="num-row">
    <span class="lead" style="width:auto">起始序号</span>
    <input class="mini-input sm" id="namingStart" type="number" min="0" value="${n.start}" />
    <span class="lead" style="width:auto">位数</span>
    <input class="mini-input sm" id="namingPad" type="number" min="1" max="6" value="${n.pad}" />
  </div>`;
}

function bindIndexFields() {
  const n = state.compress.naming;
  const startEl = $('#namingStart');
  const padEl = $('#namingPad');
  if (startEl) startEl.oninput = (e) => { n.start = Math.max(0, parseInt(e.target.value, 10) || 0); updateNamingSample(); };
  if (padEl) padEl.oninput = (e) => { n.pad = Math.min(6, Math.max(1, parseInt(e.target.value, 10) || 1)); updateNamingSample(); };
}

function updateNamingSample(sample, ext) {
  const c = state.compress;
  const item = sample || c.items[0] || { path: 'photo.jpg' };
  const e = ext || (c.format !== 'keep' ? c.format : (item.ext || 'jpg'));
  $('#namingSample').textContent = `示例：${namingFileName(item, 0, e)}`;
}

/* 设置面板渲染 */
function renderSettings() {
  const c = state.compress;

  $$('#presetRow .preset').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === c.preset);
  });

  $('#compressQuality').value = Math.round(c.quality * 100);
  $('#compressQualityVal').textContent = `${Math.round(c.quality * 100)}%`;

  $('#maxEdgeLabel').textContent = c.maxEdge === 0 ? '不限制' : `${c.maxEdge} px`;

  $('#limitSwitch').classList.toggle('on', c.limitSize);
  $('#limitBody').style.display = c.limitSize ? 'flex' : 'none';
  $('#limitOffHint').style.display = c.limitSize ? 'none' : 'block';
  $('#targetKB').value = c.targetKB;
  $$('#quickRow .quick').forEach((b) => {
    b.classList.toggle('active', Math.abs(Number(b.dataset.kb) - c.targetKB) < 0.5);
  });

  $$('#formatRow .fmt').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.format === c.format);
  });

  const formatHint = {
    keep: () => {
      const kinds = new Set(c.items.map((i) => window.ImageEngine.resolveFormat(i, 'keep').toUpperCase()));
      return kinds.size ? `按源文件类型输出：${Array.from(kinds).sort().join(' / ')}` : '按源文件类型输出';
    },
    jpg: () => '有损，体积最小，不支持透明',
    png: () => '无损，保留透明通道',
    webp: () => '高压缩比，支持透明',
    gif: () => '兼容性好，仅 256 色'
  }[c.format];
  $('#formatHint').textContent = formatHint();

  $('#namingLabel').textContent = NAMING_MODES.find((m) => m.id === c.naming.mode).label;
  renderNamingFields();

  const filled = !!c.outDir;
  $('#pathBox').classList.toggle('filled', filled);
  $('#pathText').textContent = filled ? c.outDir.split(/[\\/]/).pop() : '未选择（导出时询问）';
  const full = $('#pathFull');
  full.style.display = filled ? 'block' : 'none';
  full.textContent = c.outDir || '';

}

/* 导出全部压缩图片 */
async function exportCompressed() {
  const c = state.compress;
  if (!c.items.length || c.busy) return;

  let dir = c.outDir;
  if (!dir) {
    dir = await window.api.pickDirectory('选择导出文件夹');
    if (!dir) return;
    c.outDir = dir;
    renderSettings();
  }

  c.busy = true;
  renderCompressStats();

  const options = compressOptions();
  const used = new Set();
  let written = 0;
  let totalBytes = 0;
  const failures = [];

  for (const [index, item] of c.items.entries()) {
    try {
      const res = await window.ImageEngine.compress(item, options);
      const ext = res.format;
      let name = namingFileName(item, index, ext);

      // 同名去重：批次内 + 磁盘已存在都要避开，避免相互覆盖
      let finalPath = window.ImageEngine.joinPath(dir, name);
      if (used.has(finalPath.toLowerCase()) || await window.api.exists(finalPath)) {
        const stem = name.slice(0, name.length - ext.length - 1);
        let counter = 2;
        while (true) {
          const candidate = `${stem}-${counter}.${ext}`;
          const candidatePath = window.ImageEngine.joinPath(dir, candidate);
          if (!used.has(candidatePath.toLowerCase()) && !await window.api.exists(candidatePath)) {
            finalPath = candidatePath;
            name = candidate;
            break;
          }
          counter += 1;
        }
      }

      await window.api.writeFile(finalPath, res.bytes);
      used.add(finalPath.toLowerCase());
      written += 1;
      totalBytes += res.size;
    } catch (err) {
      failures.push(`${item.name}：${err.message}`);
    }
  }

  c.busy = false;
  renderCompressStats();

  if (failures.length) {
    showToast(`已导出 ${written} 个，${failures.length} 个失败`);
  } else {
    showToast(`已导出 ${written} 个文件（${fmtBytes(totalBytes)}）`, 'compress');
    $('#sideToast').innerHTML = `<div class="toast-card">
      <div class="toast-line">${iconSVG('check', { size: 12 })}<span>已导出 ${written} 个文件（${fmtBytes(totalBytes)}）</span></div>
      <button class="toast-action" id="openOutDir">打开文件夹</button>
    </div>`;
    $('#openOutDir').onclick = () => window.api.openPath(dir);
  }
}

/* ============================================================
   拖拽与事件绑定
   ============================================================ */

let dragDepth = 0;
function bindDrop() {
  const overlay = $('#dropOverlay');

  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
    if (dragId) return; // 内部排序不显示
    dragDepth += 1;
    overlay.classList.add('show');
    $('#dropText').textContent = state.page === 'merge' ? '松开即可添加图片' : '松开即可加入压缩队列';
  });

  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });

  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) overlay.classList.remove('show');
  });

  window.addEventListener('drop', async (e) => {
    if (!e.dataTransfer) return;
    const files = Array.from(e.dataTransfer.files || []);
    if (!files.length) return;

    e.preventDefault();
    dragDepth = 0;
    overlay.classList.remove('show');

    const paths = files
      .map((f) => window.api.pathForFile(f))
      .filter((p) => p && window.api.isImagePath(p));

    // 拖入文件夹也允许
    const dirs = [];
    for (const f of files) {
      const p = window.api.pathForFile(f);
      if (p) {
        const st = await window.api.stat(p);
        if (st && st.isDirectory) dirs.push(p);
      }
    }

    const all = [...paths, ...dirs];
    if (!all.length) return;

    if (state.page === 'viewer') addViewerPaths(all);
    else if (state.page === 'craft') addCraftPaths(all);
    else if (state.page === 'batch') addBatchPaths(all);
    else if (state.page === 'merge') addMergePaths(all);
    else addCompressPaths(all);
  });
}

function bindMergeEvents() {
  $('#mergeAddBtn').onclick = addMergeImages;
  $('#mergeAddBtn2').onclick = addMergeImages;
  $('#mergeExportBtn').onclick = exportMergePDF;

  // 批量选择
  $('#mergeSelectToggle').onclick = () => setSelecting(!state.merge.selecting);
  $('#mergeSelectAll').onchange = (e) => {
    const m = state.merge;
    if (e.target.checked) m.items.forEach((i) => m.selected.add(i.id));
    else m.selected.clear();
    m.lastClicked = null;
    renderMergeList();
  };
  $('#mergeDeleteSelected').onclick = deleteSelected;
  $('#mergeCancelSelect').onclick = () => setSelecting(false);

  $('#mergeOpenBtn').onclick = async () => {
    if (!state.merge.lastExport) {
      showToast('请先导出一次 PDF');
      return;
    }
    window.api.openPath(state.merge.lastExport);
  };

  $('#mergeSortBtn').onclick = (e) => {
    showMenu(e.currentTarget, [
      { label: '文件名 A → Z', action: () => { state.merge.sortMode = 'asc'; applyMergeSort(); renderMerge(); schedulePreview(); } },
      { label: '文件名 Z → A', action: () => { state.merge.sortMode = 'desc'; applyMergeSort(); renderMerge(); schedulePreview(); } },
      { label: '自定义顺序', action: () => { state.merge.sortMode = 'manual'; updateSortLabel(); } }
    ]);
    updateSortLabel();
  };

  $$('#pageSizeSeg button').forEach((btn) => {
    btn.onclick = () => {
      $$('#pageSizeSeg button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.merge.pageSize = btn.dataset.size;
      renderMergeStats();
      schedulePreview();
    };
  });

  $('#marginRange').oninput = (e) => {
    state.merge.margin = Number(e.target.value);
    $('#marginVal').textContent = `${state.merge.margin} pt`;
    updatePreviewFoot();
    schedulePreview();
  };

  $('#pdfCompressSwitch').onclick = () => {
    const m = state.merge;
    m.compress = !m.compress;
    $('#pdfCompressSwitch').classList.toggle('on', m.compress);
    $('#qualityGroup').style.opacity = m.compress ? '1' : '0.5';
    $('#qualityRange').disabled = !m.compress;
    updatePreviewFoot();
    schedulePreview();
  };

  $('#qualityRange').oninput = (e) => {
    state.merge.quality = Number(e.target.value) / 100;
    $('#qualityVal').textContent = `${e.target.value}%`;
    updatePreviewFoot();
    schedulePreview();
  };

  updatePreviewFoot();
}

function updateSortLabel() {
  const map = { asc: '名称升序', desc: '名称降序', manual: '自定义顺序' };
  $('#mergeSortLabel').textContent = map[state.merge.sortMode];
}

function updatePreviewFoot() {
  const m = state.merge;
  const sizeText = { fit: '自适应图片', a4: 'A4', letter: 'Letter' }[m.pageSize];
  const compressText = m.compress ? `压缩 ${Math.round(m.quality * 100)}%` : '原图质量';
  $('#mergePreviewFoot').textContent = `${sizeText} · 边距 ${m.margin} pt · ${compressText}`;
}

function bindCompressEvents() {
  $('#compressAddBtn').onclick = addCompressImages;
  $('#compressAddBtn2').onclick = addCompressImages;
  $('#compressExportBtn').onclick = exportCompressed;
  $('#settingsExportBtn').onclick = exportCompressed;

  $('#compressClearBtn').onclick = () => {
    if (!state.compress.items.length) return;
    state.compress.items = [];
    renderCompress();
    renderSettings();
  };

  $$('#presetRow .preset').forEach((btn) => {
    btn.onclick = () => {
      const c = state.compress;
      c.preset = btn.dataset.preset;
      c.quality = PRESETS[c.preset].quality;
      c.maxEdge = PRESETS[c.preset].maxEdge;
      renderSettings();
      renderCompressStats();
      scheduleEstimate(80);
    };
  });

  $('#compressQuality').oninput = (e) => {
    const c = state.compress;
    c.quality = Number(e.target.value) / 100;
    c.preset = matchPreset();
    renderSettings();
    scheduleEstimate();
  };

  $('#maxEdgeBtn').onclick = (e) => {
    showMenu(e.currentTarget, MAX_EDGE_OPTIONS.map((v) => ({
      label: v === 0 ? '不限制' : `${v} px`,
      action: () => {
        state.compress.maxEdge = v;
        state.compress.preset = matchPreset();
        renderSettings();
        scheduleEstimate(80);
      }
    })));
  };

  $('#limitSwitch').onclick = () => {
    const c = state.compress;
    c.limitSize = !c.limitSize;
    renderSettings();
    scheduleEstimate(80);
  };

  $('#targetKB').oninput = (e) => {
    const c = state.compress;
    c.targetKB = Math.max(8, Number(e.target.value) || 8);
    $$('#quickRow .quick').forEach((b) => {
      b.classList.toggle('active', Math.abs(Number(b.dataset.kb) - c.targetKB) < 0.5);
    });
  };
  $('#targetKB').onchange = () => scheduleEstimate(80);

  $$('#quickRow .quick').forEach((btn) => {
    btn.onclick = () => {
      state.compress.targetKB = Number(btn.dataset.kb);
      renderSettings();
      scheduleEstimate(80);
    };
  });

  $$('#formatRow .fmt').forEach((btn) => {
    btn.onclick = () => {
      state.compress.format = btn.dataset.format;
      renderSettings();
      scheduleEstimate(80);
    };
  });

  $('#namingBtn').onclick = (e) => {
    showMenu(e.currentTarget, NAMING_MODES.map((m) => ({
      label: m.label,
      action: () => {
        state.compress.naming.mode = m.id;
        renderSettings();
        scheduleEstimate(80);
      }
    })));
  };

  $('#pickPathBtn').onclick = async () => {
    const dir = await window.api.pickDirectory('选择导出文件夹');
    if (dir) {
      state.compress.outDir = dir;
      renderSettings();
      renderCompressStats();
    }
  };

  $('#defaultPathBtn').onclick = () => {
    state.compress.outDir = state.compress.defaultDir;
    renderSettings();
    renderCompressStats();
  };

  $('#settingsReset').onclick = () => {
    const c = state.compress;
    c.preset = 'standard';
    c.quality = PRESETS.standard.quality;
    c.maxEdge = PRESETS.standard.maxEdge;
    c.limitSize = false;
    c.targetKB = 300;
    c.format = 'keep';
    c.naming = { mode: 'suffix', suffix: '_compressed', prefix: 'compressed_', base: 'pic', start: 1, pad: 2 };
    renderSettings();
    renderCompressStats();
    scheduleEstimate(80);
  };
}

function matchPreset() {
  const c = state.compress;
  for (const [key, val] of Object.entries(PRESETS)) {
    if (Math.abs(val.quality - c.quality) < 0.005 && val.maxEdge === c.maxEdge) return key;
  }
  return '';
}

/* ---------------------------------------------------------- 弹出菜单 */

function showMenu(anchor, items) {
  const menu = $('#ctxMenu');
  menu.innerHTML = items.map((it, i) =>
    `<button class="ctx-item" data-idx="${i}">${esc(it.label)}</button>`).join('');
  menu.classList.add('show');

  const rect = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = rect.left;
  let top = rect.bottom + 4;
  if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
  if (top + mh > window.innerHeight - 8) top = rect.top - mh - 4;
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;

  menu.querySelectorAll('.ctx-item').forEach((btn) => {
    btn.onclick = () => {
      hideMenu();
      items[Number(btn.dataset.idx)].action();
    };
  });

  setTimeout(() => {
    document.addEventListener('click', hideMenu, { once: true });
  }, 0);
}

function hideMenu() {
  $('#ctxMenu').classList.remove('show');
}

/* ---------------------------------------------------------- 菜单事件 */

function bindAppMenu() {
  window.api.onMenu((channel) => {
    switch (channel) {
      case 'menu:add-viewer':
        switchPage('viewer');
        addViewerImages();
        break;
      case 'menu:add-merge':
        switchPage('merge');
        addMergeImages();
        break;
      case 'menu:add-compress':
        switchPage('compress');
        addCompressImages();
        break;
      case 'menu:export-pdf':
        switchPage('merge');
        exportMergePDF();
        break;
      case 'menu:export-compress':
        switchPage('compress');
        exportCompressed();
        break;
      case 'menu:clear':
        if (state.page === 'viewer') {
          if (window.Viewer) window.Viewer.clear();
        } else if (state.page === 'merge') {
          state.merge.items = [];
          renderMerge();
          schedulePreview();
        } else if (state.page === 'compress') {
          state.compress.items = [];
          renderCompress();
          renderSettings();
        }
        break;
      case 'menu:page-viewer':
        switchPage('viewer');
        break;
      case 'menu:page-craft':
        switchPage('craft');
        break;
      case 'menu:page-batch':
        switchPage('batch');
        break;
      case 'menu:page-merge':
        switchPage('merge');
        break;
      case 'menu:page-compress':
        switchPage('compress');
        break;
      case 'menu:check-update':
        runUpdateCheck(true);
        break;
      default:
        break;
    }
  });

  window.api.onFilesOpened((files) => {
    if (state.page === 'viewer') addViewerPaths(files);
    else if (state.page === 'craft') addCraftPaths(files);
    else if (state.page === 'batch') addBatchPaths(files);
    else if (state.page === 'merge') addMergePaths(files);
    else addCompressPaths(files);
  });
}


/* ---------------------------------------------------------- 全局键盘 */

function bindKeyboard() {
  window.addEventListener('keydown', (e) => {
    // 输入框内不拦截
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;

    // 幻灯片优先处理
    if (state.slideshow && state.slideshow.open) {
      handleSlideshowKey(e);
      return;
    }

    if (state.page === 'merge' && state.merge.selecting) {
      if (e.key === 'Escape') { setSelecting(false); e.preventDefault(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && state.merge.selected.size) {
        deleteSelected();
        e.preventDefault();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        state.merge.items.forEach((i) => state.merge.selected.add(i.id));
        renderMergeList();
        e.preventDefault();
        return;
      }
    }

    if (state.page === 'viewer' && state.viewer.items.length) {
      if (e.key === 'ArrowLeft') { viewerStep(-1); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { viewerStep(1); e.preventDefault(); }
      else if (e.key === '+' || e.key === '=') { viewerZoomBy(1.2); e.preventDefault(); }
      else if (e.key === '-' || e.key === '_') { viewerZoomBy(1 / 1.2); e.preventDefault(); }
      else if (e.key === '0') { viewerFit(); e.preventDefault(); }
      else if (e.key === '1') { viewerActualSize(); e.preventDefault(); }
      else if (e.key.toLowerCase() === 'r') { viewerRotate(); e.preventDefault(); }
      else if (e.key === ' ') { openSlideshow(); e.preventDefault(); }
    }
  });
}

/* ---------------------------------------------------------- 版本更新 */

/** 把 "1.5.0" 归一成可比较的数组 */
function verParts(v) {
  const m = String(v || '').replace(/^v/i, '').match(/^(\d+)\.?(\d+)?\.?(\d+)?/);
  return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : [0, 0, 0];
}

/** 渲染更新结果到侧栏 */
function renderUpdate(info) {
  const pill = $('#updatePill');
  const label = $('#versionLabel');
  if (!pill || !label) return;

  label.classList.remove('checking');
  label.textContent = `Version ${info.current || state.appInfo?.version || ''}`;

  if (info.hasUpdate) {
    pill.style.display = 'block';
    pill.dataset.state = 'update';
    pill.textContent = `发现新版本 ${info.latest} · 前往下载`;
    pill.title = info.publishedAt
      ? `发布于 ${new Date(info.publishedAt).toLocaleString('zh-CN')}`
      : '';
    pill.onclick = () => window.api.openRelease(info.url);
    return;
  }

  if (info.error) {
    pill.style.display = 'block';
    pill.dataset.state = 'error';
    pill.textContent = '更新检查失败 · 点击重试';
    pill.title = info.error;
    pill.onclick = () => runUpdateCheck(true);
    return;
  }

  pill.style.display = 'none';
}

/** 执行一次更新检查 */
async function runUpdateCheck(force = false) {
  const label = $('#versionLabel');
  const pill = $('#updatePill');
  if (!window.api.checkUpdate) return;

  if (force) {
    label.classList.add('checking');
    label.textContent = '正在检查更新…';
    if (pill) pill.style.display = 'none';
  }

  try {
    const res = await window.api.checkUpdate({ force });
    state.update = res;
    renderUpdate(res);
  } catch (err) {
    label.classList.remove('checking');
    label.textContent = `Version ${state.appInfo?.version || ''}`;
    if (pill) {
      pill.style.display = 'block';
      pill.dataset.state = 'error';
      pill.textContent = '更新检查失败 · 点击重试';
      pill.title = err.message;
      pill.onclick = () => runUpdateCheck(true);
    }
  }
}

/* ---------------------------------------------------------- 启动 */

async function boot() {
  const info = await window.api.appInfo();
  state.appInfo = info;
  state.compress.defaultDir = info.downloads || info.home;

  document.body.classList.add(`platform-${info.platform}`);
  $('#versionLabel').textContent = `Version ${info.version}`;
  $('#versionLabel').onclick = () => runUpdateCheck(true);

  hydrateIcons();

  $$('.nav-item').forEach((btn) => {
    btn.onclick = () => switchPage(btn.dataset.page);
  });

  bindDrop();
  bindMergeEvents();
  bindCompressEvents();
  bindAppMenu();
  bindKeyboard();

  if (window.Viewer) {
    window.Viewer.bind();
    window.Viewer.bindSlideshow();
    window.Viewer.renderSide();
  }

  if (window.Craft) {
    window.Craft.bind();
    window.Craft.render();
  }

  if (window.Batch) {
    window.Batch.bind();
    window.Batch.render();
  }

  renderMerge();
  renderCompress();
  renderSettings();
  updateSortLabel();
  renderSideSummary();

  // 窗口尺寸变化时重排预览
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.page === 'merge' && state.merge.items.length) renderPreview();
      if (state.page === 'viewer' && window.Viewer) window.Viewer.onResize();
    }, 220);
  });

  // 启动后台静默检查更新（不阻塞首屏，失败也不打扰）
  setTimeout(() => runUpdateCheck(false), 1200);
}

document.addEventListener('DOMContentLoaded', boot);
