'use strict';

/**
 * 线性图标集
 *
 * 显示异常的根因：所有图标在 24×24 viewBox 中绘制，此前固定 stroke-width=1.8。
 * 缩放到 13px 实际渲染时线宽仅 0.98 物理像素，在高分屏上发虚、笔画断裂；
 * 9px 的头像图标更只有 0.68px，几乎消失。
 *
 * 解法：线宽按目标像素尺寸反算，使物理线宽稳定落在 ~1.45px。
 */

const ICONS = {
  /* ---------- 品牌 / 导航 ---------- */
  user: '<circle cx="12" cy="8.2" r="3.4"/><path d="M5.2 20a6.8 6.8 0 0 1 13.6 0"/>',
  merge: '<path d="M6.5 3.5h6.5l4.5 4.5v12h-11z"/><path d="M13 3.5v4.5h4.5"/><path d="M9.5 13h5"/><path d="M9.5 16.5h3"/>',
  compress: '<path d="M4 8.5V5.5A1.5 1.5 0 0 1 5.5 4h3"/><path d="M20 8.5V5.5A1.5 1.5 0 0 0 18.5 4h-3"/><path d="M4 15.5v3A1.5 1.5 0 0 0 5.5 20h3"/><path d="M20 15.5v3a1.5 1.5 0 0 1-1.5 1.5h-3"/><path d="M9 12h6"/>',
  eye: '<path d="M2.5 12S6.2 5.8 12 5.8 21.5 12 21.5 12 17.8 18.2 12 18.2 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  craft: '<path d="M11 3.5l1.8 4.7 4.7 1.8-4.7 1.8L11 16.5l-1.8-4.7L4.5 10l4.7-1.8z"/><path d="M18 15.5l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9z"/>',
  batch: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M14 17.2h6"/><path d="M17.2 14v6"/>',

  /* ---------- 通用操作 ---------- */
  plus: '<path d="M12 5.5v13"/><path d="M5.5 12h13"/>',
  download: '<path d="M12 3.5v10.5"/><path d="M8.2 10.4L12 14.2l3.8-3.8"/><path d="M4.5 16.5v2A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-2"/>',
  upload: '<path d="M12 20V9.5"/><path d="M8.2 13.3L12 9.5l3.8 3.8"/><path d="M4.5 7.5v-2A1.5 1.5 0 0 1 6 4h12a1.5 1.5 0 0 1 1.5 1.5v2"/>',
  trash: '<path d="M4.5 7h15"/><path d="M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2"/><path d="M6.5 7l.8 12.5h9.4L17.5 7"/><path d="M10.5 11v5"/><path d="M13.5 11v5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11.2v5.2"/><circle cx="12" cy="7.9" r="1" fill="currentColor" stroke="none"/>',
  seal: '<path d="M12 3.2l2.3 1.7 2.9-.2.8 2.8 2.3 1.7-1.2 2.6 1.2 2.6-2.3 1.7-.8 2.8-2.9-.2L12 20.8l-2.3-1.7-2.9.2-.8-2.8L3.7 14.8l1.2-2.6-1.2-2.6L6 7.9l.8-2.8 2.9.2z"/><path d="M9.2 12.1l2 2 3.6-3.6"/>',
  external: '<path d="M14 4.5h5.5V10"/><path d="M19.5 4.5L11 13"/><path d="M18 14.5v4a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6h4"/>',
  folder: '<path d="M3.5 7.5A1.8 1.8 0 0 1 5.3 5.7h3.9l1.8 1.9h7.7a1.8 1.8 0 0 1 1.8 1.8v7.1a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8z"/>',
  'folder-plus': '<path d="M3.5 7.5A1.8 1.8 0 0 1 5.3 5.7h3.9l1.8 1.9h7.7a1.8 1.8 0 0 1 1.8 1.8v7.1a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8z"/><path d="M12 10.8v5"/><path d="M9.5 13.3h5"/>',
  sliders: '<path d="M5 7h5"/><path d="M15 7h4"/><path d="M5 17h4"/><path d="M14 17h5"/><path d="M5 12h14"/><circle cx="12.5" cy="7" r="1.9"/><circle cx="11.5" cy="17" r="1.9"/><circle cx="9.5" cy="12" r="1.9"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="8.8" cy="9.8" r="1.7"/><path d="M4.5 17.2l4.6-4.6 3.6 3.6 2.9-2.9 4.4 4.4"/>',
  photo: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="9.6" r="1.7"/><path d="M4.5 17.4l4.7-4.7 3.5 3.5 2.8-2.8 4.5 4.5"/>',
  'photo-stack': '<rect x="3" y="6.5" width="13" height="11" rx="1.8"/><circle cx="7.6" cy="10.4" r="1.4"/><path d="M3.8 15.4l3.3-3.3 2.9 2.9"/><path d="M16.5 6.5h1.7A1.8 1.8 0 0 1 20 8.3v7.4a1.8 1.8 0 0 1-1.8 1.8h-1.7"/>',
  'photo-on-rect': '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><circle cx="9" cy="10" r="1.7"/><path d="M4.5 16.5l4.2-4.2 3.3 3.3"/>',
  doc: '<path d="M6.5 3.5h6l5 5v12h-11z"/><path d="M12.5 3.5v5h5"/><path d="M9.5 13h5"/><path d="M9.5 16.5h3.5"/>',
  drive: '<rect x="3.5" y="5" width="17" height="6" rx="1.8"/><rect x="3.5" y="13" width="17" height="6" rx="1.8"/><circle cx="7" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="7" cy="16" r="1" fill="currentColor" stroke="none"/>',
  percent: '<path d="M19 5L5 19"/><circle cx="7.6" cy="7.6" r="2.4"/><circle cx="16.4" cy="16.4" r="2.4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.2v5.1l3.4 2"/>',
  x: '<circle cx="12" cy="12" r="8.5"/><path d="M9.3 9.3l5.4 5.4"/><path d="M14.7 9.3l-5.4 5.4"/>',
  'x-mark': '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
  check: '<path d="M5 12.8l4.6 4.6L19 7"/>',
  'check-square': '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8 12.2l2.7 2.7 5.3-5.3"/>',
  'check-circle': '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.3l2.6 2.6 4.8-4.8"/>',

  /* ---------- 方向 ---------- */
  'chevron-down': '<path d="M6.5 9.5l5.5 5.5 5.5-5.5"/>',
  'chevron-up': '<path d="M6.5 14.5L12 9l5.5 5.5"/>',
  'chevron-left': '<path d="M14.5 6.5L9 12l5.5 5.5"/>',
  'chevron-right': '<path d="M9.5 6.5L15 12l-5.5 5.5"/>',
  dropdown: '<path d="M12 3.8v13.4"/><path d="M7.4 12.2L12 16.8l4.6-4.6"/><path d="M4 20.2h16"/>',
  'arrow-right': '<path d="M4.5 12h15"/><path d="M13.8 6.3l5.7 5.7-5.7 5.7"/>',
  'arrow-left': '<path d="M19.5 12h-15"/><path d="M10.2 6.3L4.5 12l5.7 5.7"/>',
  'arrow-up-down': '<path d="M8 4.5v15"/><path d="M4.2 8.3L8 4.5l3.8 3.8"/><path d="M16 19.5v-15"/><path d="M12.2 15.7L16 19.5l3.8-3.8"/>',
  'arrow-down-circle': '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.6v8.8"/><path d="M8.5 13.1L12 16.6l3.5-3.5"/>',
  'arrow-right-left': '<path d="M4 8h13"/><path d="M13.8 4.8L17 8l-3.2 3.2"/><path d="M20 16H7"/><path d="M10.2 12.8L7 16l3.2 3.2"/>',

  /* ---------- 浏览 / 变换 ---------- */
  rotate: '<path d="M19.5 11.5a7.6 7.6 0 1 1-2.4-5.9"/><path d="M19.6 4.8v5.2h-5.2"/>',
  'rotate-ccw': '<path d="M4.5 11.5a7.6 7.6 0 1 0 2.4-5.9"/><path d="M4.4 4.8v5.2h5.2"/>',
  reset: '<path d="M18.5 12a6.6 6.6 0 1 1-1.9-4.6"/><path d="M18.6 4.9v5h-5"/>',
  play: '<path d="M8.5 5.6v12.8L19 12z"/>',
  pause: '<rect x="7.2" y="5.5" width="3.2" height="13" rx="1"/><rect x="13.6" y="5.5" width="3.2" height="13" rx="1"/>',
  'zoom-in': '<circle cx="11" cy="11" r="6.8"/><path d="M20 20l-4.4-4.4"/><path d="M11 8.2v5.6"/><path d="M8.2 11h5.6"/>',
  'zoom-out': '<circle cx="11" cy="11" r="6.8"/><path d="M20 20l-4.4-4.4"/><path d="M8.2 11h5.6"/>',
  expand: '<path d="M9.5 3.8H4v5.5"/><path d="M14.5 3.8H20v5.5"/><path d="M14.5 20.2H20v-5.5"/><path d="M9.5 20.2H4v-5.5"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8.5 6.5h12"/><path d="M8.5 12h12"/><path d="M8.5 17.5h12"/><circle cx="4.6" cy="6.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.6" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.6" cy="17.5" r="1.1" fill="currentColor" stroke="none"/>',
  'sort-asc': '<path d="M6 4.5v15"/><path d="M2.6 8.1L6 4.5l3.4 3.6"/><path d="M11.5 6.5h9"/><path d="M11.5 12h6"/><path d="M11.5 17.5h3.5"/>',
  'sort-desc': '<path d="M6 19.5v-15"/><path d="M2.6 15.9L6 19.5l3.4-3.6"/><path d="M11.5 6.5H21"/><path d="M11.5 12h6.5"/><path d="M11.5 17.5h3.5"/>',
  edit: '<path d="M16.4 4.6l3 3"/><path d="M4.5 19.5l.9-4.2L15 5.7a1.6 1.6 0 0 1 2.3 0l1 1a1.6 1.6 0 0 1 0 2.3L8.7 18.6z"/>',
  crop: '<path d="M6.5 3.5v13a1 1 0 0 0 1 1h13"/><path d="M3.5 6.5h13a1 1 0 0 1 1 1v13"/>',
  'flip-h': '<path d="M12 3.5v17"/><path d="M4.5 8.5h4v7h-4z"/><path d="M15.5 8.5h4v7h-4z"/>',
  'flip-v': '<path d="M3.5 12h17"/><path d="M8.5 4.5v4h7v-4z"/><path d="M8.5 15.5v4h7v-4z"/>',
  fullscreen: '<path d="M8.5 3.5H3.5v5"/><path d="M15.5 3.5h5v5"/><path d="M15.5 20.5h5v-5"/><path d="M8.5 20.5h-5v-5"/>',
  hand: '<path d="M8.2 12.8V6.4a1.5 1.5 0 0 1 3 0v4.9"/><path d="M11.2 11.3V5.2a1.5 1.5 0 0 1 3 0v6"/><path d="M14.2 11.2V7.2a1.5 1.5 0 0 1 3 0v7a6 6 0 0 1-6 6h-1a5 5 0 0 1-4-2l-2.9-3.9a1.5 1.5 0 0 1 2.4-1.8l1.2 1.3"/>',

  /* ---------- 制作 / 拼接 ---------- */
  gif: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M10.2 9.6a2.6 2.6 0 0 0-3.6 2.4c0 1.4 1 2.4 2.4 2.4h1.2v-2"/><path d="M12.8 9.4v5"/><path d="M15.4 14.4v-5h2.4"/><path d="M15.4 12.2h2"/>',
  stitch: '<rect x="3.5" y="4.5" width="8" height="7" rx="1.5"/><rect x="12.5" y="4.5" width="8" height="7" rx="1.5"/><rect x="3.5" y="12.5" width="8" height="7" rx="1.5"/><rect x="12.5" y="12.5" width="8" height="7" rx="1.5"/>',
  layout: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 10.2h17"/><path d="M11.2 10.2v9.3"/>',
  'layout-2': '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15"/>',
  'layout-3': '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 12h17"/>',
  template: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><rect x="6" y="7" width="5" height="4" rx="0.8"/><path d="M13.5 7.5h4"/><path d="M13.5 10h3"/><path d="M6 13.5h11"/>',
  idcard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="8" cy="11.2" r="1.8"/><path d="M5.4 15.6c.6-1.3 1.5-1.9 2.6-1.9s2 .6 2.6 1.9"/><path d="M14 10.4h4.5"/><path d="M14 13.4h3"/>',
  resize: '<path d="M4.5 9V5.5H8"/><path d="M19.5 15v3.5H16"/><path d="M5.2 18.8L18.8 5.2"/>',
  layers: '<path d="M12 3.5l8.5 4.6L12 12.7 3.5 8.1z"/><path d="M3.5 12.4L12 17l8.5-4.6"/><path d="M3.5 16.6L12 21.2l8.5-4.6"/>',

  /* ---------- 文件 / 数据 ---------- */
  'file-image': '<path d="M6.5 3.5h6l5 5v12h-11z"/><path d="M12.5 3.5v5h5"/><circle cx="10" cy="13" r="1.3"/><path d="M7.5 18l2.4-2.4 1.9 1.9 1.6-1.6 2.6 2.6"/>',
  'file-zip': '<path d="M6.5 3.5h6l5 5v12h-11z"/><path d="M12.5 3.5v5h5"/><path d="M10 9.5h1.5"/><path d="M10 11.5h1.5"/><path d="M10 13.5h1.5"/><path d="M9.4 16.6h2.6v2.4H9.4z"/>',
  'file-type': '<path d="M6.5 3.5h6l5 5v12h-11z"/><path d="M12.5 3.5v5h5"/><path d="M9 12.5h4"/><path d="M11 12.5v5"/>',
  scan: '<path d="M3.5 8.5V5.5a2 2 0 0 1 2-2h3"/><path d="M20.5 8.5V5.5a2 2 0 0 0-2-2h-3"/><path d="M3.5 15.5v3a2 2 0 0 0 2 2h3"/><path d="M20.5 15.5v3a2 2 0 0 1-2 2h-3"/><path d="M7 12h10"/>',
  sharpen: '<path d="M11 3.5l1.9 4.8 4.8 1.9-4.8 1.9L11 16.9l-1.9-4.8L4.3 10.2l4.8-1.9z"/><path d="M17.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  raw: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.4"/><path d="M12 3.5v2.1"/><path d="M12 18.4v2.1"/>',
  psd: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8 15.5v-7h2.2a2 2 0 0 1 0 4H8"/><path d="M15.6 10.6c-.6-.5-1.4-.6-2-.4-.9.3-1 1.5-.2 1.9l1.4.5c.9.4.8 1.7-.2 2-.7.2-1.5.1-2.1-.4"/>',
  avif: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8.2 15.5l2.3-7 2.3 7"/><path d="M9 13.2h3"/><path d="M15 8.5v4.8a2 2 0 0 0 4 0V8.5"/>'
};

window.ICONS = ICONS;

/**
 * 生成图标 SVG
 * 线宽按目标尺寸反算，保证物理线宽约 1.45px，避免小尺寸下发虚
 */
function iconSVG(name, opts = {}) {
  const body = ICONS[name] || ICONS.image || '';
  const size = opts.size || 16;
  const autoStroke = Math.max(1.7, Math.min(3.0, (1.45 * 24) / size));
  const stroke = opts.stroke || autoStroke;

  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none"
    stroke="currentColor" stroke-width="${stroke.toFixed(2)}"
    stroke-linecap="round" stroke-linejoin="round"
    style="display:block;flex-shrink:0">${body}</svg>`;
}

/** 替换 [data-icon] 占位；data-icon-size 可指定像素尺寸 */
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    if (el.dataset.iconDone === '1') return;
    const size = Number(el.dataset.iconSize) || 0;
    el.innerHTML = size
      ? iconSVG(el.dataset.icon, { size })
      : iconSVG(el.dataset.icon);
    el.dataset.iconDone = '1';
    el.style.display = 'inline-flex';
    el.style.alignItems = 'center';
    el.style.justifyContent = 'center';
  });
}

window.iconSVG = iconSVG;
window.hydrateIcons = hydrateIcons;

document.addEventListener('DOMContentLoaded', () => hydrateIcons());
