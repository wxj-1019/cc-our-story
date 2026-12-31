// 由 scripts/tarot/build-card-index.mjs 生成，勿手改；在 frontend/ 下运行 npm run tarot:cards 重新生成。
// 牌面图片放在 src/features/tarot/cards/，命名规则见同目录 README.md。
import type { StaticImageData } from "next/image";

// 测试环境里图片导入拿到的是地址字符串，统一成对象或 null。
const image = (value: unknown): StaticImageData | null =>
  typeof value === "object" && value !== null ? (value as StaticImageData) : null;

function collect(entries: Record<string, unknown>): Readonly<Record<string, StaticImageData>> {
  const result: Record<string, StaticImageData> = {};
  for (const [key, value] of Object.entries(entries)) {
    const found = image(value);
    if (found) result[key] = found;
  }

  return result;
}

export const CARD_BACK: StaticImageData | null = null;
export const CARD_ART: Readonly<Record<string, StaticImageData>> = collect({
});
