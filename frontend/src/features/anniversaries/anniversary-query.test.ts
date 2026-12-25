import { describe, expect, it } from "vitest";
import {
  anniversaryApiQuery,
  calendarOf,
  calendarPath,
  chunked,
  daysUntilText,
  nextOccurrence,
  occurrenceText,
} from "./anniversary-query";

describe("月历的状态和地址", () => {
  it("什么都不给：公历、今天所在的那个月", () => {
    expect(calendarOf({})).toEqual({
      lunar: false,
      year: undefined,
      month: undefined,
      leap: false,
    });
    expect(anniversaryApiQuery({})).toBe("");
    expect(calendarPath({ lunar: false })).toBe("/anniversaries");
  });

  it("农历、年份、月份、闰月都能读出来，也能拼回去", () => {
    const params = { calendar: "LUNAR", year: "2026", month: "6-leap" };

    expect(calendarOf(params)).toEqual({
      lunar: true,
      year: 2026,
      month: 6,
      leap: true,
    });
    // 接口里闰月是单独一个参数
    expect(anniversaryApiQuery(params)).toBe(
      "calendar=lunar&year=2026&month=6&leap=1",
    );
    // 地址里闰月并进月份，和月份下拉里的选项一致
    expect(
      calendarPath({ lunar: true, year: 2026, month: 6, leap: true }),
    ).toBe("/anniversaries?calendar=lunar&year=2026&month=6-leap");
    expect(calendarPath({ lunar: true })).toBe("/anniversaries?calendar=lunar");
    expect(calendarPath({ lunar: false, year: 2026, month: 12 })).toBe(
      "/anniversaries?year=2026&month=12",
    );
  });

  it("不认识的值当没给", () => {
    for (const month of ["0", "13", "abc", "6-leap-x", "", ""]) {
      expect(calendarOf({ month }).month, month).toBeUndefined();
      expect(calendarOf({ month }).leap, month).toBe(false);
    }
    expect(calendarOf({ year: "abcd", month: ["3", "4"] })).toMatchObject({
      month: 3,
    });
    expect(calendarOf({ year: "12345" }).year).toBeUndefined();
    // 农历切换只认 lunar 这一个词，不分大小写
    expect(calendarOf({ calendar: "lunar" }).lunar).toBe(true);
    expect(calendarOf({ calendar: "solar" }).lunar).toBe(false);
    expect(calendarOf({ calendar: "lun" }).lunar).toBe(false);
  });
});

describe("说法", () => {
  it("还有几天", () => {
    expect(daysUntilText(null)).toBe("已经过去");
    expect(daysUntilText(0)).toBe("就是今天");
    expect(daysUntilText(1)).toBe("就在明天");
    expect(daysUntilText(282)).toBe("还有 282 天");
  });

  it("时间轴上的一行说明", () => {
    expect(
      occurrenceText({
        repeatYearly: true,
        daysUntil: 282,
        dayNumber: 1545,
        years: 5,
      }),
    ).toBe("还有 282 天 · 第 1545 天 · 5 周年");
    expect(
      occurrenceText({
        repeatYearly: true,
        daysUntil: 116,
        dayNumber: 2441,
        years: 6,
      }),
    ).toBe("还有 116 天 · 第 2441 天 · 6 周年");
    // 只发生一次、已经过去的日子
    expect(
      occurrenceText({
        repeatYearly: false,
        daysUntil: null,
        dayNumber: 3000,
        years: 8,
      }),
    ).toBe("只发生一次 · 第 3000 天 · 8 周年");
    // 只发生一次、还没到的：说还有几天，不说「第几天」
    expect(
      occurrenceText({
        repeatYearly: false,
        daysUntil: 40,
        dayNumber: 1,
        years: 0,
      }),
    ).toBe("只发生一次 · 还有 40 天");
    expect(
      occurrenceText({
        repeatYearly: true,
        daysUntil: 3,
        dayNumber: 10,
        years: 0,
      }),
    ).toBe("还有 3 天 · 第 10 天");
  });
});

describe("下一次日子", () => {
  const day = (id: number, daysUntil: number | null, isArchived = false) => ({
    id,
    daysUntil,
    isArchived,
  });

  it("所有还会来的日子里最近的那个；今天也算，已经过去的和成历史的不算", () => {
    const items = [
      day(1, 116),
      day(2, null, true), // 只发生一次、已经过去
      day(3, 282),
      day(4, 5),
      day(5, 0), // 就是今天
    ];
    expect(nextOccurrence(items)?.id).toBe(5);
    expect(
      nextOccurrence([day(1, 116), day(4, 5), day(2, null, true)])?.id,
    ).toBe(4);
  });

  it("一个会再来的都没有：没有", () => {
    expect(nextOccurrence([])).toBeUndefined();
    expect(
      nextOccurrence([day(2, null, true), day(6, null, true)]),
    ).toBeUndefined();
  });
});

describe("chunked", () => {
  it("按批切开；不满一批的和空名单", () => {
    expect(chunked([], 10)).toEqual([]);
    expect(chunked([1, 2, 3], 10)).toEqual([[1, 2, 3]]);
    expect(
      chunked(
        Array.from({ length: 23 }, (_, index) => index),
        10,
      ),
    ).toEqual([
      Array.from({ length: 10 }, (_, index) => index),
      Array.from({ length: 10 }, (_, index) => index + 10),
      [20, 21, 22],
    ]);
  });
});
