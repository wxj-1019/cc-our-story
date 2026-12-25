import { describe, expect, it } from "vitest";
import { querystring } from "./querystring";

describe("querystring", () => {
  it("只留有值的项，按给出的顺序排", () => {
    expect(querystring({ year: 2026, mood: "开心", location: "" })).toBe(
      "year=2026&mood=%E5%BC%80%E5%BF%83",
    );
    // 0 算有值
    expect(querystring({ a: undefined, b: null, c: "", d: 0 })).toBe("d=0");
    expect(querystring({})).toBe("");
  });

  it("空格和符号按地址栏的规矩转义", () => {
    expect(querystring({ q: "海边 下午 & 猫" })).toBe(
      "q=%E6%B5%B7%E8%BE%B9+%E4%B8%8B%E5%8D%88+%26+%E7%8C%AB",
    );
  });
});
