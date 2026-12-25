import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { anniversary, anniversaryDetail } from "@/test/fixtures";
import { AnniversaryDetailPageView } from "./anniversary-detail-page";

afterEach(() => cleanup());

const facts = () => {
  const list = screen.getByText("公历日期").closest("dl") as HTMLElement;
  const text = (label: string) =>
    [...list.querySelectorAll("dt")]
      .find((node) => node.textContent === label)
      ?.parentElement?.textContent?.replace(label, "");
  return {
    text,
    labels: [...list.querySelectorAll("dt")].map((node) => node.textContent),
  };
};

describe("AnniversaryDetailPageView", () => {
  it("标题、分类、谁记下的，和几个日子", () => {
    render(<AnniversaryDetailPageView data={anniversaryDetail()} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "第一次一起旅行" }),
    ).toBeInTheDocument();
    expect(screen.getByText("共同旅行")).toBeInTheDocument();
    expect(screen.getByText("由 小予 记下")).toBeInTheDocument();
    expect(facts().labels).toEqual(["公历日期", "农历", "下一次", "已经走过"]);
    expect(facts().text("公历日期")).toBe("2022 年 10 月 03 日");
    expect(facts().text("农历")).toBe("农历九月初八");
    expect(facts().text("下一次")).toBe("2027.10.03，还有 282 天");
    expect(facts().text("已经走过")).toBe("第 1545 天，5 周年");
  });

  it("故事正文按 HTML 排出来（不是转义后的一行文字）；有封面就显示出来", () => {
    render(
      <AnniversaryDetailPageView
        data={anniversaryDetail(
          {
            item: anniversary({
              coverUrl: "/uploads/day.jpg",
              cover: "/media/cover/day.jpg",
            }),
          },
          "<p>两张站票。</p><ul><li>一袋橘子</li></ul>",
        )}
      />,
    );

    const body = document.querySelector(".article-body");
    expect(body?.querySelector("p")).toHaveTextContent("两张站票。");
    expect(body?.querySelector("ul > li")).toHaveTextContent("一袋橘子");
    expect(body).not.toHaveTextContent("<p>");
    expect(
      document.querySelector('img[src="/media/cover/day.jpg"]'),
    ).not.toBeNull();
  });

  it("还没写故事：一句说明", () => {
    render(<AnniversaryDetailPageView data={anniversaryDetail({}, "")} />);

    expect(
      screen.getByText("这一天的故事，还等着慢慢写下来。"),
    ).toBeInTheDocument();
    expect(document.querySelector(".article-body")).toBeNull();
  });

  it("只发生一次而且已经过去的日子：没有「下一次」的天数", () => {
    render(
      <AnniversaryDetailPageView
        data={anniversaryDetail({
          item: anniversary({
            repeatYearly: false,
            nextDate: null,
            daysUntil: null,
            isArchived: true,
          }),
        })}
      />,
    );

    expect(facts().text("这个日子")).toBe("已经过去");
  });

  it("私密的日子标出来", () => {
    render(
      <AnniversaryDetailPageView
        data={anniversaryDetail({ item: anniversary({ isPrivate: true }) })}
      />,
    );

    expect(screen.getByText("私密")).toBeInTheDocument();
  });

  it("前后篇：上一个在左、下一个在右", () => {
    render(
      <AnniversaryDetailPageView
        data={anniversaryDetail({
          previous: { id: 1, title: "在一起纪念日", url: "/anniversaries/1" },
          next: { id: 2, title: "小予的生日", url: "/anniversaries/2" },
        })}
      />,
    );

    const nav = screen.getByRole("navigation", { name: "前后篇" });
    expect(within(nav).getByRole("link", { name: /上一个/ })).toHaveAttribute(
      "href",
      "/anniversaries/1",
    );
    expect(within(nav).getByRole("link", { name: /下一个/ })).toHaveAttribute(
      "href",
      "/anniversaries/2",
    );
    cleanup();

    // 只有下一篇时也出得来
    render(
      <AnniversaryDetailPageView
        data={anniversaryDetail({
          next: { id: 2, title: "小予的生日", url: "/anniversaries/2" },
        })}
      />,
    );
    expect(screen.getByRole("link", { name: /下一个/ })).toHaveAttribute(
      "href",
      "/anniversaries/2",
    );
  });
});
