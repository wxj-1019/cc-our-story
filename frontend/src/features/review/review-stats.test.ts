import { describe, expect, it } from "vitest";
import { review } from "@/test/fixtures";
import {
  barHeight,
  busiestMonths,
  busiestText,
  monthSummary,
  statLines,
} from "./review-stats";

const months = (counts: number[]) =>
  counts.map((count, index) => ({ month: index + 1, count }));

describe("年度回顾的数字", () => {
  it("月份图给读屏的说明：十二个月都念到", () => {
    expect(monthSummary(months([0, 2]))).toBe("1 月 0 篇，2 月 2 篇");
  });

  it("写得最勤的几个月", () => {
    expect(busiestMonths(months([0, 0]))).toEqual([]);
    expect(busiestMonths(months([1, 3, 2]))).toEqual([2]);
    expect(busiestMonths(months([3, 3, 1]))).toEqual([1, 2]);
  });

  it("说法：一个月份、并列的几个月、一条都没有", () => {
    expect(busiestText(months([0, 0]))).toBe("这一年还没有记录。");
    expect(busiestText(months([1, 4, 2]))).toBe("写得最勤的是 2 月，4 篇。");
    expect(busiestText(months([4, 4, 1, 4]))).toBe(
      "写得最勤的是 1 月、2 月和 4 月，4 篇。",
    );
  });

  it("柱子的高度：最多的那个月顶到头，有记录的至少露出一点，没记录的不画", () => {
    expect(barHeight(0, 4)).toBe(0);
    expect(barHeight(1, 0)).toBe(0);
    expect(barHeight(4, 4)).toBe(100);
    expect(barHeight(1, 40)).toBe(4);
    expect(barHeight(2, 8)).toBe(25);
    expect(barHeight(3, 9)).toBe(33);
  });

  it("双人模式列六项，个人模式不列心动和相恋天数", () => {
    expect(statLines(review()).map(({ label }) => label)).toEqual([
      "点点滴滴",
      "照片",
      "写下",
      "留言",
      "心动",
      "到年底在一起",
    ]);
    expect(
      statLines(review({ personalMode: true })).map(({ label }) => label),
    ).toEqual(["点点滴滴", "照片", "写下", "留言"]);
  });

  it("还没在一起或者年初早于在一起的日子：不列相恋天数", () => {
    expect(
      statLines(review({ loveDays: 0 })).map(({ label }) => label),
    ).not.toContain("到年底在一起");
  });

  it("抽牌：这一年抽过才列，只给登录的成员看（个人模式和访客都是 0）", () => {
    expect(
      statLines(review({ tarotCount: 0 })).map(({ label }) => label),
    ).not.toContain("抽牌");
    const lines = statLines(review({ tarotCount: 5 }));
    expect(lines.at(-1)).toEqual({ label: "抽牌", unit: "次", value: 5 });
    expect(
      statLines(review({ personalMode: true, tarotCount: 0 })).map(
        ({ label }) => label,
      ),
    ).not.toContain("抽牌");
  });
});
