'use strict';
/**
 * 品牌资源一致性校验
 *
 * 背景：build/ 下的图标文件不在 git 跟踪范围内时，误操作回滚不会在
 * `git status` 中留下任何痕迹，只有实际打开安装包才看得出来。本脚本
 * 直接比对图标位图与 logo 源渲染结果，把「图标是不是新的」变成断言。
 *
 *   node tools/check-brand.js
 *   node tools/check-brand.js --packed dist/mac-arm64/阅图.app
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (n, d = null) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d;
};

// 新 logo 是「青蓝 → 蓝紫」的对角渐变（左上约 184°，右下约 231°，相差 47°）。
// 旧 PicPDF 图标是单一蓝色（相差约 12°），用渐变跨度即可可靠区分新旧。
const MIN_GRADIENT_SPAN = 30; // 度

let pass = true;
const report = (ok, label, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`);
  if (!ok) pass = false;
};

const PY = `
import sys, json, colorsys
res = {}
def sample(px, x0, y0, size, step=20):
    hs = []
    for y in range(y0, min(y0 + step, size)):
        for x in range(x0, min(x0 + step, size)):
            r, g, b, a = px[x, y]
            if a > 200:
                h, l, s = colorsys.rgb_to_hls(r/255, g/255, b/255)
                if s > 0.10:
                    hs.append(h * 360)
    return sum(hs) / len(hs) if hs else None

for p in sys.argv[1:]:
    try:
        from PIL import Image
        im = Image.open(p).convert('RGBA')
        w, h = im.size
        sm = im.resize((100, 100), Image.LANCZOS)
        px = sm.load()
        tl = sample(px, 5, 5, 100)
        br = sample(px, 75, 75, 100)
        span = abs(tl - br) if (tl is not None and br is not None) else None
        res[p] = {'w': w, 'h': h, 'tl': round(tl) if tl is not None else None,
                  'br': round(br) if br is not None else None,
                  'span': round(span) if span is not None else None}
    except Exception as e:
        res[p] = {'error': str(e)}
print(json.dumps(res))
`;

function probe(files) {
  const out = execSync(
    'python3 - ' + files.map((f) => JSON.stringify(f)).join(' '),
    { input: PY, encoding: 'utf8' }
  );
  return JSON.parse(out);
}

console.log('=== 品牌资源校验 ===\n');

// 1) 必需文件存在
const required = [
  'build/icon.png',
  'build/icon.icns',
  'build/icon.ico',
  'build/icon.svg',
  'src/renderer/logo.png'
];
for (const rel of required) {
  const p = path.join(ROOT, rel);
  const ok = fs.existsSync(p);
  report(ok, `存在 ${rel}`, ok ? `${(fs.statSync(p).size / 1024).toFixed(0)}KB` : '缺失');
}
if (!pass) {
  console.log('\nBRAND_FAIL');
  process.exit(1);
}

// 2) 尺寸符合平台规范
const sizes = {
  'build/icon.png': [1024, 1024],
  'src/renderer/logo.png': [256, 256]
};
const info = probe(Object.keys(sizes).map((r) => path.join(ROOT, r)));

for (const [rel, [ew, eh]] of Object.entries(sizes)) {
  const i = info[path.join(ROOT, rel)];
  const ok = i && i.w === ew && i.h === eh;
  report(ok, `${rel} 尺寸 ${ew}x${eh}`, i ? `实际 ${i.w}x${i.h}` : '');
}

// 3) 渐变色相跨度（区分新旧图标的核心断言）
for (const [rel] of Object.entries(sizes)) {
  const i = info[path.join(ROOT, rel)];
  if (!i || i.span == null) continue;
  const ok = i.span >= MIN_GRADIENT_SPAN;
  report(ok, `${rel} 为品牌渐变（跨度≥${MIN_GRADIENT_SPAN}°）`,
    `左上${i.tl}° → 右下${i.br}°，跨度 ${i.span}°`);
}

// 4) 可选：校验已打包应用内的 icns
const packed = arg('packed');
if (packed) {
  const icns = path.join(packed, 'Contents/Resources/icon.icns');
  if (!fs.existsSync(icns)) {
    report(false, '包内 icon.icns 存在', icns);
  } else {
    const tmp = fs.mkdtempSync('/tmp/brandchk-');
    try {
      execSync(`iconutil -c iconset ${JSON.stringify(icns)} -o ${JSON.stringify(tmp + '/o.iconset')}`, {
        stdio: 'ignore'
      });
      const big = path.join(tmp, 'o.iconset/icon_512x512.png');
      const pi = probe([big])[big];
      const ok = pi && pi.span != null && pi.span >= MIN_GRADIENT_SPAN;
      report(ok, '包内图标为新 logo',
        pi ? `跨度 ${pi.span}°  ${pi.w}x${pi.h}` : '');
    } catch (e) {
      report(false, '包内图标解析', e.message);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}

console.log(pass ? '\nBRAND_PASS' : '\nBRAND_FAIL');
process.exit(pass ? 0 : 1);
