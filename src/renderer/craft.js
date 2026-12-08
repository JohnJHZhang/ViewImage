'use strict';

/* ============================================================
   图片制作模块
   图片拼接 / 多图合成 / GIF 制作 / 照片拼版
   ============================================================ */

const CRAFT_TYPES = {
  stitch: {
    title: '图片拼接',
    sub: '横向 / 纵向无缝拼接，可调间距与背景',
    hint: '导入手动调整顺序，导出按当前顺序合成'
  },
  grid: {
    title: '多图合成',
    sub: '网格布局自由组合，支持行列与间距调整',
    hint: '选择行列数与间距，自动排布所有素材'
  },
  gif: {
    title: 'GIF 制作',
    sub: '多帧合成动图，可调帧间隔与循环',
    hint: '按列表顺序逐帧生成，尺寸以最大帧为准'
  },
  photo: {
    title: '照片拼版',
    sub: '冲印排版，等比留白，适合证件照与合影',
    hint: '统一输出尺寸，按冲印规格排布'
  }
};

const state_craft = {
  items: [],
  mode: 'stitch',
  direction: 'vertical',   // stitch: vertical | horizontal
  gap: 8,
  background: '#ffffff',
  columns: 2,
  rows: 0,                 // 0 = 自动
  padding: 0,
  radius: 0,
  frameDelay: 200,         // ms
  loop: 0,
  photoSize: '6inch',      // 照片拼版尺寸
  photoPerRow: 2,
  outWidth: 0,             // 0 = 自动
  previewURL: null,
  busy: false
};
state.craft = state_craft;

/* ---------------------------------------------------------- 素材 */

function craftItemByPath(path) {
  return state_craft.items.find((i) => i.path === path);
}

async function addCraftPaths(paths) {
  const c = state_craft;
  const expanded = [];

  for (const p of paths) {
    const st = await window.api.stat(p);
    if (st && st.isDirectory) expanded.push(...await window.api.listImages(p));
    else if (st && !st.isDirectory) expanded.push(p);
  }

  const existing = new Set(c.items.map((i) => i.path));
  const fresh = expanded.filter((p) => !existing.has(p)).sort(compareNatural);
  if (!fresh.length) {
    if (expanded.length) showToast('这些图片已在素材中');
    return;
  }

  let added = 0;
  for (const p of fresh) {
    try {
      const info = await window.ImageEngine.probe(p, { preview: true });
      c.items.push({ ...info, id: `craft-${Date.now()}-${added}`, rotation: 0 });
      added += 1;
    } catch (err) {
      console.warn('跳过无法解码的图片', p, err.message);
    }
  }

  renderCraft();
  scheduleCraftPreview(60);
  if (added) showToast(`已添加 ${added} 张素材`);
}

async function addCraftImages() {
  const paths = await window.api.pickImages('craft');
  if (paths.length) addCraftPaths(paths);
}

function removeCraftItem(id) {
  state_craft.items = state_craft.items.filter((i) => i.id !== id);
  renderCraft();
  scheduleCraftPreview(60);
}

/* ---------------------------------------------------------- 渲染 UI */

function renderCraft() {
  const c = state_craft;
  const meta = CRAFT_TYPES[c.mode];

  $('#craftSubtitle').textContent = meta.sub;
  $('#craftCount').textContent = c.items.length;
  $('#craftHint').textContent = meta.hint;

  $$('#craftTabs .craft-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.craft === c.mode);
  });

  renderCraftList();
  renderCraftSettings();
  renderCraftSide();
}

function renderCraftList() {
  const host = $('#craftList');
  const c = state_craft;

  if (!c.items.length) {
    host.innerHTML = `
      <div class="empty-box" style="margin:10px">
        <div class="empty-icon">${iconSVG('stitch', { size: 24 })}</div>
        <div class="empty-title">添加素材</div>
        <div class="empty-sub">支持 JPG、PNG、GIF、WebP、HEIC、PSD 等</div>
        <button class="btn" id="craftEmptyAdd">${iconSVG('folder', { size: 13 })}选择图片…</button>
      </div>`;
    $('#craftEmptyAdd').onclick = addCraftImages;
    return;
  }

  host.innerHTML = c.items.map((item, i) => `
    <div class="craft-row" data-id="${item.id}" draggable="true">
      <span class="qrow-index">${i + 1}</span>
      <img class="qrow-thumb" src="${item.thumb || ''}" alt="" loading="lazy" />
      <div class="qrow-body">
        <div class="qrow-name">${esc(item.name)}</div>
        <div class="qrow-meta">${item.width} × ${item.height} · ${fmtBytes(item.size)}</div>
      </div>
      <button class="qrow-del" title="移除">${iconSVG('x', { size: 13 })}</button>
    </div>`).join('');

  host.querySelectorAll('.craft-row').forEach((row) => {
    const id = row.dataset.id;
    row.querySelector('.qrow-del').onclick = (e) => {
      e.stopPropagation();
      removeCraftItem(id);
    };
    attachCraftDrag(row);
  });
}

let craftDragId = null;
function attachCraftDrag(row) {
  row.addEventListener('dragstart', (e) => {
    craftDragId = row.dataset.id;
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });
  row.addEventListener('dragend', () => {
    row.classList.remove('dragging');
    $$('.craft-row').forEach((r) => r.classList.remove('drop-above', 'drop-below'));
    craftDragId = null;
  });
  row.addEventListener('dragover', (e) => {
    if (!craftDragId) return;
    e.preventDefault();
    const rect = row.getBoundingClientRect();
    const above = e.clientY < rect.top + rect.height / 2;
    row.classList.toggle('drop-above', above);
    row.classList.toggle('drop-below', !above);
  });
  row.addEventListener('dragleave', () => row.classList.remove('drop-above', 'drop-below'));
  row.addEventListener('drop', (e) => {
    if (!craftDragId) return;
    e.preventDefault();
    const targetId = row.dataset.id;
    if (targetId === craftDragId) return;
    const items = state_craft.items;
    const from = items.findIndex((i) => i.id === craftDragId);
    const rect = row.getBoundingClientRect();
    const above = e.clientY < rect.top + rect.height / 2;
    const [moved] = items.splice(from, 1);
    let to = items.findIndex((i) => i.id === targetId);
    items.splice(above ? to : to + 1, 0, moved);
    renderCraft();
    scheduleCraftPreview(60);
  });
}

/* ---------------------------------------------------------- 设置面板 */

function renderCraftSettings() {
  const c = state_craft;
  const host = $('#craftSettings');
  const parts = [];

  const field = (label, inner, hint) => `
    <div class="field">
      <div class="section-label" style="margin-bottom:0">${label}</div>
      ${inner}
      ${hint ? `<div class="hint">${hint}</div>` : ''}
    </div>`;

  const divider = '<div class="divider"></div>';

  if (c.mode === 'stitch') {
    parts.push(field('拼接方向', `
      <div class="segmented" id="craftDirSeg">
        <button data-dir="vertical" class="${c.direction === 'vertical' ? 'active' : ''}">纵向</button>
        <button data-dir="horizontal" class="${c.direction === 'horizontal' ? 'active' : ''}">横向</button>
      </div>`));
    parts.push(divider);
    parts.push(field('间距', `
      <div class="num-row">
        <input type="range" id="craftGap" min="0" max="80" step="1" value="${c.gap}" />
        <span class="trail" id="craftGapVal">${c.gap} px</span>
      </div>`));
    parts.push(field('背景色', `
      <div class="color-row">
        <input type="color" id="craftBg" value="${c.background}" />
        <span class="hint" id="craftBgVal">${c.background}</span>
      </div>`));
    parts.push(field('圆角', `
      <div class="num-row">
        <input type="range" id="craftRadius" min="0" max="60" step="1" value="${c.radius}" />
        <span class="trail" id="craftRadiusVal">${c.radius} px</span>
      </div>`));
  }

  if (c.mode === 'grid') {
    parts.push(field('列数', `
      <div class="num-row">
        <input type="range" id="craftCols" min="1" max="6" step="1" value="${c.columns}" />
        <span class="trail" id="craftColsVal">${c.columns} 列</span>
      </div>`));
    parts.push(field('行数（0 自动）', `
      <div class="num-row">
        <input type="range" id="craftRows" min="0" max="8" step="1" value="${c.rows}" />
        <span class="trail" id="craftRowsVal">${c.rows === 0 ? '自动' : c.rows + ' 行'}</span>
      </div>`));
    parts.push(divider);
    parts.push(field('间距', `
      <div class="num-row">
        <input type="range" id="craftGap" min="0" max="60" step="1" value="${c.gap}" />
        <span class="trail" id="craftGapVal">${c.gap} px</span>
      </div>`));
    parts.push(field('外边距', `
      <div class="num-row">
        <input type="range" id="craftPadding" min="0" max="80" step="1" value="${c.padding}" />
        <span class="trail" id="craftPaddingVal">${c.padding} px</span>
      </div>`));
    parts.push(field('背景色', `
      <div class="color-row">
        <input type="color" id="craftBg" value="${c.background}" />
        <span class="hint" id="craftBgVal">${c.background}</span>
      </div>`));
  }

  if (c.mode === 'gif') {
    parts.push(field('帧间隔', `
      <div class="num-row">
        <input type="range" id="craftDelay" min="40" max="1000" step="20" value="${c.frameDelay}" />
        <span class="trail" id="craftDelayVal">${c.frameDelay} ms</span>
      </div>`));
    parts.push(field('循环次数', `
      <div class="segmented" id="craftLoopSeg">
        <button data-loop="0" class="${c.loop === 0 ? 'active' : ''}">无限</button>
        <button data-loop="1" class="${c.loop === 1 ? 'active' : ''}">1 次</button>
        <button data-loop="3" class="${c.loop === 3 ? 'active' : ''}">3 次</button>
      </div>`));
    parts.push(divider);
    parts.push(field('输出宽度', `
      <div class="num-row">
        <input class="mini-input" id="craftOutW" type="number" min="0" max="4000" value="${c.outWidth}"
               placeholder="自动" />
        <span>px（0=自动）</span>
      </div>`, '窄帧会等比放大并居中填充背景'));
    parts.push(field('背景色', `
      <div class="color-row">
        <input type="color" id="craftBg" value="${c.background}" />
        <span class="hint" id="craftBgVal">${c.background}</span>
      </div>`));
  }

  if (c.mode === 'photo') {
    parts.push(field('冲印规格', `
      <select class="mini-select" id="craftPhotoSize" style="width:100%;height:26px">
        <option value="6inch" ${c.photoSize === '6inch' ? 'selected' : ''}>6 寸 · 1200×1800</option>
        <option value="5inch" ${c.photoSize === '5inch' ? 'selected' : ''}>5 寸 · 1050×1500</option>
        <option value="7inch" ${c.photoSize === '7inch' ? 'selected' : ''}>7 寸 · 1500×2100</option>
        <option value="a4" ${c.photoSize === 'a4' ? 'selected' : ''}>A4 · 2480×3508</option>
      </select>`));
    parts.push(field('每行张数', `
      <div class="num-row">
        <input type="range" id="craftPerRow" min="1" max="4" step="1" value="${c.photoPerRow}" />
        <span class="trail" id="craftPerRowVal">${c.photoPerRow} 张</span>
      </div>`));
    parts.push(field('留白', `
      <div class="num-row">
        <input type="range" id="craftPadding" min="0" max="100" step="2" value="${c.padding}" />
        <span class="trail" id="craftPaddingVal">${c.padding} px</span>
      </div>`));
    parts.push(field('背景色', `
      <div class="color-row">
        <input type="color" id="craftBg" value="${c.background}" />
        <span class="hint" id="craftBgVal">${c.background}</span>
      </div>`));
  }

  host.innerHTML = parts.join('');
  bindCraftSettings();
}

function bindCraftSettings() {
  const c = state_craft;

  // 拼接方向
  $$('#craftDirSeg button').forEach((b) => {
    b.onclick = () => { c.direction = b.dataset.dir; renderCraftSettings(); scheduleCraftPreview(30); };
  });

  // 循环
  $$('#craftLoopSeg button').forEach((b) => {
    b.onclick = () => { c.loop = Number(b.dataset.loop); renderCraftSettings(); };
  });

  const bindRange = (id, key, fmt, after) => {
    const el = $(`#${id}`);
    if (!el) return;
    el.oninput = () => {
      c[key] = Number(el.value);
      const v = $(`#${id}Val`);
      if (v) v.textContent = fmt(c[key]);
      scheduleCraftPreview(40);
      if (after) after();
    };
  };

  bindRange('craftGap', 'gap', (v) => `${v} px`);
  bindRange('craftRadius', 'radius', (v) => `${v} px`);
  bindRange('craftPadding', 'padding', (v) => `${v} px`);
  bindRange('craftCols', 'columns', (v) => `${v} 列`);
  bindRange('craftRows', 'rows', (v) => (v === 0 ? '自动' : `${v} 行`));
  bindRange('craftDelay', 'frameDelay', (v) => `${v} ms`);
  bindRange('craftPerRow', 'photoPerRow', (v) => `${v} 张`);

  const bg = $('#craftBg');
  if (bg) {
    bg.oninput = () => {
      c.background = bg.value;
      const v = $('#craftBgVal');
      if (v) v.textContent = bg.value;
      scheduleCraftPreview(30);
    };
  }

  const outW = $('#craftOutW');
  if (outW) {
    outW.oninput = () => {
      c.outWidth = Math.max(0, Number(outW.value) || 0);
      scheduleCraftPreview(60);
    };
  }

  const ps = $('#craftPhotoSize');
  if (ps) {
    ps.onchange = () => { c.photoSize = ps.value; scheduleCraftPreview(30); };
  }
}

/* ---------------------------------------------------------- 画布合成 */

let craftTimer = null;
function scheduleCraftPreview(delay = 120) {
  clearTimeout(craftTimer);
  craftTimer = setTimeout(() => drawCraft(), delay);
}

const PHOTO_SIZES = {
  '6inch': { w: 1200, h: 1800 },
  '5inch': { w: 1050, h: 1500 },
  '7inch': { w: 1500, h: 2100 },
  a4: { w: 2480, h: 3508 }
};

/** 载入素材为可绘制对象（ImageBitmap 或 HTMLImageElement） */
async function loadCraftImages(items) {
  const out = [];
  for (const item of items) {
    try {
      const decoded = await window.ImageEngine.decode(item.path, { maxPixel: 2400 });
      out.push({ decoded, item });
    } catch (err) {
      console.warn('素材载入失败', item.name, err.message);
    }
  }
  return out;
}

async function drawCraft() {
  const c = state_craft;
  const canvas = $('#craftCanvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');

  if (!c.items.length) {
    canvas.width = 480;
    canvas.height = 320;
    ctx.fillStyle = '#f4f7fd';
    ctx.fillRect(0, 0, 480, 320);
    ctx.fillStyle = '#94a0b2';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('添加素材后在此预览', 240, 165);
    $('#craftSizeLabel').textContent = '—';
    $('#craftOutInfo').textContent = '';
    return;
  }

  c.busy = true;
  const loaded = await loadCraftImages(c.items);
  if (!loaded.length) { c.busy = false; return; }

  let result;

  if (c.mode === 'stitch') {
    result = drawStitch(ctx, canvas, loaded, c);
  } else if (c.mode === 'grid') {
    result = drawGrid(ctx, canvas, loaded, c);
  } else if (c.mode === 'photo') {
    result = drawPhotoSheet(ctx, canvas, loaded, c);
  } else if (c.mode === 'gif') {
    result = drawGIFFrame(ctx, canvas, loaded, c);
  }

  loaded.forEach((l) => l.decoded.release && l.decoded.release());
  c.busy = false;

  if (result) {
    $('#craftSizeLabel').textContent = `${result.width} × ${result.height}`;
    $('#craftOutInfo').textContent = result.info || '';
    renderCraftSide();
  }
}

/** 圆角矩形路径 */
function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/* ---------- 拼接 ---------- */

function drawStitch(ctx, canvas, loaded, c) {
  const gap = c.gap;
  const vertical = c.direction === 'vertical';

  // 统一基准尺寸：纵向取统一宽度，横向取统一高度
  let baseW;
  let baseH;

  if (vertical) {
    baseW = Math.min(...loaded.map((l) => l.decoded.width));
    baseW = Math.max(320, Math.min(baseW, 2400));
    const scaled = loaded.map((l) => Math.round(l.decoded.height * (baseW / l.decoded.width)));
    baseH = scaled.reduce((a, b) => a + b, 0) + gap * (loaded.length - 1);
  } else {
    baseH = Math.min(...loaded.map((l) => l.decoded.height));
    baseH = Math.max(320, Math.min(baseH, 2400));
    const scaled = loaded.map((l) => Math.round(l.decoded.width * (baseH / l.decoded.height)));
    baseW = scaled.reduce((a, b) => a + b, 0) + gap * (loaded.length - 1);
  }

  canvas.width = Math.round(baseW);
  canvas.height = Math.round(baseH);
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let cursor = 0;
  for (const l of loaded) {
    let w;
    let h;
    if (vertical) {
      w = baseW;
      h = Math.round(l.decoded.height * (baseW / l.decoded.width));
      ctx.save();
      if (c.radius > 0) { roundRect(ctx, 0, cursor, w, h, c.radius); ctx.clip(); }
      ctx.drawImage(l.decoded.image, 0, cursor, w, h);
      ctx.restore();
      cursor += h + gap;
    } else {
      h = baseH;
      w = Math.round(l.decoded.width * (baseH / l.decoded.height));
      ctx.save();
      if (c.radius > 0) { roundRect(ctx, cursor, 0, w, h, c.radius); ctx.clip(); }
      ctx.drawImage(l.decoded.image, cursor, 0, w, h);
      ctx.restore();
      cursor += w + gap;
    }
  }

  const ratio = (canvas.width * canvas.height / 1e6).toFixed(2);
  return { width: canvas.width, height: canvas.height, info: `${loaded.length} 张 · ${ratio} MP` };
}

/* ---------- 网格合成 ---------- */

function drawGrid(ctx, canvas, loaded, c) {
  const cols = Math.max(1, Math.min(6, c.columns));
  const rows = c.rows > 0 ? c.rows : Math.ceil(loaded.length / cols);
  const gap = c.gap;
  const pad = c.padding;

  // 单元格取众数比例：用平均长宽比，保证布局协调
  const avgRatio = loaded.reduce((a, l) => a + l.decoded.width / l.decoded.height, 0) / loaded.length;
  const cellW = 480;
  const cellH = Math.round(cellW / Math.max(0.3, Math.min(3, avgRatio)));

  const totalW = cols * cellW + (cols - 1) * gap + pad * 2;
  const totalH = rows * cellH + (rows - 1) * gap + pad * 2;

  canvas.width = totalW;
  canvas.height = totalH;
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, totalW, totalH);

  loaded.forEach((l, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cellW + gap);
    const y = pad + row * (cellH + gap);

    // 等比填充并居中裁切
    const scale = Math.max(cellW / l.decoded.width, cellH / l.decoded.height);
    const w = l.decoded.width * scale;
    const h = l.decoded.height * scale;
    const dx = x + (cellW - w) / 2;
    const dy = y + (cellH - h) / 2;

    ctx.save();
    roundRect(ctx, x, y, cellW, cellH, c.radius);
    ctx.clip();
    ctx.drawImage(l.decoded.image, dx, dy, w, h);
    ctx.restore();
  });

  return {
    width: canvas.width,
    height: canvas.height,
    info: `${cols} 列 × ${rows} 行 · ${loaded.length} 张`
  };
}

/* ---------- 照片拼版 ---------- */

function drawPhotoSheet(ctx, canvas, loaded, c) {
  const size = PHOTO_SIZES[c.photoSize] || PHOTO_SIZES['6inch'];
  const perRow = Math.max(1, Math.min(4, c.photoPerRow));
  const pad = c.padding;

  canvas.width = size.w;
  canvas.height = size.h;
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, size.w, size.h);

  // 按 3:4 规格排布（常见冲印比例）
  const cellW = Math.floor((size.w - pad * (perRow + 1)) / perRow);
  const cellH = Math.round(cellW * 4 / 3);
  const maxRows = Math.floor((size.h - pad) / (cellH + pad));

  loaded.slice(0, perRow * maxRows).forEach((l, i) => {
    const col = i % perRow;
    const row = Math.floor(i / perRow);
    const x = pad + col * (cellW + pad);
    const y = pad + row * (cellH + pad);

    const scale = Math.max(cellW / l.decoded.width, cellH / l.decoded.height);
    const w = l.decoded.width * scale;
    const h = l.decoded.height * scale;

    ctx.save();
    roundRect(ctx, x, y, cellW, cellH, c.radius);
    ctx.clip();
    ctx.drawImage(l.decoded.image, x + (cellW - w) / 2, y + (cellH - h) / 2, w, h);
    ctx.restore();
  });

  const placed = Math.min(loaded.length, perRow * maxRows);
  return {
    width: canvas.width,
    height: canvas.height,
    info: `${placed} 张 · 每行 ${perRow} 张`
  };
}

/* ---------- GIF 首帧 ---------- */

function drawGIFFrame(ctx, canvas, loaded, c) {
  const first = loaded[0];
  const baseW = c.outWidth > 0 ? c.outWidth
    : Math.min(1200, Math.max(...loaded.map((l) => l.decoded.width)));

  // 以最宽帧的比例决定高度
  const refAspect = first.decoded.height / first.decoded.width;
  const baseH = Math.round(baseW * refAspect);

  canvas.width = baseW;
  canvas.height = baseH;
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, baseW, baseH);

  // 等比适配居中
  const scale = Math.min(baseW / first.decoded.width, baseH / first.decoded.height);
  const w = first.decoded.width * scale;
  const h = first.decoded.height * scale;
  ctx.drawImage(first.decoded.image, (baseW - w) / 2, (baseH - h) / 2, w, h);

  return {
    width: canvas.width,
    height: canvas.height,
    info: `${loaded.length} 帧 · 首帧预览`
  };
}

/* ---------------------------------------------------------- 导出 */

async function exportCraft() {
  const c = state_craft;
  if (!c.items.length) {
    showToast('请先添加素材');
    return;
  }
  if (c.busy) return;

  // GIF 需要多帧路径，单独处理
  if (c.mode === 'gif') {
    await exportGIF();
    return;
  }

  const dir = await window.api.pickDirectory('选择导出文件夹');
  if (!dir) return;

  const canvas = $('#craftCanvas');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const nameMap = { stitch: '拼接', grid: '合成', photo: '拼版' };
  const fileName = `${nameMap[c.mode] || '作品'}_${stamp}.png`;

  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) {
    showToast('导出失败');
    return;
  }

  const buf = await blob.arrayBuffer();
  const target = window.ImageEngine.joinPath(dir, fileName);
  const res = await window.api.writeFile(target, buf);

  showToast(`已导出 ${fileName}（${fmtBytes(res.size)}）`);
  $('#sideToast').innerHTML = `<div class="toast-card">
    <div class="toast-line">${iconSVG('check', { size: 12 })}<span>已导出 ${esc(fileName)}</span></div>
    <button class="toast-action" id="craftReveal">打开文件夹</button>
  </div>`;
  const btn = $('#craftReveal');
  if (btn) btn.onclick = () => window.api.openPath(dir);
}

/** GIF 多帧导出：逐帧绘制后用 gifenc 编码 */
async function exportGIF() {
  const c = state_craft;
  const dir = await window.api.pickDirectory('选择导出文件夹');
  if (!dir) return;

  showToast('正在生成 GIF…');

  try {
    const gifenc = await import('./vendor/gifenc.esm.js');
    const { GIFEncoder, quantize, applyPalette, GIFEncoder: Enc } = gifenc;

    // 以最大尺寸帧为画布基准
    const loaded = await loadCraftImages(c.items);
    if (!loaded.length) throw new Error('素材载入失败');

    const baseW = c.outWidth > 0
      ? c.outWidth
      : Math.min(1200, Math.max(...loaded.map((l) => l.decoded.width)));
    const baseH = Math.round(baseW * (loaded[0].decoded.height / loaded[0].decoded.width));

    const work = document.createElement('canvas');
    work.width = baseW;
    work.height = baseH;
    const wctx = work.getContext('2d');

    const gif = GIFEncoder();

    for (const l of loaded) {
      wctx.fillStyle = c.background;
      wctx.fillRect(0, 0, baseW, baseH);
      const scale = Math.min(baseW / l.decoded.width, baseH / l.decoded.height);
      const w = l.decoded.width * scale;
      const h = l.decoded.height * scale;
      wctx.drawImage(l.decoded.image, (baseW - w) / 2, (baseH - h) / 2, w, h);

      const { data } = wctx.getImageData(0, 0, baseW, baseH);
      const palette = quantize(data, 256, { format: 'rgba4444' });
      const index = applyPalette(data, palette, 'rgba4444');

      gif.writeFrame(index, baseW, baseH, {
        palette,
        delay: c.frameDelay,
        repeat: c.loop === 0 ? 0 : c.loop
      });
    }

    gif.finish();
    loaded.forEach((l) => l.decoded.release && l.decoded.release());

    const bytes = gif.bytes();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const fileName = `动图_${stamp}.gif`;
    const target = window.ImageEngine.joinPath(dir, fileName);

    await window.api.writeFile(target, bytes.buffer);
    showToast(`已导出 ${fileName}（${fmtBytes(bytes.length)}）`);
  } catch (err) {
    showToast(`GIF 生成失败：${err.message}`);
  }
}

/* ---------------------------------------------------------- 侧栏 */

function renderCraftSide() {
  if (state.page !== 'craft') { renderSideSummary(); return; }
  const c = state_craft;
  const host = $('#sideSummary');
  if (!host) return;
  const meta = CRAFT_TYPES[c.mode];
  host.innerHTML = `
    <div class="summary-row"><span>方式</span><span class="val">${meta.title}</span></div>
    <div class="summary-row"><span>素材</span><span class="val">${c.items.length} 张</span></div>
    <div class="summary-row"><span>源体积</span><span class="val">${fmtBytes(c.items.reduce((a, b) => a + b.size, 0))}</span></div>
    <div class="summary-row"><span>输出</span><span class="val">${(() => {
      const cv = document.querySelector('#craftCanvas');
      return cv && cv.width ? `${cv.width} × ${cv.height}` : '—';
    })()}</span></div>
  `;
}

/* ---------------------------------------------------------- 绑定 */

function bindCraftEvents() {
  $('#craftAddBtn').onclick = addCraftImages;
  $('#craftAddBtn2').onclick = addCraftImages;
  $('#craftExportBtn').onclick = exportCraft;
  $('#craftExportBtn2').onclick = exportCraft;
  $('#craftRefresh').onclick = () => drawCraft();

  $$('#craftTabs .craft-tab').forEach((btn) => {
    btn.onclick = () => {
      state_craft.mode = btn.dataset.craft;
      renderCraft();
      scheduleCraftPreview(40);
    };
  });

  $('#craftReset').onclick = () => {
    Object.assign(state_craft, {
      direction: 'vertical', gap: 8, background: '#ffffff',
      columns: 2, rows: 0, padding: 0, radius: 0,
      frameDelay: 200, loop: 0, photoPerRow: 2, outWidth: 0
    });
    renderCraftSettings();
    scheduleCraftPreview(40);
  };
}

window.Craft = {
  addPaths: addCraftPaths,
  bind: bindCraftEvents,
  redraw: drawCraft,
  render: renderCraft
};
