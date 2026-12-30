import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { review } from "@/test/fixtures";
import type { Review } from "@/lib/api-types";
import { ReviewPageView } from "./review-page";

// 数字动效单独测；这里只要它把数显示出来。
vi.mock("./animated-number", () => ({
  AnimatedNumber: ({ value }: { value: number }) => (
    <span data-testid="number">{value.toLocaleString("en-US")}</span>
  ),
}));

const numbers = () =>
  screen.getAllByTestId("number").map((node) => node.textContent);

function renderReview(overrides: Partial<Review> = {}) {
  const data = review(overrides);
  const view = render(<ReviewPageView review={data} />);
  return { ...view, data };
}

afterEach(() => cleanup());

describe("ReviewPageView", () => {
  it("标题是哪一年，年份切换里当前这一年标出来、别的年份是链接", () => {
    renderReview();

    expect(
      screen.getByRole("heading", { level: 1, name: "2026 年度回顾" }),
    ).toBeInTheDocument();
    const switcher = screen.getByRole("navigation", { name: "切换年份" });
    expect(within(switcher).getByText("2026")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      within(switcher).getByRole("link", { name: "2025" }),
    ).toHaveAttribute("href", "/review/2025");
  });

  it("双人模式：几项数字带着单位，千位有逗号", () => {
    renderReview();

    expect(screen.getByText("点点滴滴")).toBeInTheDocument();
    expect(
      screen.getByText("7", { selector: "[data-testid='number']" }),
    ).toBeInTheDocument();
    expect(screen.getByText("3,456")).toBeInTheDocument();
    expect(screen.getByText("2,447")).toBeInTheDocument();
    expect(screen.getByText("心动")).toBeInTheDocument();
    expect(screen.getByText("到年底在一起")).toBeInTheDocument();
    expect(numbers()).toEqual(["7", "12", "3,456", "9", "800", "2,447"]);
  });

  it("个人模式：没有心动，也没有相恋天数，说法也不提「一起」", () => {
    renderReview({ personalMode: true });

    expect(screen.queryByText("心动")).toBeNull();
    expect(screen.queryByText("到年底在一起")).toBeNull();
    expect(numbers()).toEqual(["7", "12", "3,456", "9"]);
    expect(
      screen.getByText("这一年记下的日子，用数字再回头看一遍。"),
    ).toBeInTheDocument();
  });

  it("月份柱状图对读屏是一张图，说明里十二个月都有；写得最勤的在下面点出来", () => {
    renderReview();

    const chart = screen.getByRole("img", {
      name: "1 月 0 篇，2 月 0 篇，3 月 0 篇，4 月 0 篇，5 月 0 篇，6 月 0 篇，7 月 1 篇，8 月 0 篇，9 月 0 篇，10 月 0 篇，11 月 0 篇，12 月 3 篇",
    });
    // 最多的那个月柱子最高，有记录的月份至少露出一点
    const bars = [...chart.querySelectorAll<HTMLElement>("div[style]")];
    expect(bars).toHaveLength(12);
    const heights = bars.map((bar) => bar.style.height);
    expect(heights.at(-1)).toBe("100%");
    expect(heights[6]).toBe("33%");
    expect(heights[0]).toBe("0%");
    expect(screen.getByText("写得最勤的是 12 月，3 篇。")).toBeInTheDocument();
  });

  it("并列最多的几个月一起说", () => {
    renderReview({
      months: review().months.map(({ month }) => ({
        month,
        count: month === 3 || month === 7 ? 2 : 0,
      })),
    });

    expect(
      screen.getByText("写得最勤的是 3 月和 7 月，2 篇。"),
    ).toBeInTheDocument();
  });

  it("心情：每种一行，带着几篇", () => {
    renderReview();

    const section = screen.getByRole("region", { name: "这一年的心情" });
    const rows = within(section).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("开心3 篇");
    expect(rows[1]).toHaveTextContent("日常2 篇");
  });

  it("最常被翻开的一条链到那篇记录；顺序是数字 → 它 → 图表，宽屏时它落在右列", () => {
    renderReview();

    const story = screen.getByRole("region", {
      name: "这一年最常被翻开的一条",
    });
    const link = within(story).getByRole("link", { name: "海边的下午" });
    expect(link).toHaveAttribute("href", "/moments/seaside");
    expect(screen.getByText(/建站以来被翻开 18 次/)).toBeInTheDocument();
    expect(
      screen.getAllByRole("heading", { name: "这一年最常被翻开的一条" }),
    ).toHaveLength(1);

    const stats = screen.getByText("点点滴滴").closest("dl");
    const chart = screen.getByRole("region", { name: "哪个月写得最勤" });
    expect(stats).not.toBeNull();
    // 先看数字，再看这一条，再看图表：手机上 DOM 顺序就是阅读顺序。
    expect(
      (stats as HTMLElement).compareDocumentPosition(story) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      story.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // 宽屏不改 DOM，只靠 order / col-start 把它摆到右列、柱状图独占左列并跨两行。
    expect(story).toHaveClass("lg:order-2", "lg:col-start-2");
    expect(chart.parentElement).toHaveClass("lg:order-1", "lg:row-span-2");
  });

  it("没有代表故事时不留空卡片，数字和图表仍然出现", () => {
    renderReview({ mostViewed: null });

    expect(
      screen.queryByRole("region", { name: "这一年最常被翻开的一条" }),
    ).toBeNull();
    expect(screen.getByText("点点滴滴")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "哪个月写得最勤" }),
    ).toBeInTheDocument();
  });

  it("这一年没有记录：说明，并能回到最近的一年", () => {
    renderReview({
      momentCount: 0,
      imageCount: 0,
      wordCount: 0,
      commentCount: 0,
      heartbeatCount: 0,
      loveDays: 0,
      mostViewed: null,
    });

    expect(
      screen.getByRole("heading", { level: 2, name: "2026 年还没有记录" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "哪个月写得最勤" })).toBeNull();
    expect(screen.getByRole("link", { name: "看最近的一年" })).toHaveAttribute(
      "href",
      "/review",
    );
  });

  it("打印按钮靠脚本工作：没有脚本时不显示", () => {
    renderReview();

    expect(
      screen.getByRole("button", { name: "打印 / 保存 PDF" }),
    ).toHaveAttribute("data-js-only");
  });
});
