// 从「山水相依」原创几何生成标签页图标和应用图标，和顶栏里的印章共用 brand-mark.ts。
//
// 用法（在 frontend/ 下；需要 Playwright 的 Chromium：npx playwright install chromium）
//     node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/brand/make-icons.mjs [--preview <目录>]
//
// 产物：
//   public/assets/icons/icon-{16,32,192,512}.png   圆角纸色底（四角透明），16/32 给标签页用
//   public/assets/icons/icon-180.png               苹果主屏幕（满底，系统自己裁圆角）
//   public/assets/icons/icon-maskable-512.png      安卓可遮罩图标（满底，印章留在安全区内）
//   src/app/favicon.ico                            16–256 多尺寸
// 后端 wwwroot 里的同款副本会一起更新。--preview 会另外输出一张放大对照图，用来看小尺寸清不清楚。
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import {
  BRAND_FOOT_PATH,
  BRAND_MIST_PATH,
  BRAND_MOUNTAIN_PATH,
  BRAND_RIVER_PATH,
  BRAND_SUN,
} from "../../src/components/layout/brand-mark.ts";

const FRONTEND = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const REPO = path.resolve(FRONTEND, "..");
const ICONS = path.join(FRONTEND, "public", "assets", "icons");
const BACKEND_ICONS = path.join(
  REPO,
  "src",
  "OurStory.Web",
  "wwwroot",
  "assets",
  "icons",
);
const PAPER = "#fffaf8";
const ROSE = "#b64f6b";
const GOLD = "#c59a52";
const BLUE = "#6f8fa8";

// 印章本体：圆角印框 + 山脊、河流、雾气与暖日。几何与 brand-seal.tsx 共用；
// 小尺寸只调整线宽，保留河流与山脊之间的留白。
function seal({ stroke = 54, frame = 46 } = {}) {
  const river = Math.round((stroke * 48) / 54);
  const mist = Math.round((stroke * 28) / 54);
  const foot = Math.round((stroke * 34) / 54);
  return (
    `<rect x="58" y="58" width="884" height="884" rx="236" fill="none" stroke="${ROSE}" stroke-width="${frame}"/>` +
    `<circle cx="${BRAND_SUN.cx}" cy="${BRAND_SUN.cy}" r="${BRAND_SUN.r}" fill="${GOLD}"/>` +
    `<path d="${BRAND_MOUNTAIN_PATH}" fill="none" stroke="${ROSE}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${BRAND_MIST_PATH}" fill="none" stroke="${ROSE}" stroke-width="${mist}" stroke-linecap="round" opacity=".35"/>` +
    `<path d="${BRAND_RIVER_PATH}" fill="none" stroke="${BLUE}" stroke-width="${river}" stroke-linecap="round"/>` +
    `<path d="${BRAND_FOOT_PATH}" fill="none" stroke="${ROSE}" stroke-width="${foot}" stroke-linecap="round" opacity=".65"/>`
  );
}

// kind: "tile" = 圆角纸色底、四角透明；"full" = 满底方形。rough 给印章边缘一点手工刻痕，只在大幅图标上看得出。
function pageHtml(size, { kind, scale, rough = false, ...sealOptions }) {
  const shape =
    kind === "full"
      ? `<rect width="1000" height="1000" fill="${PAPER}"/>`
      : `<rect width="1000" height="1000" rx="262" fill="${PAPER}"/>`;
  const filter = rough
    ? `<filter id="carved" x="-8%" y="-8%" width="116%" height="116%"><feTurbulence type="fractalNoise" baseFrequency="0.016 0.024" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="8" xChannelSelector="R" yChannelSelector="G"/></filter>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;width:${size}px;height:${size}px;overflow:hidden}
svg{display:block}
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1000 1000">
<defs>${filter}</defs>${shape}
<g ${rough ? 'filter="url(#carved)"' : ""} transform="translate(${500 - 500 * scale} ${500 - 500 * scale}) scale(${scale})">${seal(sealOptions)}</g>
</svg></body></html>`;
}

async function png(browser, size, options) {
  const context = await browser.newContext({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.setContent(pageHtml(size, options), { waitUntil: "load" });
  const buffer = await page.screenshot({ omitBackground: true });
  await context.close();
  return buffer;
}

// ICO 容器里直接放 PNG（现代浏览器都认）。
function ico(entries) {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(([size, data], index) => {
    const at = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...entries.map(([, data]) => data)]);
}

const tile = (scale, extra = {}) => ({ kind: "tile", scale, ...extra });
const full = (scale, extra = {}) => ({ kind: "full", scale, ...extra });
const targets = [
  ["icon-512.png", 512, tile(0.8, { rough: true })],
  ["icon-192.png", 192, tile(0.8, { rough: true })],
  ["icon-180.png", 180, full(0.8, { rough: true })],
  ["icon-maskable-512.png", 512, full(0.63, { rough: true })],
  ["icon-32.png", 32, tile(0.92, { stroke: 64, frame: 58 })],
  ["icon-16.png", 16, tile(0.9, { stroke: 82, frame: 72 })],
];

const previewIndex = process.argv.indexOf("--preview");
const previewDir =
  previewIndex > -1 ? path.resolve(process.argv[previewIndex + 1]) : null;

mkdirSync(ICONS, { recursive: true });
mkdirSync(BACKEND_ICONS, { recursive: true });
// playwright-core 不自带浏览器：找不到它要的版本时，用 CHROME_PATH 指定一个已有的 chrome-headless-shell 或 Chrome。
const browser = await chromium.launch({
  args: ["--force-color-profile=srgb"],
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : {}),
});
try {
  for (const [name, size, options] of targets) {
    writeFileSync(path.join(ICONS, name), await png(browser, size, options));
    console.log("wrote", name);
  }
  const favicon = [];
  for (const size of [16, 32, 48, 64, 128, 256]) {
    favicon.push([
      size,
      await png(
        browser,
        size,
        size === 16
          ? tile(0.9, { stroke: 82, frame: 72 })
          : size === 32
            ? tile(0.92, { stroke: 64, frame: 58 })
            : tile(0.8),
      ),
    ]);
  }
  writeFileSync(path.join(FRONTEND, "src", "app", "favicon.ico"), ico(favicon));
  console.log("wrote src/app/favicon.ico 16/32/48/64/128/256");
  if (previewDir) {
    mkdirSync(previewDir, { recursive: true });
    const sheet = favicon
      .filter(([size]) => size <= 128)
      .map(([size, data]) => {
        writeFileSync(path.join(previewDir, `favicon-${size}.png`), data);
        return `<figure><img src="favicon-${size}.png" width="${size * 4}" height="${size * 4}"><figcaption>${size}px ×4</figcaption></figure>`;
      })
      .join("");
    writeFileSync(
      path.join(previewDir, "sheet.html"),
      `<!doctype html><meta charset="utf-8"><style>body{margin:0;display:flex;gap:28px;align-items:flex-end;padding:18px;background:#fffdfb;font:11px Arial;color:#444}figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:8px}img{image-rendering:pixelated;display:block}</style>${sheet}`,
    );
    const context = await browser.newContext({
      viewport: { width: 760, height: 150 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.goto(`file:///${previewDir.replace(/\\/g, "/")}/sheet.html`);
    await page.screenshot({
      path: path.join(previewDir, "favicon-sheet.png"),
      fullPage: true,
    });
    await context.close();
    console.log("preview sheet:", path.join(previewDir, "favicon-sheet.png"));
  }
} finally {
  await browser.close();
}

for (const [name] of targets)
  copyFileSync(path.join(ICONS, name), path.join(BACKEND_ICONS, name));
copyFileSync(
  path.join(FRONTEND, "src", "app", "favicon.ico"),
  path.join(REPO, "src", "OurStory.Web", "wwwroot", "favicon.ico"),
);
console.log("synced backend wwwroot copies");
