import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { arcanaName, TarotPageView, topCardsText } from "./tarot-page";
import { tarotPage, tarotReading } from "./tarot-fixtures";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

describe("TarotPageView", () => {
  it("页头、牌桌、统计和历史；抽牌要 JavaScript 的提示也给到", () => {
    render(
      <TarotPageView
        data={tarotPage({ todayReadings: 1, todayStatus: "今日已抽「星星」" })}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "塔罗占卜" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: "静心提问" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "开始洗牌" })).toBeTruthy();
    expect(screen.getByText("今日已抽「星星」")).toBeTruthy();
    expect(screen.queryByText("今天 1 次")).toBeNull();
    expect(screen.queryByText("今天抽了")).toBeNull();
    expect(screen.getByRole("heading", { name: "我们抽过的牌" })).toBeTruthy();
    expect(document.querySelector("[data-slot='tarot-hero']")).not.toBeNull();
    expect(document.querySelector("#tarot-ritual")).not.toBeNull();
    expect(document.querySelector("noscript")).not.toBeNull();
  });

  it("每条历史记录链到自己的详情页，缩略牌面和问题都在", () => {
    render(<TarotPageView data={tarotPage()} />);

    const history = screen.getByRole("region", { name: "我们抽过的牌" });
    const links = within(history).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/tarot/readings/1",
      "/tarot/readings/2",
    ]);
    expect(links[0]).toHaveTextContent("时间之流");
    expect(links[0]).toHaveTextContent("男主 · 2026.12.30");
    expect(links[0]).toHaveTextContent("「新的一年，我们的关系会怎么走？」");
    expect(links[0]).toHaveTextContent("愚者 · 正位");
    expect(links[0]).toHaveTextContent("星星 · 逆位");
    expect(links[1]).toHaveTextContent("一牌");
    expect(links[0]!.querySelectorAll(".tarot-card")).toHaveLength(3);
    expect(links[1]!.querySelectorAll(".tarot-card")).toHaveLength(1);
  });

  it("还没有抽过牌：统计整块不出现，历史是一句等待", () => {
    render(
      <TarotPageView
        data={tarotPage({
          history: [],
          totalCount: 0,
          totalReadings: 0,
          todayReadings: 0,
          majorCardCount: 0,
          topCards: [],
        })}
      />,
    );
    expect(screen.queryByText("一共抽了")).toBeNull();
    expect(screen.getByText(/还没有抽过牌/)).toBeTruthy();
    expect(document.querySelector(".empty-state")).not.toBeNull();
    expect(
      screen.queryByRole("navigation", { name: "翻看占卜记录" }),
    ).toBeNull();
  });

  it("翻页器在多页时出现", () => {
    render(
      <TarotPageView
        data={tarotPage({
          page: 2,
          totalCount: 17,
          totalPages: 3,
          hasPrevious: true,
          hasNext: true,
        })}
      />,
    );
    const nav = screen.getByRole("navigation", { name: "翻看占卜记录" });
    // 第 1 页就是栏目本身，不带参数
    expect(within(nav).getByRole("link", { name: "上一页" })).toHaveAttribute(
      "href",
      "/tarot",
    );
    expect(within(nav).getByRole("link", { name: "下一页" })).toHaveAttribute(
      "href",
      "/tarot?page=3",
    );
  });

  it("统计里的文案", () => {
    expect(topCardsText(tarotPage().topCards)).toBe(
      "愚者 ×1、星星 ×1、太阳 ×1",
    );
    expect(topCardsText([])).toBe("还没有出现过的牌");
    expect(arcanaName("major")).toBe("大阿卡纳");
    expect(arcanaName("cups")).toBe("圣杯");
    expect(arcanaName("别的")).toBe("别的");
  });

  it("牌桌是普通卡片（接天气光边），单张牌不是", () => {
    const { container } = render(
      <TarotPageView data={tarotPage({ history: [tarotReading()] })} />,
    );
    expect(
      container.querySelector("[data-slot='card'].tarot-table"),
    ).not.toBeNull();
    expect(
      container.querySelectorAll(".tarot-card[data-slot='card']"),
    ).toHaveLength(0);
  });
});
