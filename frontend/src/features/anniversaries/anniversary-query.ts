import { querystring } from "@/lib/querystring";
import { digitsParam, firstParam, type RawParams } from "@/lib/route-params";

/** 月历正在看哪个月：按农历还是公历，哪一年、哪一月（农历的闰月要单独说明）。 */
export interface CalendarState {
  lunar: boolean;
  year?: number;
  month?: number;
  leap?: boolean;
}

/** 地址里月份的写法：平月是「6」，闰月是「6-leap」（和月份下拉里的选项一致）。 */
const MONTH = /^([1-9]|1[0-2])(-leap)?$/;

/** 地址参数 → 月历的状态。不给年份、月份就是「今天所在的那个月」。 */
export function calendarOf(params: RawParams): CalendarState {
  const month = MONTH.exec(firstParam(params.month));
  return {
    lunar: firstParam(params.calendar).toLowerCase() === "lunar",
    year: digitsParam(params.year, 4),
    month: month ? Number(month[1]) : undefined,
    leap: month?.[2] === "-leap",
  };
}

/** 地址参数 → 给纪念日接口的查询串（接口里闰月是单独一个参数）。 */
export function anniversaryApiQuery(params: RawParams): string {
  const state = calendarOf(params);
  return querystring({
    calendar: state.lunar ? "lunar" : undefined,
    year: state.year,
    month: state.month,
    leap: state.leap ? 1 : undefined,
  });
}

/** 月历的某个状态对应的地址，给「上一个月」「下一个月」「回到今天」和历法切换用。 */
export function calendarPath(state: CalendarState): string {
  const query = querystring({
    calendar: state.lunar ? "lunar" : undefined,
    year: state.year,
    month:
      state.month === undefined
        ? undefined
        : `${state.month}${state.leap ? "-leap" : ""}`,
  });
  return query ? `/anniversaries?${query}` : "/anniversaries";
}

/** 「还有 3 天」「就是今天」「已经过去」这样的说法。 */
export function daysUntilText(daysUntil: number | null): string {
  if (daysUntil === null) return "已经过去";
  if (daysUntil === 0) return "就是今天";
  if (daysUntil === 1) return "就在明天";
  return `还有 ${daysUntil} 天`;
}

/**
 * 一个日子在时间轴上的那一行说明：还剩几天、是第几天、几周年。
 * 每年重复的写「还有 N 天」；只发生一次的写「只发生一次」——还没到的带上「还有 N 天」，已经过去的带上「第 N 天」。
 */
export function occurrenceText(item: {
  repeatYearly: boolean;
  daysUntil: number | null;
  dayNumber: number;
  years: number;
}): string {
  let head: string;
  if (item.repeatYearly) {
    head = daysUntilText(item.daysUntil);
  } else if (item.daysUntil === null) {
    head = "只发生一次";
  } else {
    return `只发生一次 · ${daysUntilText(item.daysUntil)}`;
  }
  const parts = [head, `第 ${item.dayNumber} 天`];
  if (item.years > 0) parts.push(`${item.years} 周年`);
  return parts.join(" · ");
}

/**
 * 「下一次日子」：所有还会来的日子里最近的那个，今天也算。
 * 和「每年提醒」不一样：只发生一次、还没到的那一天也算进来（比如定在将来的婚期）。
 */
export function nextOccurrence<
  T extends { daysUntil: number | null; isArchived: boolean },
>(items: T[]): T | undefined {
  let next: T | undefined;
  for (const item of items) {
    if (item.isArchived || item.daysUntil === null || item.daysUntil < 0) {
      continue;
    }
    if (!next || item.daysUntil < (next.daysUntil ?? 0)) next = item;
  }
  return next;
}

/** 把一份名单按每批几条切开（月历每行七天用它）。 */
export function chunked<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}
