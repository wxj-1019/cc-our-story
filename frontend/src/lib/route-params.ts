/**
 * 页面地址里的查询参数，Next 给的是「字符串、字符串数组，或者没给」。
 * 这里是各个页面读参数时共用的几个小函数：都只认第一个值，首尾空白去掉。
 */
export type RawParams = Record<string, string | string[] | undefined>;

export function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/** 一段文字：去掉首尾空白、超过上限的截掉；空串当没给。 */
export function textParam(
  value: string | string[] | undefined,
  limit: number,
): string | undefined {
  const raw = firstParam(value).slice(0, limit);
  return raw || undefined;
}

/** 一串数字：带上限位数的才认，别的（带符号、小数、字母）当没给。 */
export function digitsParam(
  value: string | string[] | undefined,
  maxDigits = 9,
): number | undefined {
  const raw = firstParam(value);
  if (!new RegExp(`^[0-9]{1,${maxDigits}}$`).test(raw)) return undefined;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}
