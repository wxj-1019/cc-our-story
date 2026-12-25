import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  albumApiQuery,
  albumRatio,
  albumRows,
  filterParams,
  GAP_ROWS,
  isFiltered,
} from "./album-query";

describe("albumApiQuery", () => {
  it("筛选条件在前、页码在后；没有的项不带", () => {
    expect(albumApiQuery({})).toBe("");
    expect(albumApiQuery({ page: "1" })).toBe("");
    expect(albumApiQuery({ page: "3" })).toBe("page=3");
    expect(
      albumApiQuery({
        year: "2026",
        mood: " 开心 ",
        location: "青岛",
        page: "2",
      }),
    ).toBe(
      "year=2026&mood=%E5%BC%80%E5%BF%83&location=%E9%9D%92%E5%B2%9B&page=2",
    );
    // 空串就是没筛
    expect(albumApiQuery({ year: "", mood: "", location: "" })).toBe("");
  });

  it("年份只认最多四位数；页码不是大于 1 的整数就不带", () => {
    expect(albumApiQuery({ year: "abc" })).toBe("");
    expect(albumApiQuery({ year: "-5" })).toBe("");
    expect(albumApiQuery({ year: "12345" })).toBe("");
    expect(albumApiQuery({ year: ["2025", "2026"] })).toBe("year=2025");
    for (const page of ["0", "-1", "2.5", "abc", "1e3"]) {
      expect(albumApiQuery({ page }), page).toBe("");
    }
  });

  it("心情和地点超过 100 个字符的部分不要", () => {
    expect(albumApiQuery({ mood: "字".repeat(150) })).toBe(
      `mood=${encodeURIComponent("字".repeat(100))}`,
    );
  });
});

describe("筛选条件在页面上的样子", () => {
  it("变成链接参数：没筛的项是空串（翻页器会去掉）", () => {
    expect(filterParams({ year: 2026, mood: null, location: "青岛" })).toEqual({
      year: "2026",
      mood: "",
      location: "青岛",
    });
    expect(isFiltered({ year: null, mood: null, location: null })).toBe(false);
    expect(isFiltered({ year: 2026, mood: null, location: null })).toBe(true);
    expect(isFiltered({ year: null, mood: "开心", location: null })).toBe(true);
  });
});

describe("墙上的排版", () => {
  it("长宽比是宽除以高；读不出尺寸的按 4:3", () => {
    expect(albumRatio(1600, 1100)).toBeCloseTo(1.4545, 3);
    expect(albumRatio(null, null)).toBe(4 / 3);
    expect(albumRatio(0, 100)).toBe(4 / 3);
    expect(albumRatio(100, -5)).toBe(4 / 3);
  });

  it("太长的截图和太宽的全景夹在范围里", () => {
    expect(albumRatio(600, 2000)).toBe(0.6);
    expect(albumRatio(3000, 600)).toBe(2.2);
    expect(albumRatio(1000, 1000)).toBe(1);
  });

  it("行数 = 图片高度（按列宽的百分之一）加 4 行空隙", () => {
    expect(albumRows(1)).toBe(104);
    expect(albumRows(2)).toBe(54);
    expect(albumRows(0.5)).toBe(204);
    expect(albumRows(4 / 3)).toBe(79);
    // 100/2.5 正好 40 行
    expect(albumRows(2.5)).toBe(44);
    // 正好整数行的不能因为浮点误差多出一行：100 ÷ (100/58) 在浮点数里是 58.00000000000001
    expect(albumRows(100 / 58)).toBe(62);
    // 和 CSS 里的默认值一致
    expect(albumRows(albumRatio(null, null))).toBe(79);
  });

  it("空隙的行数和样式里给每张照片留的空隙是同一个数", () => {
    // 行高是列宽的百分之一，所以 GAP_ROWS 行的空隙在样式里写成 列宽 ÷ (100 ÷ GAP_ROWS)
    const css = readFileSync(
      path.join(process.cwd(), "src", "app", "globals.css"),
      "utf8",
    );
    expect(css).toContain(
      `padding-bottom: calc(var(--album-col) / ${100 / GAP_ROWS})`,
    );
  });
});
