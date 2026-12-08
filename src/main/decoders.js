'use strict';

/**
 * 专用解码器：Chromium 无法解码的专业格式
 * - HEIC/HEIF  → libheif-js
 * - TIFF       → utif2
 * - PSD        → ag-psd（注入 OffscreenCanvas）
 * - RAW 家族   → 优先提取内嵌 JPEG 预览，其次按 TIFF 容器解析
 *
 * 统一返回 { width, height, rgba } 或 { embeddedJPEG }。
 */

const RAW_EXTS = new Set(['dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'raw']);

/* ------------------------------------------------------------------ TIFF / RAW */

function decodeTIFF(buffer) {
  const UTIF = require('utif2');
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const ifds = UTIF.decode(ab);
  if (!ifds || !ifds.length) throw new Error('TIFF 无有效帧');

  UTIF.decodeImage(ab, ifds[0]);
  const ifd = ifds[0];
  const rgba = UTIF.toRGBA8(ifd);
  return {
    width: ifd.width,
    height: ifd.height,
    rgba: new Uint8Array(rgba.buffer || rgba)
  };
}

/** RAW 容器内通常内嵌全尺寸 JPEG 预览，提取它比解 RAW 快一个数量级 */
function extractEmbeddedJPEG(buffer) {
  let best = null;
  let i = 0;
  while (i < buffer.length - 3) {
    if (buffer[i] === 0xff && buffer[i + 1] === 0xd8 && buffer[i + 2] === 0xff) {
      let j = i + 3;
      while (j < buffer.length - 1) {
        if (buffer[j] === 0xff && buffer[j + 1] === 0xd9) {
          const len = j + 2 - i;
          if (!best || len > best.length) best = buffer.subarray(i, j + 2);
          break;
        }
        j += 1;
      }
      i = j > i ? j : i + 3;
    } else {
      i += 1;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ HEIC */

async function decodeHEIC(buffer) {
  const libheif = require('libheif-js/wasm-bundle');
  const decoder = new libheif.HeifDecoder();
  const images = decoder.decode(new Uint8Array(buffer));
  if (!images || !images.length) throw new Error('HEIC 无有效帧');

  const image = images[0];
  const width = image.get_width();
  const height = image.get_height();

  const displayData = await new Promise((resolve, reject) => {
    image.display(
      { data: new Uint8ClampedArray(width * height * 4), width, height },
      (data) => (data ? resolve(data) : reject(new Error('HEIC 解码失败')))
    );
  });

  const src = displayData.data;
  return {
    width: displayData.width,
    height: displayData.height,
    rgba: src instanceof Uint8Array ? src : new Uint8Array(src.buffer.slice(0))
  };
}

/* ------------------------------------------------------------------ PSD */

let psdCanvasReady = false;

async function decodePSD(buffer) {
  const agpsd = require('ag-psd');

  // ag-psd 需要 Canvas 实现；主进程无 DOM，注入 OffscreenCanvas
  if (!psdCanvasReady) {
    agpsd.initializeCanvas((w, h) => new OffscreenCanvas(Math.max(1, w), Math.max(1, h)));
    psdCanvasReady = true;
  }

  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const psd = agpsd.readPsd(ab, {
    skipLayerImageData: true,
    skipThumbnail: true,
    skipCompositeImageData: false
  });

  const width = psd.width;
  const height = psd.height;

  // 优先取合并结果（即用户在 Photoshop 里看到的成品）
  if (psd.canvas) {
    const ctx = psd.canvas.getContext('2d');
    const imgData = ctx.getImageData(0, 0, width, height);
    return { width, height, rgba: new Uint8Array(imgData.data.buffer.slice(0)) };
  }

  for (const layer of psd.children || []) {
    if (layer.canvas && layer.width && layer.height) {
      const lctx = layer.canvas.getContext('2d');
      const d = lctx.getImageData(0, 0, layer.width, layer.height);
      return {
        width: layer.width,
        height: layer.height,
        rgba: new Uint8Array(d.data.buffer.slice(0))
      };
    }
  }

  throw new Error('PSD 无可用图层');
}

/* ------------------------------------------------------------------ 入口 */

async function decodeFallback(buffer, ext) {
  const e = String(ext).toLowerCase();

  if (e === 'tif' || e === 'tiff') return decodeTIFF(buffer);
  if (e === 'heic' || e === 'heif') return decodeHEIC(buffer);
  if (e === 'psd') return decodePSD(buffer);

  if (RAW_EXTS.has(e)) {
    // 1) 内嵌 JPEG 预览（快）
    const jpeg = extractEmbeddedJPEG(buffer);
    if (jpeg && jpeg.length > 4096) {
      return { embeddedJPEG: jpeg };
    }
    // 2) 按 TIFF 容器解析（DNG/NEF/CR2 常见结构）
    try {
      return decodeTIFF(buffer);
    } catch {
      throw new Error(`RAW 格式（.${e}）暂不支持该机型的编码`);
    }
  }

  throw new Error(`不支持的格式：${ext}`);
}

module.exports = { decodeFallback, RAW_EXTS, extractEmbeddedJPEG };
