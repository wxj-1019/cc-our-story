// 由 scripts/tarot/build-card-index.mjs 生成，勿手改；在 frontend/ 下运行 npm run tarot:cards 重新生成。
// 牌面图片放在 src/features/tarot/cards/，命名规则见同目录 README.md。
import type { StaticImageData } from "next/image";
import major_00 from "./cards/major-00.webp";
import major_01 from "./cards/major-01.webp";
import major_02 from "./cards/major-02.webp";
import major_03 from "./cards/major-03.webp";
import major_04 from "./cards/major-04.webp";
import major_05 from "./cards/major-05.webp";
import major_06 from "./cards/major-06.webp";
import major_07 from "./cards/major-07.webp";
import major_08 from "./cards/major-08.webp";
import major_09 from "./cards/major-09.webp";
import major_10 from "./cards/major-10.webp";
import major_11 from "./cards/major-11.webp";
import major_12 from "./cards/major-12.webp";
import major_13 from "./cards/major-13.webp";
import major_14 from "./cards/major-14.webp";
import major_15 from "./cards/major-15.webp";
import major_16 from "./cards/major-16.webp";
import major_17 from "./cards/major-17.webp";
import major_18 from "./cards/major-18.webp";
import major_19 from "./cards/major-19.webp";
import major_20 from "./cards/major-20.webp";
import major_21 from "./cards/major-21.webp";
import wands_ace from "./cards/wands-ace.webp";
import wands_02 from "./cards/wands-02.webp";
import wands_03 from "./cards/wands-03.webp";
import wands_04 from "./cards/wands-04.webp";
import wands_05 from "./cards/wands-05.webp";
import wands_06 from "./cards/wands-06.webp";
import wands_07 from "./cards/wands-07.webp";
import wands_08 from "./cards/wands-08.webp";
import wands_09 from "./cards/wands-09.webp";
import wands_10 from "./cards/wands-10.webp";
import wands_page from "./cards/wands-page.webp";
import wands_knight from "./cards/wands-knight.webp";
import wands_queen from "./cards/wands-queen.webp";
import wands_king from "./cards/wands-king.webp";
import cups_ace from "./cards/cups-ace.webp";
import cups_02 from "./cards/cups-02.webp";
import cups_03 from "./cards/cups-03.webp";
import cups_04 from "./cards/cups-04.webp";
import cups_05 from "./cards/cups-05.webp";
import cups_06 from "./cards/cups-06.webp";
import cups_07 from "./cards/cups-07.webp";
import cups_08 from "./cards/cups-08.webp";
import cups_09 from "./cards/cups-09.webp";
import cups_10 from "./cards/cups-10.webp";
import cups_page from "./cards/cups-page.webp";
import cups_knight from "./cards/cups-knight.webp";
import cups_queen from "./cards/cups-queen.webp";
import cups_king from "./cards/cups-king.webp";
import swords_ace from "./cards/swords-ace.webp";
import swords_02 from "./cards/swords-02.webp";
import swords_03 from "./cards/swords-03.webp";
import swords_04 from "./cards/swords-04.webp";
import swords_05 from "./cards/swords-05.webp";
import swords_06 from "./cards/swords-06.webp";
import swords_07 from "./cards/swords-07.webp";
import swords_08 from "./cards/swords-08.webp";
import swords_09 from "./cards/swords-09.webp";
import swords_10 from "./cards/swords-10.webp";
import swords_page from "./cards/swords-page.webp";
import swords_knight from "./cards/swords-knight.webp";
import swords_queen from "./cards/swords-queen.webp";
import swords_king from "./cards/swords-king.webp";
import pentacles_ace from "./cards/pentacles-ace.webp";
import pentacles_02 from "./cards/pentacles-02.webp";
import pentacles_03 from "./cards/pentacles-03.webp";
import pentacles_04 from "./cards/pentacles-04.webp";
import pentacles_05 from "./cards/pentacles-05.webp";
import pentacles_06 from "./cards/pentacles-06.webp";
import pentacles_07 from "./cards/pentacles-07.webp";
import pentacles_08 from "./cards/pentacles-08.webp";
import pentacles_09 from "./cards/pentacles-09.webp";
import pentacles_10 from "./cards/pentacles-10.webp";
import pentacles_page from "./cards/pentacles-page.webp";
import pentacles_knight from "./cards/pentacles-knight.webp";
import pentacles_queen from "./cards/pentacles-queen.webp";
import pentacles_king from "./cards/pentacles-king.webp";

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
  "major-00": major_00,
  "major-01": major_01,
  "major-02": major_02,
  "major-03": major_03,
  "major-04": major_04,
  "major-05": major_05,
  "major-06": major_06,
  "major-07": major_07,
  "major-08": major_08,
  "major-09": major_09,
  "major-10": major_10,
  "major-11": major_11,
  "major-12": major_12,
  "major-13": major_13,
  "major-14": major_14,
  "major-15": major_15,
  "major-16": major_16,
  "major-17": major_17,
  "major-18": major_18,
  "major-19": major_19,
  "major-20": major_20,
  "major-21": major_21,
  "wands-ace": wands_ace,
  "wands-02": wands_02,
  "wands-03": wands_03,
  "wands-04": wands_04,
  "wands-05": wands_05,
  "wands-06": wands_06,
  "wands-07": wands_07,
  "wands-08": wands_08,
  "wands-09": wands_09,
  "wands-10": wands_10,
  "wands-page": wands_page,
  "wands-knight": wands_knight,
  "wands-queen": wands_queen,
  "wands-king": wands_king,
  "cups-ace": cups_ace,
  "cups-02": cups_02,
  "cups-03": cups_03,
  "cups-04": cups_04,
  "cups-05": cups_05,
  "cups-06": cups_06,
  "cups-07": cups_07,
  "cups-08": cups_08,
  "cups-09": cups_09,
  "cups-10": cups_10,
  "cups-page": cups_page,
  "cups-knight": cups_knight,
  "cups-queen": cups_queen,
  "cups-king": cups_king,
  "swords-ace": swords_ace,
  "swords-02": swords_02,
  "swords-03": swords_03,
  "swords-04": swords_04,
  "swords-05": swords_05,
  "swords-06": swords_06,
  "swords-07": swords_07,
  "swords-08": swords_08,
  "swords-09": swords_09,
  "swords-10": swords_10,
  "swords-page": swords_page,
  "swords-knight": swords_knight,
  "swords-queen": swords_queen,
  "swords-king": swords_king,
  "pentacles-ace": pentacles_ace,
  "pentacles-02": pentacles_02,
  "pentacles-03": pentacles_03,
  "pentacles-04": pentacles_04,
  "pentacles-05": pentacles_05,
  "pentacles-06": pentacles_06,
  "pentacles-07": pentacles_07,
  "pentacles-08": pentacles_08,
  "pentacles-09": pentacles_09,
  "pentacles-10": pentacles_10,
  "pentacles-page": pentacles_page,
  "pentacles-knight": pentacles_knight,
  "pentacles-queen": pentacles_queen,
  "pentacles-king": pentacles_king,
});
