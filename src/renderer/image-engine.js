'use strict';

/**
 * 图像引擎：解码 / 缩放 / 编码 / 目标体积求解
 * 全部基于 Chromium canvas，无原生依赖，Windows 与 macOS 行为一致。
 */

const MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heic',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  psd: 'image/vnd.adobe.photoshop',
  // RAW 家族
  dng: 'image/x-adobe-dng',
  cr2: 'image/x-canon-cr2',
  cr3: 'image/x-canon-cr3',
  nef: 'image/x-nikon-nef',
  arw: 'image/x-sony-arw',
  raf: 'image/x-fuji-raf',
  orf: 'image/x-olympus-orf',
  rw2: 'image/x-panasonic-rw2',
  pef: 'image/x-pentax-pef',
  srw: 'image/x-samsung-srw',
  raw: 'image/x-raw'
};

/** 需要走 Node 侧专用解码器的格式（Chromium 无法解码） */
const NEEDS_FALLBACK = new Set([
  'heic', 'heif', 'tif', 'tiff', 'psd',
  'dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'raw'
]);

/** RAW 内嵌预览提取：多数 RAW 内含 JPEG 预览，优先取用速度远快于全解码 */
const RAW_EXTS = new Set(['dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'raw']);

const COMPRESS_EXT = new Set([
  'jpg', 'jpeg', 'png', 'gif', 'svg', 'bmp', 'webp', 'avif',
  'heic', 'heif', 'tif', 'tiff', 'psd',
  'dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'raw'
]);

const ENCODABLE = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
};

function extOf(path) {
  return String(path).split('.').pop().toLowerCase();
}

function baseName(path) {
  const name = String(path).split(/[\\/]/).pop();
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

function dirName(path) {
  const idx = Math.max(String(path).lastIndexOf('/'), String(path).lastIndexOf('\\'));
  return idx > 0 ? String(path).slice(0, idx) : '';
}

function separatorOf(path) {
  return String(path).includes('\\') ? '\\' : '/';
}

function joinPath(dir, name) {
  if (!dir) return name;
  const sep = dir.endsWith('/') || dir.endsWith('\\') ? '' : separatorOf(dir);
  return dir + sep + name;
}

function mimeOf(path) {
  return MIME[extOf(path)] || '';
}

/** 读取文件为 Blob */
async function blobOf(path) {
  const buffer = await window.api.readFile(path);
  return new Blob([buffer], { type: mimeOf(path) || '' });
}

/** 用 <img> 解码（支持 SVG） */
function loadViaImg(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      resolve({
        image: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        release: () => URL.revokeObjectURL(url)
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片解码失败'));
    };
    img.src = url;
  });
}

/** 统一解码入口
 * 参数：
 *   maxPixel  解码时限制最长边（>0 时用降采样解码，显著降低大图内存与耗时）
 *   full      是否取全分辨率（false 时按 maxPixel 取）
 * 策略：createImageBitmap → <img> → Node 专用解码器（HEIC/TIFF/PSD/RAW）
 */
async function decode(path, { maxPixel = 0, full = false } = {}) {
  const ext = extOf(path);

  // PSD 在渲染进程解码（需要 DOM Canvas）
  if (ext === 'psd') {
    return decodePSDInRenderer(path);
  }

  // 其余专业格式走 Node 解码
  if (NEEDS_FALLBACK.has(ext)) {
    return decodeViaFallback(path);
  }

  const blob = await blobOf(path);
  const preferImg = ext === 'svg';

  if (!preferImg) {
    try {
      const opts = { imageOrientation: 'from-image' };
      // resizeWidth/Height 让浏览器在解码阶段就降采样，大图省内存
      const bmp = await createImageBitmap(blob, opts);
      if (!full && maxPixel > 0 && Math.max(bmp.width, bmp.height) > maxPixel) {
        const scale = maxPixel / Math.max(bmp.width, bmp.height);
        const resized = await createImageBitmap(blob, {
          imageOrientation: 'from-image',
          resizeWidth: Math.round(bmp.width * scale),
          resizeHeight: Math.round(bmp.height * scale),
          resizeQuality: 'high'
        });
        bmp.close && bmp.close();
        return { image: resized, width: resized.width, height: resized.height,
                 release: () => resized.close && resized.close() };
      }
      return { image: bmp, width: bmp.width, height: bmp.height,
               release: () => bmp.close && bmp.close() };
    } catch {
      /* 继续 */
    }
  }

  try {
    return await loadViaImg(blob);
  } catch {
    /* 继续 */
  }

  return decodeViaFallback(path);
}

let psdModule = null;

/** PSD 在渲染进程解码：浏览器环境具备完整 Canvas API */
async function decodePSDInRenderer(path) {
  if (!psdModule) {
    // 打包产物是 default 导出，需从 default 取 readPsd
    const mod = await import('./vendor/psd.esm.js');
    psdModule = mod.default || mod;
  }
  if (typeof psdModule.readPsd !== 'function') {
    throw new Error('PSD 解码器加载失败');
  }

  const buffer = await window.api.readFile(path);
  const psd = psdModule.readPsd(buffer, {
    skipLayerImageData: true,
    skipThumbnail: true,
    skipCompositeImageData: false
  });

  const width = psd.width;
  const height = psd.height;

  // 优先合并结果（用户看到的成品）
  if (psd.canvas) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(psd.canvas, 0, 0);
    return { image: canvas, width, height, release: () => {} };
  }

  for (const layer of psd.children || []) {
    if (layer.canvas && layer.width && layer.height) {
      const canvas = document.createElement('canvas');
      canvas.width = layer.width;
      canvas.height = layer.height;
      canvas.getContext('2d').drawImage(layer.canvas, 0, 0);
      return { image: canvas, width: layer.width, height: layer.height, release: () => {} };
    }
  }

  throw new Error('PSD 无可用图层');
}

/** 通过 Node 侧解码 HEIC / TIFF / RAW */
async function decodeViaFallback(path) {
  const res = await window.api.decodeFallback(path);
  if (!res || !res.ok) throw new Error(res?.error || '不支持的图片格式');

  // RAW 内嵌 JPEG：交给浏览器解码，无需手工拼像素
  if (res.embedded && res.jpeg) {
    const blob = new Blob([res.jpeg], { type: 'image/jpeg' });
    return await loadViaImg(blob);
  }

  const canvas = document.createElement('canvas');
  canvas.width = res.width;
  canvas.height = res.height;
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(res.rgba), res.width, res.height), 0, 0);
  return { image: canvas, width: res.width, height: res.height, release: () => {} };
}

/**
 * 生成预览图（关键性能优化）
 * 不再输出全尺寸 PNG dataURL（100MB 图需 1.3s / 14MB），
 * 而是按目标显示尺寸缩放后出 JPEG Blob，再转 Blob URL：
 *   8000×6000 → 1400px 预览仅 31ms / 48KB，URL 创建 2ms
 */
function makePreview(source, srcW, srcH, targetLongEdge, quality = 0.9) {
  const scale = Math.min(1, targetLongEdge / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return { canvas, width: w, height: h, scale };
}

function canvasToBlobURL(canvas, mime = 'image/jpeg', quality = 0.9) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(null);
      resolve(URL.createObjectURL(blob));
    }, mime, quality);
  });
}

/**
 * USM 锐化：提升文字、扫描件与文档图的清晰度
 * 原理：原图 + (原图 - 模糊图) × amount，边缘更锐利而背景噪点不明显
 */
function unsharpMask(canvas, { amount = 0.6, radius = 1, threshold = 2 } = {}) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  let original;
  try {
    original = ctx.getImageData(0, 0, w, h);
  } catch {
    return canvas; // 跨域等异常时保持原样
  }

  // 生成模糊版本：缩小再放大近似高斯模糊，速度远快于逐像素卷积
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = Math.max(1, Math.round(w / 2));
  blurCanvas.height = Math.max(1, Math.round(h / 2));
  const bctx = blurCanvas.getContext('2d');
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(canvas, 0, 0, blurCanvas.width, blurCanvas.height);

  const backCanvas = document.createElement('canvas');
  backCanvas.width = w;
  backCanvas.height = h;
  const rctx = backCanvas.getContext('2d');
  rctx.imageSmoothingQuality = 'high';
  rctx.drawImage(blurCanvas, 0, 0, w, h);
  const blurred = rctx.getImageData(0, 0, w, h);

  const src = original.data;
  const bl = blurred.data;
  const out = ctx.createImageData(w, h);
  const dst = out.data;

  for (let i = 0; i < src.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = src[i + c] - bl[i + c];
      dst[i + c] = Math.abs(diff) < threshold
        ? src[i + c]
        : Math.max(0, Math.min(255, src[i + c] + diff * amount));
    }
    dst[i + 3] = src[i + 3];
  }

  ctx.putImageData(out, 0, 0);
  return canvas;
}

/** 探测尺寸与格式（产出缩略图 + 预览图，均用 Blob URL 避免 base64 开销） */
async function probe(path, { preview = false, previewLongEdge = 1400 } = {}) {
  const ext = extOf(path);
  const stat = await window.api.stat(path);
  if (!stat) throw new Error('文件不存在');

  // 用限制尺寸解码：大图不必解全分辨率即可探测尺寸与出缩略图
  let decoded;
  let fullSize = null;

  if (ext === 'psd') {
    decoded = await decodePSDInRenderer(path);
    fullSize = { width: decoded.width, height: decoded.height };
  } else if (NEEDS_FALLBACK.has(ext)) {
    decoded = await decodeViaFallback(path);
  } else {
    decoded = await decode(path, { maxPixel: Math.max(previewLongEdge, 1800) });
    fullSize = { width: decoded.width, height: decoded.height };

    // 若降采样过，真实尺寸需读文件头
    const real = await window.api.imageSize(path);
    if (real && real.width) fullSize = { width: real.width, height: real.height };
  }

  const width = fullSize ? fullSize.width : decoded.width;
  const height = fullSize ? fullSize.height : decoded.height;

  let hasAlpha = false;
  try {
    const sample = document.createElement('canvas');
    const scale = Math.min(1, 32 / Math.max(decoded.width, decoded.height));
    sample.width = Math.max(1, Math.round(decoded.width * scale));
    sample.height = Math.max(1, Math.round(decoded.height * scale));
    const sctx = sample.getContext('2d');
    sctx.clearRect(0, 0, sample.width, sample.height);
    sctx.drawImage(decoded.image, 0, 0, sample.width, sample.height);
    const data = sctx.getImageData(0, 0, sample.width, sample.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) { hasAlpha = true; break; }
    }
  } catch {
    hasAlpha = ['png', 'svg', 'gif', 'webp', 'psd', 'avif'].includes(ext);
  }

  // 缩略图：160px JPEG，体积小且解码快
  const thumbParts = makePreview(decoded.image, decoded.width, decoded.height, 200, 0.86);
  const thumb = await canvasToBlobURL(thumbParts.canvas, 'image/jpeg', 0.86);

  // 预览图：按目标显示尺寸生成（不是全尺寸）
  let previewImage = null;
  if (preview) {
    const p = makePreview(decoded.image, decoded.width, decoded.height, previewLongEdge, 0.92);
    previewImage = await canvasToBlobURL(p.canvas, 'image/jpeg', 0.92);
  }

  const result = {
    path,
    name: String(path).split(/[\\/]/).pop(),
    size: stat.size,
    width,
    height,
    ext,
    formatLabel: ext.toUpperCase(),
    isVector: ext === 'svg',
    isRaw: RAW_EXTS.has(ext),
    hasAlpha,
    thumb,
    previewImage,
    _thumbURL: thumb,
    _previewURL: previewImage
  };

  decoded.release();
  return result;
}

/** 把图片绘制到指定尺寸的 canvas（可选白底） */
function renderTo(image, width, height, { whiteBackground = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (whiteBackground) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function fitLongEdge(width, height, maxEdge) {
  if (!maxEdge || maxEdge <= 0) return { width, height, scaled: false };
  const longEdge = Math.max(width, height);
  if (longEdge <= maxEdge) return { width, height, scaled: false };
  const scale = maxEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scaled: true
  };
}

function toBlob(canvas, mime, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

let gifEncoderModule = null;

/** 用 gifenc 编码单帧 GIF（canvas.toBlob 不支持 image/gif） */
async function encodeGIF(canvas, quality = 1) {
  if (!gifEncoderModule) {
    gifEncoderModule = await import('./vendor/gifenc.esm.js');
  }
  const { GIFEncoder, quantize, applyPalette } = gifEncoderModule;

  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const palette = quantize(data, 256, { format: 'rgba4444' });
  const index = applyPalette(data, palette, 'rgba4444');

  const gif = GIFEncoder();
  gif.writeFrame(index, canvas.width, canvas.height, { palette });
  gif.finish();

  const bytes = gif.bytes();
  return new Blob([bytes], { type: 'image/gif' });
}

/** 统一编码入口：GIF 走 gifenc，其它走 canvas */
async function encodeCanvas(canvas, format, quality) {
  if (format === 'gif') return encodeGIF(canvas);
  return toBlob(canvas, mimeForFormat(format), quality);
}

/** 解析目标格式 */
function resolveFormat(item, requested) {
  if (requested !== 'keep') return requested;
  const ext = item.ext;
  if (ext === 'jpg' || ext === 'jpeg') return 'jpg';
  if (ext === 'png') return 'png';
  if (ext === 'webp') return 'webp';
  if (ext === 'gif') return 'gif';
  // TIFF / HEIC / BMP / SVG 等转成通用格式
  return item.hasAlpha ? 'png' : 'jpg';
}

function mimeForFormat(format) {
  return ENCODABLE[format] || 'image/png';
}

/**
 * 压缩单张
 * options: { quality, maxEdge, limitSize, targetKB, format, keepOriginalWhenLossless }
 */
async function compress(item, options) {
  const format = resolveFormat(item, options.format);
  const lossy = format === 'jpg' || format === 'webp';
  const targetBytes = options.limitSize ? Math.max(8, options.targetKB) * 1024 : 0;
  const longEdge = Math.max(item.width, item.height);
  const sizeOK = !options.maxEdge || longEdge <= options.maxEdge;
  const withinTarget = !options.limitSize || item.size <= targetBytes;
  const sameFormat = (format === 'jpg' && (item.ext === 'jpg' || item.ext === 'jpeg'))
    || format === item.ext;

  // 保持原格式（未指定具体输出格式）时才允许透传
  const keepFormat = options.format === 'keep';

  // 矢量图栅格化会显著增大体积，保持原格式且未要求缩放时直接透传
  if (keepFormat && item.isVector && sizeOK && withinTarget) {
    const raw = await window.api.readFile(item.path);
    return {
      bytes: raw,
      size: item.size,
      width: item.width,
      height: item.height,
      format: item.ext,
      quality: 1,
      note: '矢量保持原格式',
      passedThrough: true
    };
  }

  // 动图保持原格式时不重编码（重编码只保留首帧）
  if (keepFormat && item.animated && sameFormat && sizeOK && withinTarget) {
    const raw = await window.api.readFile(item.path);
    return {
      bytes: raw,
      size: item.size,
      width: item.width,
      height: item.height,
      format,
      quality: 1,
      note: '保留动图帧',
      passedThrough: true
    };
  }

  // 同格式、无需缩放、未超目标：画质接近无损时才透传，避免无谓的二次压缩
  // 注意：不能无条件透传，否则画质滑块对同格式文件完全失效
  const nearLossless = !lossy || options.quality >= 0.95;
  if (keepFormat && sameFormat && sizeOK && withinTarget && nearLossless) {
    const raw = await window.api.readFile(item.path);
    return {
      bytes: raw,
      size: item.size,
      width: item.width,
      height: item.height,
      format,
      quality: 1,
      note: options.limitSize ? '已达标' : '',
      passedThrough: true
    };
  }

  // 源文件已小于目标且无需缩放 / 转格式：直接沿用
  if (options.limitSize && sameFormat && sizeOK && withinTarget) {
    const raw = await window.api.readFile(item.path);
    return {
      bytes: raw,
      size: item.size,
      width: item.width,
      height: item.height,
      format,
      quality: 1,
      note: '已达标',
      passedThrough: true
    };
  }

  const decoded = await decode(item.path, { maxPixel: Math.max(options.maxEdge || 0, 4096) });
  try {
    const fit = fitLongEdge(decoded.width, decoded.height, options.maxEdge);
    const canvas = renderTo(decoded.image, fit.width, fit.height, {
      whiteBackground: lossy && item.hasAlpha
    });

    // 目标体积模式
    if (options.limitSize) {
      return await solveTarget(canvas, format, lossy, targetBytes, options);
    }

    const blob = await encodeCanvas(canvas, format, lossy ? options.quality : undefined);
    if (!blob) throw new Error('编码失败');

    // 无损格式重编码变大：降采样，仍无收益则分情况处理
    if (!lossy && blob.size >= item.size) {
      const better = await losslessBetter(canvas, format, item.size);
      if (better) {
        return {
          bytes: await better.blob.arrayBuffer(),
          size: better.blob.size,
          width: better.width,
          height: better.height,
          format,
          quality: 1,
          note: '无损降采样',
          passedThrough: false
        };
      }
      // 仅当源文件本身就是该格式、且未要求转格式时才可沿用原文
      if (sameFormat) {
        const raw = await window.api.readFile(item.path);
        return {
          bytes: raw,
          size: item.size,
          width: item.width,
          height: item.height,
          format,
          quality: 1,
          note: '已是最优',
          passedThrough: true
        };
      }
      // 转格式导致变大（如 SVG → PNG）：如实输出并标注
      return {
        bytes: await blob.arrayBuffer(),
        size: blob.size,
        width: canvas.width,
        height: canvas.height,
        format,
        quality: 1,
        note: `${item.ext.toUpperCase()} → ${format.toUpperCase()}`,
        passedThrough: false
      };
    }

    // 有损重编码后反而变大：源文件已高度压缩，同格式时沿用原文件，不输出更大的文件
    if (lossy && blob.size >= item.size && sameFormat) {
      const raw = await window.api.readFile(item.path);
      return {
        bytes: raw,
        size: item.size,
        width: item.width,
        height: item.height,
        format,
        quality: 1,
        note: '已是最优',
        passedThrough: true
      };
    }

    return {
      bytes: await blob.arrayBuffer(),
      size: blob.size,
      width: canvas.width,
      height: canvas.height,
      format,
      quality: lossy ? options.quality : 1,
      note: lossy && blob.size >= item.size ? `${item.ext.toUpperCase()} → ${format.toUpperCase()}` : '',
      passedThrough: false
    };
  } finally {
    decoded.release();
  }
}

/** 无损格式逐级降采样，返回比原文件更小的结果 */
async function losslessBetter(canvas, format, originalSize) {
  let w = canvas.width;
  let h = canvas.height;
  let current = canvas;
  for (let i = 0; i < 4; i++) {
    w = Math.round(w * 0.82);
    h = Math.round(h * 0.82);
    if (Math.max(w, h) < 128) return null;
    current = renderTo(current, w, h);
    const blob = await encodeCanvas(current, format);
    if (blob && blob.size < originalSize) return { blob, width: w, height: h };
  }
  return null;
}

/** 目标体积求解 */
async function solveTarget(canvas, format, lossy, targetBytes, options) {
  let current = canvas;
  let fallback = null;

  for (let round = 0; round < 4; round++) {
    if (lossy) {
      // 二分搜索画质
      let low = 0.08;
      let high = 1.0;
      let best = null;
      for (let i = 0; i < 7; i++) {
        const mid = (low + high) / 2;
        const blob = await encodeCanvas(current, format, mid);
        if (!blob) break;
        if (blob.size <= targetBytes) {
          best = { blob, quality: mid };
          low = mid;
        } else {
          high = mid;
        }
      }
      if (best) {
        const bytes = await best.blob.arrayBuffer();
        return {
          bytes,
          size: best.blob.size,
          width: current.width,
          height: current.height,
          format,
          quality: best.quality,
          note: best.quality < options.quality - 0.01
            ? `质量 ${Math.round(best.quality * 100)}%`
            : '',
          passedThrough: false
        };
      }
      const floorBlob = await encodeCanvas(current, format, 0.08);
      if (floorBlob && !fallback) fallback = { blob: floorBlob, quality: 0.08 };
    } else {
      const blob = await encodeCanvas(current, format);
      if (blob && blob.size <= targetBytes) {
        return {
          bytes: await blob.arrayBuffer(),
          size: blob.size,
          width: current.width,
          height: current.height,
          format,
          quality: 1,
          note: '',
          passedThrough: false
        };
      }
      if (blob && !fallback) fallback = { blob, quality: 1 };
    }

    // 降尺寸再来
    const w = Math.round(current.width * 0.82);
    const h = Math.round(current.height * 0.82);
    if (Math.max(w, h) < 96) break;
    current = renderTo(current, w, h);
  }

  if (fallback) {
    return {
      bytes: await fallback.blob.arrayBuffer(),
      size: fallback.blob.size,
      width: current.width,
      height: current.height,
      format,
      quality: fallback.quality,
      note: '已到尺寸下限',
      passedThrough: false
    };
  }
  throw new Error('无法压缩到目标体积');
}

/** 生成用于 PDF 的位图（PNG/JPEG 字节 + 尺寸） */
async function renderForPDF(item, { maxPixel = 3200, quality = 0.86, compress = true } = {}) {
  const decoded = await decode(item.path, { maxPixel });
  try {
    const fit = fitLongEdge(decoded.width, decoded.height, maxPixel);
    const lossy = compress && !item.hasAlpha;
    const canvas = renderTo(decoded.image, fit.width, fit.height, {
      whiteBackground: item.hasAlpha
    });
    const mime = lossy ? 'image/jpeg' : 'image/png';
    const blob = lossy ? await toBlob(canvas, mime, quality) : await toBlob(canvas, 'image/png');
    return {
      bytes: await blob.arrayBuffer(),
      mime,
      width: canvas.width,
      height: canvas.height
    };
  } finally {
    decoded.release();
  }
}

window.ImageEngine = {
  probe,
  decode,
  compress,
  renderForPDF,
  renderTo,
  toBlob,
  encodeCanvas,
  fitLongEdge,
  resolveFormat,
  mimeForFormat,
  extOf,
  baseName,
  dirName,
  joinPath,
  mimeOf,
  makePreview,
  canvasToBlobURL,
  unsharpMask,
  NEEDS_FALLBACK,
  RAW_EXTS
};
