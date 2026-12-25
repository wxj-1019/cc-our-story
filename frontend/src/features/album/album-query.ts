import { pageNumber } from "@/lib/pagination";
import { querystring } from "@/lib/querystring";
import { digitsParam, textParam, type RawParams } from "@/lib/route-params";

/** 接口认下来的筛选条件：哪一项没筛就是 null。 */
export interface FilterValues {
  year: number | null;
  mood: string | null;
  location: string | null;
}

/** 地址里的年份：最多四位数，别的当没给。 */
const yearOf = (value: string | string[] | undefined) => digitsParam(value, 4);

/** 地址里的心情、地点：超过 100 个字符的部分不要。 */
const textOf = (value: string | string[] | undefined) => textParam(value, 100);

/**
 * 地址参数 → 给照片墙接口的查询串。
 * 筛选条件排在前面、页码排在后面；页码不是大于 1 的整数就不带。
 */
export function albumApiQuery(params: RawParams): string {
  const page = pageNumber(params.page);
  return querystring({
    year: yearOf(params.year),
    mood: textOf(params.mood),
    location: textOf(params.location),
    page: page > 1 ? page : undefined,
  });
}

/** 接口认下来的筛选条件 → 页面上链接要一路带上的参数（空串的项会被翻页器去掉）。 */
export function filterParams(filters: FilterValues): Record<string, string> {
  return {
    year: filters.year === null ? "" : String(filters.year),
    mood: filters.mood ?? "",
    location: filters.location ?? "",
  };
}

export function isFiltered(filters: FilterValues): boolean {
  return filters.year !== null || !!filters.mood || !!filters.location;
}

// ---------- 排版 ----------
//
// 墙上每一行的高度是「一列宽度的百分之一」，一张照片占几行只取决于它的长宽比，
// 所以行数在这里算好写进内联样式，列宽变了也不用重算（见 globals.css 的 .album-grid）。

/** 照片之间上下的空隙，按行计。 */
export const GAP_ROWS = 4;

/** 长宽比夹在这个范围里：很长的截图不至于占满一整列，很宽的全景也不至于扁成一条。 */
export const MIN_RATIO = 0.6;
export const MAX_RATIO = 2.2;

/** 读不出尺寸的照片（存在别处的图）按这个比例排。 */
export const DEFAULT_RATIO = 4 / 3;

/** 一张照片在墙上按多宽比多高排：宽 ÷ 高。 */
export function albumRatio(
  width: number | null,
  height: number | null,
): number {
  if (!width || !height || width <= 0 || height <= 0) return DEFAULT_RATIO;
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, width / height));
}

/** 一张照片占几行：图片的高度，加上它下面留的空隙。 */
export function albumRows(ratio: number): number {
  // 减掉一点浮点误差：正好 50 行的别因为算出 50.0000001 变成 51 行
  return Math.ceil(100 / ratio - 1e-9) + GAP_ROWS;
}
