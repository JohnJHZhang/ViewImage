'use strict';

/* ============================================================
   图片浏览模块
   旋转 / 缩放 / 平移 / 幻灯片播放
   ============================================================ */

const VIEWER_STATE = {
  items: [],
  index: 0,
  mode: 'strip',            // strip | grid | list
  sortKey: 'name',          // name | date | size | type | dimension
  sortAsc: true,
  detailOpen: false,
  editing: false,
  flipH: false,
  enhanced: false,
  selected: new Set(),
  lastClicked: null,
  rotation: 0,          // 0 / 90 / 180 / 270
  zoom: 1,              // 相对"适应窗口"的倍数
  fitScale: 1,          // 适应窗口时图片的 CSS 缩放比
  panX: 0,
  panY: 0,
  fullSrc: null,        // 当前高清图 dataURL
  seq: 0
};

state.viewer = VIEWER_STATE;
state.slideshow = {
  open: false,
  playing: false,
  interval: 3000,
  loop: true,
  rotation: 0,
  timer: null,
  rafId: null,
  startedAt: 0,
  index: 0
};

/* ---------------------------------------------------------- 数据 */

const VIEWER_MIN_ZOOM = 0.1;
const VIEWER_MAX_ZOOM = 8;

function viewerCurrent() {
  return state.viewer.items[state.viewer.index] || null;
}

/** 载入一张图的高清版本（预览图已足够清晰，无则回退缩略图） */
async function viewerLoadImage(item) {
  const v = state.viewer;
  const token = ++v.seq;

  if (!item) {
    v.fullSrc = null;
    $('#viewerImage').style.display = 'none';
    $('#viewerEmpty').style.display = 'flex';
    $('#viewerName').textContent = '未选择图片';
    $('#viewerIndex').style.display = 'none';
    $('#viewerMeta').textContent = '';
    return;
  }

  $('#viewerEmpty').style.display = 'none';
  $('#viewerName').textContent = item.name;
  $('#viewerIndex').style.display = '';
  $('#viewerIndex').textContent = `${v.index + 1} / ${v.items.length}`;
  $('#viewerMeta').textContent =
    `${item.width} × ${item.height} · ${fmtBytes(item.size)} · ${item.formatLabel}`;

  // 优先使用 probe 阶段生成的高清图
  let src = item.previewImage || item.thumb || null;

  // 没有高清图时现场生成一次并缓存
  if (!item.previewImage && item.path) {
    try {
      const probed = await window.ImageEngine.probe(item.path, { preview: true });
      if (token !== v.seq) return;
      if (probed.previewImage) {
        item.previewImage = probed.previewImage;
        src = probed.previewImage;
      }
    } catch {
      /* 保持缩略图 */
    }
  }

  if (token !== v.seq) return;
  v.fullSrc = src;

  const img = $('#viewerImage');
  if (!src) {
    img.style.display = 'none';
    $('#viewerEmpty').style.display = 'flex';
    return;
  }

  await new Promise((resolve) => {
    img.onload = resolve;
    img.onerror = resolve;
    img.src = src;
  });
  if (token !== v.seq) return;

  img.style.display = 'block';
  viewerResetView();
}

/* ---------------------------------------------------------- 视图变换 */

function viewerStageRect() {
  const stage = $('#viewerStage');
  return stage.getBoundingClientRect();
}

/** 计算"适应窗口"的缩放比 */
function viewerComputeFit() {
  const img = $('#viewerImage');
  const stage = viewerStageRect();
  const natW = img.naturalWidth || 1;
  const natH = img.naturalHeight || 1;
  const rotated = state.viewer.rotation % 180 !== 0;
  const w = rotated ? natH : natW;
  const h = rotated ? natW : natH;
  const pad = 32; // 留白
  const scale = Math.min((stage.width - pad) / w, (stage.height - pad) / h);
  return Math.max(0.01, Math.min(scale, 6));
}

function viewerApply() {
  const v = state.viewer;
  const img = $('#viewerImage');
  if (!img || img.style.display === 'none') return;

  const total = v.fitScale * v.zoom;
  const flip = v.flipH ? -1 : 1;
  img.style.transform =
    `translate(${v.panX}px, ${v.panY}px) rotate(${v.rotation}deg) scale(${total * flip}, ${total})`;

  $('#viewerZoom').textContent = `${Math.round(v.zoom * 100)}%`;
}

/** 重置为适应窗口 */
function viewerResetView() {
  const v = state.viewer;
  v.rotation = 0;
  v.zoom = 1;
  v.panX = 0;
  v.panY = 0;
  v.fitScale = viewerComputeFit();
  viewerApply();
}

function viewerFit() {
  const v = state.viewer;
  v.zoom = 1;
  v.panX = 0;
  v.panY = 0;
  v.fitScale = viewerComputeFit();
  viewerApply();
}

function viewerActualSize() {
  const v = state.viewer;
  v.fitScale = viewerComputeFit();
  // 原始大小 = 图片像素 1:1，换算成相对 fitScale 的倍数
  v.zoom = Math.max(VIEWER_MIN_ZOOM, Math.min(VIEWER_MAX_ZOOM, 1 / (v.fitScale || 1)));
  v.panX = 0;
  v.panY = 0;
  viewerApply();
}

function viewerZoomTo(zoom, anchor = null) {
  const v = state.viewer;
  const next = Math.max(VIEWER_MIN_ZOOM, Math.min(VIEWER_MAX_ZOOM, zoom));
  if (Math.abs(next - v.zoom) < 0.0001) return;

  // 以光标（或舞台中心）为锚点缩放，避免视觉跳动
  if (anchor) {
    const stage = viewerStageRect();
    const cx = anchor.x - stage.left - stage.width / 2;
    const cy = anchor.y - stage.top - stage.height / 2;
    const ratio = next / v.zoom;
    v.panX = cx - (cx - v.panX) * ratio;
    v.panY = cy - (cy - v.panY) * ratio;
  }

  v.zoom = next;
  viewerApply();
}

function viewerZoomBy(factor) {
  viewerZoomTo(state.viewer.zoom * factor);
}

function viewerRotate() {
  const v = state.viewer;
  v.rotation = (v.rotation + 90) % 360;
  // 旋转后重新适配，避免超宽图片被裁掉
  v.fitScale = viewerComputeFit();
  v.panX = 0;
  v.panY = 0;
  // 旋转回 90/270 时，zoom 保持但适应基准变了，这里统一回到 1 更稳妥
  if (v.zoom !== 1) v.zoom = 1;
  viewerApply();
}

function viewerStep(delta) {
  const v = state.viewer;
  if (!v.items.length) return;

  // 沿当前排序顺序切换，保证"上一张/下一张"与列表显示一致
  const order = viewerSortedIndices();
  const pos = order.indexOf(v.index);
  if (pos < 0) {
    viewerSelect(order[0]);
    return;
  }
  const nextPos = (pos + delta + order.length) % order.length;
  viewerSelect(order[nextPos]);
}

function viewerSelect(index, { keepZoom = false } = {}) {
  const v = state.viewer;
  if (index < 0 || index >= v.items.length) return;
  v.index = index;
  v.rotation = 0;
  v.flipH = false;
  v.enhanced = false;
  $('#viewerEnhanceBtn')?.classList.remove('active');
  if (!keepZoom) {
    v.zoom = 1;
    v.panX = 0;
    v.panY = 0;
  }
  renderViewerThumbs();
  renderViewerSide();
  renderDetail();
  viewerLoadImage(v.items[index]);
}

/* ---------------------------------------------------------- 渲染 */

/** 按当前排序规则返回有序下标数组（不改动原始 items 顺序） */
function viewerSortedIndices() {
  const v = state.viewer;
  const dir = v.sortAsc ? 1 : -1;
  const idx = v.items.map((_, i) => i);

  const key = v.sortKey;
  idx.sort((a, b) => {
    const A = v.items[a];
    const B = v.items[b];
    let r = 0;
    switch (key) {
      case 'date':
        r = (A.mtime || 0) - (B.mtime || 0);
        break;
      case 'size':
        r = (A.size || 0) - (B.size || 0);
        break;
      case 'type':
        r = String(A.ext).localeCompare(String(B.ext));
        break;
      case 'dimension':
        r = (A.width * A.height) - (B.width * B.height);
        break;
      case 'name':
      default:
        r = String(A.name).localeCompare(String(B.name), undefined,
          { numeric: true, sensitivity: 'base' });
    }
    return r * dir;
  });
  return idx;
}

function renderViewerThumbs() {
  const host = $('#viewerThumbs');
  const v = state.viewer;

  $('#viewerCount').textContent = v.items.length;
  host.className = `thumbs-scroll mode-${v.mode}`;
  updateSortLabel();

  if (!v.items.length) {
    host.innerHTML = `<div class="thumbs-empty">暂无图片</div>`;
    $('#thumbsFoot').textContent = '';
    return;
  }

  const order = viewerSortedIndices();
  const curId = (v.items[v.index] || {}).id;

  if (v.mode === 'strip') {
    host.innerHTML = order.map((realIdx, pos) => {
      const item = v.items[realIdx];
      const active = item.id === curId;
      const sel = v.selected.has(item.id);
      return `<div class="thumb-item${active ? ' active' : ''}${sel ? ' checked' : ''}"
                data-idx="${realIdx}" title="${esc(item.name)}">
        <img src="${item.thumb || ''}" alt="" loading="lazy" />
        <span class="tno">${pos + 1}</span>
        ${v.editing ? `<span class="tsel"></span>` : ''}
      </div>`;
    }).join('');
  } else if (v.mode === 'grid') {
    host.innerHTML = `<div class="vgrid">${order.map((realIdx, pos) => {
      const item = v.items[realIdx];
      const active = item.id === curId;
      const sel = v.selected.has(item.id);
      return `<div class="vgrid-item${active ? ' active' : ''}${sel ? ' checked' : ''}"
                data-idx="${realIdx}" title="${esc(item.name)}">
        <img src="${item.thumb || ''}" alt="" loading="lazy" />
        <div class="vgrid-name">${esc(item.name)}</div>
        ${v.editing ? `<span class="tsel"></span>` : ''}
      </div>`;
    }).join('')}</div>`;
  } else {
    host.innerHTML = `<div class="vlist">
      <div class="vlist-head">
        <span class="c-sel"></span>
        <span class="c-name">文件名</span>
        <span class="c-dim">尺寸</span>
        <span class="c-size">体积</span>
        <span class="c-type">格式</span>
      </div>
      ${order.map((realIdx, pos) => {
        const item = v.items[realIdx];
        const active = item.id === curId;
        const sel = v.selected.has(item.id);
        return `<div class="vlist-row${active ? ' active' : ''}${sel ? ' checked' : ''}"
                  data-idx="${realIdx}" title="${esc(item.path)}">
          <span class="c-sel">${v.editing
            ? `<span class="tsel-inline">${sel ? '✓' : ''}</span>`
            : `<span style="color:var(--ink-3);font-family:var(--mono);font-size:9px">${pos + 1}</span>`}</span>
          <span class="c-name"><img class="vlist-thumb" src="${item.thumb || ''}" alt="" loading="lazy" />${esc(item.name)}</span>
          <span class="c-dim">${item.width}×${item.height}</span>
          <span class="c-size">${fmtBytes(item.size)}</span>
          <span class="c-type">${esc(item.formatLabel)}</span>
        </div>`;
      }).join('')}
    </div>`;
  }

  // 绑定点击
  host.querySelectorAll('[data-idx]').forEach((el) => {
    el.onclick = (e) => {
      const realIdx = Number(el.dataset.idx);
      if (state.viewer.editing) {
        toggleViewerSelect(realIdx, e.shiftKey);
        return;
      }
      viewerSelect(realIdx);
    };
  });

  $('#thumbsFoot').textContent = `${v.items.length} 张 · ${fmtBytes(v.items.reduce((a, b) => a + b.size, 0))}`;

  // 滚动到当前项
  const active = host.querySelector('.active');
  if (active && v.mode === 'strip') active.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* ---------------- 编辑与多选 ---------------- */

function toggleViewerSelect(realIdx, shift) {
  const v = state.viewer;
  const item = v.items[realIdx];
  if (!item) return;

  if (shift && v.lastClicked != null) {
    const a = v.lastClicked;
    const b = realIdx;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    for (let i = lo; i <= hi; i++) {
      if (v.items[i]) v.selected.add(v.items[i].id);
    }
  } else {
    if (v.selected.has(item.id)) v.selected.delete(item.id);
    else v.selected.add(item.id);
  }

  v.lastClicked = realIdx;
  renderViewerThumbs();
  updateViewerEditBar();
}

function updateViewerEditBar() {
  const v = state.viewer;
  $('#editBar').classList.toggle('show', v.editing);
  const n = v.selected.size;
  $('#viewerSelCount').textContent = `已选 ${n} / ${v.items.length} 张`;
  const all = $('#viewerSelectAll');
  all.checked = v.items.length > 0 && n === v.items.length;
  all.indeterminate = n > 0 && n < v.items.length;
  $('#editDelete').disabled = n === 0;
}

function setViewerEditing(on) {
  const v = state.viewer;
  v.editing = on;
  if (!on) {
    v.selected.clear();
    v.lastClicked = null;
  }
  $('#viewerEditToggle').classList.toggle('active', on);
  $('#viewerEditToggle').innerHTML = on
    ? `${iconSVG('edit', { size: 13 })}编辑中`
    : `${iconSVG('edit', { size: 13 })}编辑`;
  renderViewerThumbs();
  updateViewerEditBar();
}

/** 对选中图片执行变换（旋转/翻转），直接改写缓存图像 */
async function applyViewerTransform(kind) {
  const v = state.viewer;
  const targets = v.selected.size
    ? v.items.filter((i) => v.selected.has(i.id))
    : (v.items[v.index] ? [v.items[v.index]] : []);

  if (!targets.length) {
    showToast('请先选择图片');
    return;
  }

  for (const item of targets) {
    try {
      await transformItemImage(item, kind);
    } catch (err) {
      console.warn('变换失败', item.name, err.message);
    }
  }

  // 刷新当前大图与缩略图
  if (v.items[v.index]) {
    const cur = v.items[v.index];
    v.fullSrc = cur.previewImage || cur.thumb;
    const img = $('#viewerImage');
    if (img && v.fullSrc) {
      img.src = v.fullSrc;
    }
  }
  renderViewerThumbs();
  renderDetail();
  // 同步顶部标题栏与底部元信息（尺寸已变）
  const cur = v.items[v.index];
  if (cur) {
    $('#viewerMeta').textContent =
      `${cur.width} × ${cur.height} · ${fmtBytes(cur.size)} · ${cur.formatLabel}`;
  }
  renderViewerSide();
  showToast(`已处理 ${targets.length} 张`);
}

/** 用 canvas 实际旋转/翻转图片并回写缩略图与预览 */
async function transformItemImage(item, kind) {
  const decoded = await ImageEngineDecoder(item.path);
  const { image, width, height } = decoded;

  const swap = kind === 'rotateL' || kind === 'rotateR';
  const outW = swap ? height : width;
  const outH = swap ? width : height;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');

  ctx.save();
  if (kind === 'rotateR') {
    ctx.translate(outW, 0);
    ctx.rotate(Math.PI / 2);
  } else if (kind === 'rotateL') {
    ctx.translate(0, outH);
    ctx.rotate(-Math.PI / 2);
  } else if (kind === 'flipH') {
    ctx.translate(outW, 0);
    ctx.scale(-1, 1);
  } else if (kind === 'flipV') {
    ctx.translate(0, outH);
    ctx.scale(1, -1);
  }
  ctx.drawImage(image, 0, 0, width, height);
  ctx.restore();

  // 回写：替换缩略图与预览
  const thumbCanvas = makeScaled(canvas, 200);
  item.thumb = await canvasToBlobURL(thumbCanvas, 'image/jpeg', 0.86);
  const prevCanvas = makeScaled(canvas, 1400);
  item.previewImage = await canvasToBlobURL(prevCanvas, 'image/jpeg', 0.92);
  item.width = outW;
  item.height = outH;

  if (decoded.release) decoded.release();
}

function makeScaled(srcCanvas, longEdge) {
  const scale = Math.min(1, longEdge / Math.max(srcCanvas.width, srcCanvas.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(srcCanvas.width * scale));
  c.height = Math.max(1, Math.round(srcCanvas.height * scale));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, 0, 0, c.width, c.height);
  return c;
}

async function ImageEngineDecoder(path) {
  return await window.ImageEngine.decode(path, { maxPixel: 3000 });
}

/* ---------------- 详情面板 ---------------- */

function renderDetail() {
  const v = state.viewer;
  const panel = $('#detailPanel');
  panel.classList.toggle('show', v.detailOpen);
  $('#viewerDetailToggle').classList.toggle('active', v.detailOpen);

  if (!v.detailOpen) return;

  const item = v.items[v.index];
  const body = $('#detailBody');

  if (!item) {
    body.innerHTML = `<div class="detail-empty">选择一张图片查看详情</div>`;
    return;
  }

  const rows = [
    ['文件名', item.name],
    ['格式', item.formatLabel + (item.isRaw ? '（RAW）' : '')],
    ['尺寸', `${item.width} × ${item.height}`],
    ['像素', `${(item.width * item.height / 1e6).toFixed(2)} MP`],
    ['体积', fmtBytes(item.size)],
    ['路径', item.path]
  ];

  if (item.mtime) {
    rows.splice(5, 0, ['修改时间', new Date(item.mtime).toLocaleString('zh-CN')]);
  }
  if (item.isVector) rows.push(['类型', '矢量图（可无损缩放）']);
  if (item.hasAlpha) rows.push(['透明通道', '支持']);

  body.innerHTML = `
    <div class="detail-thumb"><img src="${item.previewImage || item.thumb || ''}" alt="" /></div>
    ${rows.map(([k, v2]) => `
      <div class="detail-row">
        <span class="dk">${k}</span>
        <span class="dv" title="${esc(v2)}">${esc(v2)}</span>
      </div>`).join('')}
  `;
}

function renderViewerSide() {
  const v = state.viewer;
  const host = $('#sideSummary');
  if (!host) return;
  if (state.page !== 'viewer') { renderSideSummary(); return; }
  const item = viewerCurrent();
  host.innerHTML = `
    <div class="summary-row"><span>图片</span><span class="val">${v.items.length} 张</span></div>
    <div class="summary-row"><span>当前</span><span class="val">${v.items.length ? `${v.index + 1} / ${v.items.length}` : '—'}</span></div>
    <div class="summary-row"><span>尺寸</span><span class="val">${item ? `${item.width} × ${item.height}` : '—'}</span></div>
    <div class="summary-row"><span>体积</span><span class="val">${item ? fmtBytes(item.size) : '—'}</span></div>
  `;
}
/* ---------------------------------------------------------- 添加 / 清空 */

async function addViewerPaths(paths) {
  const v = state.viewer;
  const expanded = [];

  for (const p of paths) {
    const st = await window.api.stat(p);
    if (st && st.isDirectory) expanded.push(...await window.api.listImages(p));
    else if (st && !st.isDirectory) expanded.push(p);
  }

  const existing = new Set(v.items.map((i) => i.path));
  const fresh = expanded.filter((p) => !existing.has(p)).sort(compareNatural);
  if (!fresh.length) {
    if (expanded.length) showToast('这些图片已在列表中');
    return;
  }

  let added = 0;
  for (const p of fresh) {
    try {
      const info = await window.ImageEngine.probe(p, { preview: true });
      const st = await window.api.stat(p);
      v.items.push({ ...info, mtime: st ? st.mtime : 0, id: `view-${Date.now()}-${added}` });
      added += 1;
    } catch (err) {
      console.warn('跳过无法解码的图片', p, err.message);
    }
  }

  if (!v.items.length) return;

  renderViewerThumbs();
  // 首次导入自动定位到第一张
  if (added && v.index === 0 && !v.fullSrc) viewerSelect(0);
  else viewerSelect(Math.min(v.index, v.items.length - 1));

  renderViewerSide();
  if (added) showToast(`已添加 ${added} 张图片`);
}

async function addViewerImages() {
  const paths = await window.api.pickImages('viewer');
  if (paths.length) addViewerPaths(paths);
}

function clearViewer() {
  const v = state.viewer;
  if (!v.items.length) return;
  v.items = [];
  v.index = 0;
  v.fullSrc = null;
  renderViewerThumbs();
  viewerLoadImage(null);
  renderViewerSide();
}

function updateSortLabel() {
  const v = state.viewer;
  const names = { name: '名称', date: '时间', size: '体积', type: '格式', dimension: '尺寸' };
  $('#viewerSortLabel').textContent = `${names[v.sortKey] || '名称'} ${v.sortAsc ? '↑' : '↓'}`;
}

/** 清晰度增强：对当前预览图应用 USM 锐化 */
async function toggleEnhance() {
  const v = state.viewer;
  const item = v.items[v.index];
  if (!item) return;

  v.enhanced = !v.enhanced;

  if (!v.enhanced) {
    // 还原
    const img = $('#viewerImage');
    if (v.fullSrc) img.src = v.fullSrc;
    $('#viewerEnhanceBtn').classList.remove('active');
    showToast('已关闭清晰度增强');
    return;
  }

  const img = $('#viewerImage');
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || item.width;
  canvas.height = img.naturalHeight || item.height;
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);

  window.ImageEngine.unsharpMask(canvas, { amount: 0.75, threshold: 2 });

  const url = await window.ImageEngine.canvasToBlobURL(canvas, 'image/jpeg', 0.94);
  img.src = url;
  $('#viewerEnhanceBtn').classList.add('active');
  showToast('已增强清晰度');
}

/* ---------------------------------------------------------- 交互绑定 */

function bindViewerEvents() {
  $('#viewerAddBtn').onclick = addViewerImages;
  $('#viewerClear').onclick = clearViewer;
  $('#viewerSlideshowBtn').onclick = () => openSlideshow();

  // 视图模式切换
  $$('#viewerModeSeg button').forEach((btn) => {
    btn.onclick = () => {
      $$('#viewerModeSeg button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.viewer.mode = btn.dataset.mode;
      // 网格/列表模式下缩略图区变宽
      $('#thumbsPanel').style.width = btn.dataset.mode === 'strip' ? '132px' : '320px';
      renderViewerThumbs();
    };
  });

  // 排序
  $('#viewerSortBtn').onclick = (e) => {
    const opts = [
      { key: 'name', label: '名称' },
      { key: 'date', label: '修改时间' },
      { key: 'size', label: '体积' },
      { key: 'type', label: '格式' },
      { key: 'dimension', label: '尺寸' }
    ];
    const v = state.viewer;
    showMenu(e.currentTarget, opts.flatMap((o) => ([
      { label: `${o.label} ↑`, action: () => { v.sortKey = o.key; v.sortAsc = true; updateSortLabel(); renderViewerThumbs(); } },
      { label: `${o.label} ↓`, action: () => { v.sortKey = o.key; v.sortAsc = false; updateSortLabel(); renderViewerThumbs(); } }
    ])));
  };

  // 详情面板
  $('#viewerDetailToggle').onclick = () => {
    state.viewer.detailOpen = !state.viewer.detailOpen;
    renderDetail();
  };
  $('#detailClose').onclick = () => {
    state.viewer.detailOpen = false;
    renderDetail();
  };

  // 编辑模式
  $('#viewerEditToggle').onclick = () => setViewerEditing(!state.viewer.editing);
  $('#editDone').onclick = () => setViewerEditing(false);
  $('#viewerSelectAll').onchange = (e) => {
    const v = state.viewer;
    if (e.target.checked) v.items.forEach((i) => v.selected.add(i.id));
    else v.selected.clear();
    v.lastClicked = null;
    renderViewerThumbs();
    updateViewerEditBar();
  };
  $('#editRotateL').onclick = () => applyViewerTransform('rotateL');
  $('#editRotateR').onclick = () => applyViewerTransform('rotateR');
  $('#editFlipH').onclick = () => applyViewerTransform('flipH');
  $('#editFlipV').onclick = () => applyViewerTransform('flipV');
  $('#editDelete').onclick = () => {
    const v = state.viewer;
    const n = v.selected.size;
    if (!n) return;
    v.items = v.items.filter((i) => !v.selected.has(i.id));
    v.selected.clear();
    v.index = Math.min(v.index, Math.max(0, v.items.length - 1));
    renderViewerThumbs();
    updateViewerEditBar();
    if (v.items.length) viewerSelect(v.index);
    else viewerLoadImage(null);
    showToast(`已删除 ${n} 张图片`);
  };

  // 翻转按钮（单张）
  $('#viewerFlipBtn').onclick = () => {
    const v = state.viewer;
    v.flipH = !v.flipH;
    viewerApply();
  };

  // 清晰度增强
  $('#viewerEnhanceBtn').onclick = () => toggleEnhance();

  $('#viewerPrev').onclick = () => viewerStep(-1);
  $('#viewerNext').onclick = () => viewerStep(1);
  $('#viewerZoomIn').onclick = () => viewerZoomBy(1.25);
  $('#viewerZoomOut').onclick = () => viewerZoomBy(1 / 1.25);
  $('#viewerFit').onclick = viewerFit;
  $('#viewerActual').onclick = viewerActualSize;
  $('#viewerRotateBtn').onclick = viewerRotate;
  $('#viewerResetBtn').onclick = viewerResetView;

  const stage = $('#viewerStage');

  // 滚轮缩放（以光标为锚点）
  stage.addEventListener('wheel', (e) => {
    if (!state.viewer.fullSrc) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    viewerZoomTo(state.viewer.zoom * factor, { x: e.clientX, y: e.clientY });
    hideHint();
  }, { passive: false });

  // 拖动平移
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let originX = 0;
  let originY = 0;
  const img = $('#viewerImage');

  const onDown = (e) => {
    if (!state.viewer.fullSrc || e.button !== 0) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    originX = state.viewer.panX;
    originY = state.viewer.panY;
    img.classList.add('grabbing');
    e.preventDefault();
  };

  const onMove = (e) => {
    if (!dragging) return;
    state.viewer.panX = originX + (e.clientX - startX);
    state.viewer.panY = originY + (e.clientY - startY);
    viewerApply();
  };

  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    img.classList.remove('grabbing');
  };

  stage.addEventListener('mousedown', onDown);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);

  // 双击在 适应窗口 / 原始大小 之间切换
  stage.addEventListener('dblclick', (e) => {
    if (!state.viewer.fullSrc) return;
    if (e.target.closest('button')) return;
    if (state.viewer.zoom > 1.02) viewerFit();
    else viewerActualSize();
    hideHint();
  });

  stage.addEventListener('mouseenter', hideHint);
}

let hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  $('#viewerHint').classList.add('hide');
}

/** 窗口尺寸变化后重算适配 */
function viewerOnResize() {
  if (!state.viewer.fullSrc) return;
  const wasFit = Math.abs(state.viewer.zoom - 1) < 0.02;
  state.viewer.fitScale = viewerComputeFit();
  if (wasFit) {
    state.viewer.panX = 0;
    state.viewer.panY = 0;
  }
  viewerApply();
}

/* ============================================================
   幻灯片播放
   ============================================================ */

function openSlideshow(startIndex = null) {
  const v = state.viewer;
  if (!v.items.length) {
    showToast('请先添加图片');
    return;
  }

  const s = state.slideshow;
  s.open = true;
  s.rotation = 0;
  s.index = startIndex == null ? v.index : startIndex;

  const layer = $('#slideshow');
  layer.classList.add('show');
  layer.classList.add('ui-visible');
  // 触发过渡
  requestAnimationFrame(() => layer.classList.add('visible'));

  ssRenderCurrent();
  ssStartAuto();

  // 鼠标静止 2.6 秒后自动隐藏控件
  ssBindAutoHide();
}

function closeSlideshow() {
  const s = state.slideshow;
  s.open = false;
  s.playing = false;
  clearInterval(s.timer);
  s.timer = null;
  cancelAnimationFrame(s.rafId);

  const layer = $('#slideshow');
  layer.classList.remove('visible');
  setTimeout(() => {
    layer.classList.remove('show');
    layer.classList.remove('ui-visible');
  }, 200);

  ssUpdatePlayButton();
}

function ssRenderCurrent() {
  const s = state.slideshow;
  const v = state.viewer;
  const item = v.items[s.index];
  if (!item) return;

  const img = $('#ssImage');
  img.style.transform = `rotate(${s.rotation}deg)`;
  img.src = item.previewImage || item.thumb || '';

  $('#ssTitle').textContent = item.name;
  $('#ssCounter').textContent = `${s.index + 1} / ${v.items.length}`;

  // 预载下一张
  const next = v.items[(s.index + 1) % v.items.length];
  if (next && next.thumb) {
    const pre = new Image();
    pre.src = next.previewImage || next.thumb;
  }
}

function ssNext(delta = 1) {
  const s = state.slideshow;
  const total = state.viewer.items.length;
  if (!total) return;

  const next = s.index + delta;

  if (!s.loop) {
    if (next >= total) {
      // 到末尾停止
      s.playing = false;
      clearInterval(s.timer);
      s.timer = null;
      ssUpdatePlayButton();
      return;
    }
    if (next < 0) return;
    s.index = next;
  } else {
    s.index = (next + total) % total;
  }

  s.rotation = 0;
  ssRenderCurrent();
  if (s.playing) ssRestartTimer();
}

function ssRestartTimer() {
  const s = state.slideshow;
  clearInterval(s.timer);
  s.startedAt = Date.now();
  s.timer = setInterval(() => {
    if (!s.open || !s.playing) return;
    ssNext(1);
  }, s.interval);
  ssAnimateProgress();
}

function ssAnimateProgress() {
  const s = state.slideshow;
  cancelAnimationFrame(s.rafId);
  const fill = $('#ssProgress');

  const tick = () => {
    if (!s.open) return;
    if (!s.playing) {
      fill.style.width = '0%';
      return;
    }
    const elapsed = Date.now() - s.startedAt;
    const pct = Math.min(100, (elapsed / s.interval) * 100);
    fill.style.width = `${pct}%`;
    if (pct < 100) s.rafId = requestAnimationFrame(tick);
  };
  tick();
}

function ssStartAuto() {
  const s = state.slideshow;
  s.playing = true;
  ssUpdatePlayButton();
  ssRestartTimer();
}

function ssTogglePlay() {
  const s = state.slideshow;
  s.playing = !s.playing;
  if (s.playing) ssRestartTimer();
  else {
    clearInterval(s.timer);
    s.timer = null;
    cancelAnimationFrame(s.rafId);
    $('#ssProgress').style.width = '0%';
  }
  ssUpdatePlayButton();
}

function ssUpdatePlayButton() {
  const btn = $('#ssPlay');
  if (!btn) return;
  const playing = state.slideshow.playing;
  btn.innerHTML = playing ? iconSVG('pause', { size: 14 }) : iconSVG('play', { size: 14 });
  btn.title = playing ? '暂停 (空格)' : '播放 (空格)';
}

let ssHideTimer = null;
function ssBindAutoHide() {
  const layer = $('#slideshow');

  const showUI = () => {
    layer.classList.add('ui-visible');
    clearTimeout(ssHideTimer);
    ssHideTimer = setTimeout(() => {
      if (state.slideshow.playing) layer.classList.remove('ui-visible');
    }, 2600);
  };

  layer.onmousemove = showUI;
  layer.onmouseenter = showUI;
  showUI();
}

function handleSlideshowKey(e) {
  const s = state.slideshow;
  if (e.key === 'Escape') { closeSlideshow(); e.preventDefault(); return; }
  if (e.key === 'ArrowLeft') { ssNext(-1); e.preventDefault(); return; }
  if (e.key === 'ArrowRight') { ssNext(1); e.preventDefault(); return; }
  if (e.key === ' ') { ssTogglePlay(); e.preventDefault(); return; }
  if (e.key.toLowerCase() === 'r') {
    s.rotation = (s.rotation + 90) % 360;
    $('#ssImage').style.transform = `rotate(${s.rotation}deg)`;
    e.preventDefault();
    return;
  }
  if (e.key === 'Home') { s.index = 0; ssRenderCurrent(); e.preventDefault(); }
  if (e.key === 'End') {
    s.index = state.viewer.items.length - 1;
    ssRenderCurrent();
    e.preventDefault();
  }
}

function bindSlideshowEvents() {
  $('#ssClose').onclick = closeSlideshow;
  $('#ssPrev').onclick = () => ssNext(-1);
  $('#ssNext').onclick = () => ssNext(1);
  $('#ssPlay').onclick = ssTogglePlay;
  $('#ssRotate').onclick = () => {
    const s = state.slideshow;
    s.rotation = (s.rotation + 90) % 360;
    $('#ssImage').style.transform = `rotate(${s.rotation}deg)`;
  };

  $('#ssLoop').onchange = (e) => { state.slideshow.loop = e.target.checked; };

  $$('#ssInterval button').forEach((btn) => {
    btn.onclick = () => {
      $$('#ssInterval button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const s = state.slideshow;
      s.interval = Number(btn.dataset.sec) * 1000;
      if (s.playing) ssRestartTimer();
      else s.startedAt = Date.now();
    };
  });

  // 点击空白区域切换控件显隐
  $('#ssStage').onclick = (e) => {
    if (e.target.id !== 'ssStage' && e.target.id !== 'ssImage') return;
    const layer = $('#slideshow');
    layer.classList.toggle('ui-visible');
  };
}

window.Viewer = {
  addPaths: addViewerPaths,
  bind() { bindViewerEvents(); updateSortLabel(); },
  bindSlideshow: bindSlideshowEvents,
  renderSide: renderViewerSide,
  onResize: viewerOnResize,
  select: viewerSelect,
  clear: clearViewer,
  openSlideshow,
  closeSlideshow
};
