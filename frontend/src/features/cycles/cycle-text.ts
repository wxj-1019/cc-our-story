/** 花信页面上日期和阶段的写法；接口给的都是站点时区下的「yyyy-MM-dd」，按字面拆，不换算时区。 */

/** 2026-12-05 → 12 月 5 日。 */
export function shortDay(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)} 月 ${Number(day)} 日`;
}

/** 2026-12-05 → 2026.12。 */
export function yearMonth(date: string): string {
  const [year, month] = date.split("-");
  return `${year}.${month}`;
}

/** 2026-12-05 → 5（日号）。 */
export function dayOfMonth(date: string): number {
  return Number(date.split("-")[2]);
}

/** 2026-12-05T16:44:50 → 12-05 16:44。 */
export function shortDateTime(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(value);
  return match ? `${match[2]}-${match[3]} ${match[4]}:${match[5]}` : "";
}

/** 阶段对应的样式类名，和月历图例一致。 */
export function phaseClass(slug: string): string {
  return `phase-${slug}`;
}

/** 上一个月、下一个月的地址参数（年和月都从 DateOnly 的 yyyy-MM-dd 来）。 */
export function monthParts(date: string): { year: number; month: number } {
  const [year, month] = date.split("-").map(Number);
  return { year, month };
}

/** 月历翻月、选月用的地址；page 是历史时间轴的页码，翻月时保留。 */
export function cyclesHref(year: number, month: number, page?: number): string {
  const params = new URLSearchParams({
    year: String(year),
    month: String(month),
  });
  if (page && page > 1) params.set("page", String(page));
  return `/cycles?${params.toString()}`;
}
