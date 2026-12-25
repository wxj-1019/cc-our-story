export type PaginationItem =
  | { type: "page"; page: number; current: boolean; far: boolean }
  | { type: "gap"; narrowOnly: boolean };

// 当前页左右各留几页；离当前页超过 narrowWindow 的那几页在窄屏上收起来。
const window = 2;
const narrowWindow = 1;

/**
 * 翻页器里要显示的各项：首页、当前页左右各两页、尾页，中间用省略号隔开。
 * narrowOnly 的省略号只在窄屏上有意义（那时远处的页码被收起来了），宽屏上不显示。
 */
export function paginationItems(
  page: number,
  totalPages: number,
): PaginationItem[] {
  if (totalPages <= 1) return [];
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
  const low = Math.max(2, current - window);
  const high = Math.min(totalPages - 1, current + window);

  const items: PaginationItem[] = [
    { type: "page", page: 1, current: current === 1, far: false },
  ];

  const wideLeading = low > 2;
  const narrowLeading = Math.max(2, current - narrowWindow) > 2;
  if (wideLeading || narrowLeading) {
    items.push({ type: "gap", narrowOnly: !wideLeading });
  }
  for (let number = low; number <= high; number++) {
    items.push({
      type: "page",
      page: number,
      current: number === current,
      far: Math.abs(number - current) > narrowWindow,
    });
  }
  const wideTrailing = high < totalPages - 1;
  const narrowTrailing =
    Math.min(totalPages - 1, current + narrowWindow) < totalPages - 1;
  if (wideTrailing || narrowTrailing) {
    items.push({ type: "gap", narrowOnly: !wideTrailing });
  }

  items.push({
    type: "page",
    page: totalPages,
    current: current === totalPages,
    far: false,
  });
  return items;
}

/**
 * 翻页地址：第 1 页就是栏目本身，不带参数。
 * query 是翻页时要一路带上的别的参数（关键词、筛选条件），空值不留；没有就还是第 1 页的那种干净地址。
 * 一个页面上有两个分页（比如后台的题库和共同作答记录）时，param 给另一个分页换一个参数名。
 */
export function pageHref(
  basePath: string,
  page: number,
  query: Record<string, string> = {},
  param = "page",
): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== "") params.set(name, value);
  }
  if (page <= 1 && params.size === 0) return basePath;
  if (page > 1) params.set(param, String(page));
  return `${basePath}?${params.toString()}`;
}

/** 从查询参数里取页码：不是大于等于 1 的整数就当第 1 页。 */
export function pageNumber(value: string | string[] | undefined): number {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
  if (!/^\d+$/.test(raw)) return 1;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}
