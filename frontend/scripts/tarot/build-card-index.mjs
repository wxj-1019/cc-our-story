// 为塔罗牌面生成索引：扫描 src/features/tarot/cards/ 里的图片，写出 src/features/tarot/card-art.generated.ts。
//
// 牌面由站长自己设计，这里只管认文件名。没有放图的牌，页面上显示内置的占位牌面，所以随时可以只放几张。
//
// 用法（在 frontend/ 下）
//     npm run tarot:cards
//
// 命名规则（和后端牌库里的 key 一致；牌的顺序见 src/OurStory.Services/Tarot/Models/TarotCardData.cs）
//   back.webp                       牌背（可选）
//   major-00.webp … major-21.webp   大阿卡纳（0 愚者 … 21 世界）
//   wands-ace.webp、wands-02.webp … wands-10.webp、wands-page|knight|queen|king.webp
//   cups-…、swords-…、pentacles-…   圣杯、宝剑、星币（花色前缀 + 同样的牌序）
//
// 格式 webp（推荐）/ png / jpg / jpeg / avif / svg。建议 420×720（7:12），正位朝上；逆位由页面旋转 180°，
// 圆角、边框和文字标签也由页面画，所以图里不用留这些。
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FRONTEND = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const REPO = path.resolve(FRONTEND, "..");
const CARDS = path.join(FRONTEND, "src", "features", "tarot", "cards");
const OUTPUT = path.join(
  FRONTEND,
  "src",
  "features",
  "tarot",
  "card-art.generated.ts",
);
const CATALOGUE = path.join(
  REPO,
  "src",
  "OurStory.Services",
  "Tarot",
  "Models",
  "TarotCardData.cs",
);
const EXTENSIONS = [".webp", ".png", ".jpg", ".jpeg", ".avif", ".svg"];

// 牌的 key 从后端牌库里读，免得两边各写一份、日后对不上。
function readKeys() {
  const source = readFileSync(CATALOGUE, "utf8");
  const keys = [...source.matchAll(/"key":"([^"]+)"/g)].map(
    (match) => match[1],
  );
  if (keys.length === 0) {
    throw new Error(`没有在 ${CATALOGUE} 里读到任何牌的 key。`);
  }

  return keys;
}

// 一张牌可能同时有两种格式，按 EXTENSIONS 的顺序取第一种。
function pickFile(files, key) {
  for (const extension of EXTENSIONS) {
    const name = `${key}${extension}`;
    if (files.includes(name)) return name;
  }

  return null;
}

function identifier(key) {
  return key.replace(/[^a-z0-9]/g, "_");
}

const keys = readKeys();
if (!existsSync(CARDS)) {
  console.log(`还没有 ${CARDS} 目录：先按空的索引生成，页面用占位牌面。`);
}

const files = existsSync(CARDS)
  ? readdirSync(CARDS).filter((name) =>
      EXTENSIONS.includes(path.extname(name).toLowerCase()),
    )
  : [];
const known = new Set(["back", ...keys]);
for (const name of files) {
  const stem = path.basename(name, path.extname(name));
  if (!known.has(stem)) {
    console.warn(`跳过 ${name}：文件名不是任何一张牌的 key（牌背请叫 back）。`);
  }
}

const entries = [];
const back = pickFile(files, "back");
if (back) {
  entries.push(["back", back]);
  console.log(`牌背：${back}`);
}

const present = [];
const missing = [];
for (const key of keys) {
  const file = pickFile(files, key);
  if (file) {
    entries.push([key, file]);
    present.push(key);
  } else {
    missing.push(key);
  }
}

console.log(
  `牌面：${present.length} / ${keys.length} 张有图${missing.length > 0 ? `，${missing.length} 张用占位牌面` : ""}。`,
);

const lines = [
  "// 由 scripts/tarot/build-card-index.mjs 生成，勿手改；在 frontend/ 下运行 npm run tarot:cards 重新生成。",
  "// 牌面图片放在 src/features/tarot/cards/，命名规则见同目录 README.md。",
  'import type { StaticImageData } from "next/image";',
];
for (const [key, file] of entries) {
  lines.push(`import ${identifier(key)} from "./cards/${file}";`);
}
lines.push(
  "",
  "// 测试环境里图片导入拿到的是地址字符串，统一成对象或 null。",
  "const image = (value: unknown): StaticImageData | null =>",
  '  typeof value === "object" && value !== null ? (value as StaticImageData) : null;',
  "",
  "function collect(entries: Record<string, unknown>): Readonly<Record<string, StaticImageData>> {",
  "  const result: Record<string, StaticImageData> = {};",
  "  for (const [key, value] of Object.entries(entries)) {",
  "    const found = image(value);",
  "    if (found) result[key] = found;",
  "  }",
  "",
  "  return result;",
  "}",
  "",
  entries.some(([key]) => key === "back")
    ? `export const CARD_BACK: StaticImageData | null = image(${identifier("back")});`
    : "export const CARD_BACK: StaticImageData | null = null;",
  "export const CARD_ART: Readonly<Record<string, StaticImageData>> = collect({",
);
for (const [key] of entries.filter(([key]) => key !== "back")) {
  lines.push(`  "${key}": ${identifier(key)},`);
}
lines.push("});", "");
writeFileSync(OUTPUT, lines.join("\n"), "utf8");
console.log(`已写入 ${path.relative(REPO, OUTPUT)}`);
