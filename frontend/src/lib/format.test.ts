import { describe, expect, it } from "vitest";
import { dotted, dottedTime, longDate, monthShort, pad, parts } from "./format";

describe("日期格式化", () => {
  it("接口给的是站点时区下的墙上时钟：只按字面拆开，不换算时区", () => {
    expect(parts("2026-12-24T00:00:00")).toEqual({
      year: "2026",
      month: "12",
      day: "24",
      hour: "00",
      minute: "00",
    });
    expect(parts("2024-05-20T20:30:00")).toEqual({
      year: "2024",
      month: "05",
      day: "20",
      hour: "20",
      minute: "30",
    });
    // 只有日期、没有时间也认
    expect(parts("2026-12-24")).toEqual({
      year: "2026",
      month: "12",
      day: "24",
      hour: "00",
      minute: "00",
    });
    // 后面带着秒、小数秒也不影响
    expect(parts("2026-01-02T03:04:05.123")).toEqual({
      year: "2026",
      month: "01",
      day: "02",
      hour: "03",
      minute: "04",
    });
    // 日期和时间之间是空格的写法（相恋起始时间）同样认
    expect(parts("2020-04-20 20:30:00")).toEqual({
      year: "2020",
      month: "04",
      day: "20",
      hour: "20",
      minute: "30",
    });
  });

  it("计时器的两位数：不足两位补零，负数和负的秒数不会出现", () => {
    expect(pad(0)).toBe("00");
    expect(pad(7)).toBe("07");
    expect(pad(59)).toBe("59");
    expect(pad(125)).toBe("125");
    expect(pad(-3)).toBe("00");
    expect(pad(2.9)).toBe("02");
  });

  it("认不出的格式返回空，由调用方决定怎么显示", () => {
    expect(parts("")).toBeNull();
    expect(parts("昨天")).toBeNull();
    expect(parts("2026/12/24")).toBeNull();
  });

  it("各种显示用的写法", () => {
    const iso = "2026-12-04T09:05:00";
    expect(dotted(iso)).toBe("2026.12.04");
    expect(longDate(iso)).toBe("2026 年 12 月 04 日");
    expect(dottedTime(iso)).toBe("2026.12.04 09:05");
    expect(dottedTime("2020-04-20 20:00:00")).toBe("2020.04.20 20:00");
    expect(dottedTime("2026-12-24")).toBe("2026.12.24 00:00");
    expect(dottedTime("不合法")).toBe("");
    expect(monthShort(iso)).toBe("DEC");
    expect(monthShort("2026-01-02")).toBe("JAN");
    expect(longDate("不合法")).toBe("");
    expect(dotted("不合法")).toBe("");
    expect(monthShort("不合法")).toBe("");
  });
});
