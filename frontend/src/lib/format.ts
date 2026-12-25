/**
 * 接口里的日期时间都是站点时区下的「墙上时钟」，不带时区标记（例如 2026-12-24T00:00:00）。
 * 所以这里一律按字面拆开显示，不交给 Date 去换算 —— 否则访客在别的时区看到的日期会差一天。
 */
export interface DateParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
}

// 日期和时间之间既可能是 T，也可能是一个空格（例如「始于」用的 2020-04-20 20:00:00）。
const pattern = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

export function parts(iso: string | null | undefined): DateParts | null {
  if (!iso) return null;
  const match = pattern.exec(iso);
  if (!match) return null;
  return {
    year: match[1],
    month: match[2],
    day: match[3],
    hour: match[4] ?? "00",
    minute: match[5] ?? "00",
  };
}

const months = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

/** 2026.12.04 */
export function dotted(iso: string): string {
  const value = parts(iso);
  return value ? `${value.year}.${value.month}.${value.day}` : "";
}

/** 2026.12.04 20:30 —— 要精确到分钟的地方用，秒不显示 */
export function dottedTime(iso: string): string {
  const value = parts(iso);
  if (!value) return "";
  return `${value.year}.${value.month}.${value.day} ${value.hour}:${value.minute}`;
}

/** 2026 年 12 月 04 日 */
export function longDate(iso: string): string {
  const value = parts(iso);
  return value ? `${value.year} 年 ${value.month} 月 ${value.day} 日` : "";
}

/** DEC —— 时间轴上日期块里用的英文月份缩写 */
export function monthShort(iso: string): string {
  const value = parts(iso);
  return value ? (months[Number(value.month) - 1] ?? "") : "";
}

export function pad(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, "0");
}
