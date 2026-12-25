import { describe, expect, it } from "vitest";
import { digitsParam, firstParam, textParam } from "./route-params";

describe("route-params", () => {
  it("只认第一个值，首尾空白去掉", () => {
    expect(firstParam(" 海边 ")).toBe("海边");
    expect(firstParam(["第一个", "第二个"])).toBe("第一个");
    expect(firstParam(undefined)).toBe("");
    expect(firstParam([""])).toBe("");
  });

  it("文字超过上限的截掉，空串当没给", () => {
    expect(textParam("  青岛海边  ", 100)).toBe("青岛海边");
    expect(textParam("一二三四五", 3)).toBe("一二三");
    expect(textParam("   ", 100)).toBeUndefined();
    expect(textParam(undefined, 100)).toBeUndefined();
  });

  it("数字只认一串数位", () => {
    expect(digitsParam("2026")).toBe(2026);
    expect(digitsParam(["3", "4"])).toBe(3);
    expect(digitsParam(" 7 ")).toBe(7);
    for (const bad of [
      "",
      "-2",
      "2.5",
      "1e3",
      "abc",
      "１２",
      "12345678901234567890",
    ]) {
      expect(digitsParam(bad), bad).toBeUndefined();
    }
    expect(digitsParam("12345", 4)).toBeUndefined();
  });
});
