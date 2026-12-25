import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { moment, momentsPage } from "@/test/fixtures";
import type {
  MomentCard,
  MomentsPage as MomentsPageData,
} from "@/lib/api-types";
import { MomentsPageView } from "./moments-page";

function renderList(
  items: MomentCard[],
  overrides: Partial<MomentsPageData> = {},
  {
    authenticated = false,
    page,
  }: { authenticated?: boolean; page?: number } = {},
) {
  const data = momentsPage(items, overrides);
  const view = render(
    <MomentsPageView
      data={data}
      page={page ?? data.page}
      authenticated={authenticated}
    />,
  );
  return { ...view, data };
}

const older = (
  id: number,
  title: string,
  date: string,
  extra: Partial<MomentCard> = {},
) =>
  moment({
    id,
    title,
    slug: `m-${id}`,
    momentDate: date,
    url: `/moments/m-${id}`,
    ...extra,
  });

describe("MomentsPageView", () => {
  const items = [
    older(1, "海边的下午", "2026-12-22T00:00:00"),
    older(2, "周末的厨房实验", "2026-12-16T00:00:00"),
    older(3, "雪夜散步", "2025-12-25T00:00:00"),
    older(4, "第一次一起看海", "2024-12-25T00:00:00"),
  ];

  it("标题、统计：几个瞬间、相恋第几天", () => {
    renderList(items);

    expect(
      screen.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeInTheDocument();
    expect(screen.getByText("4 个瞬间")).toBeInTheDocument();
    expect(screen.getByText("相恋第 2030 天")).toBeInTheDocument();
    expect(
      screen.getByText("日子没有大小，和你有关的每一刻都值得收藏。"),
    ).toBeInTheDocument();
  });

  it("按年份分组，每组有自己的标题", () => {
    renderList(items);

    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual(["2026", "2025", "2024"]);

    const groups = screen.getAllByRole("region");
    expect(
      groups.map((group) => group.getAttribute("aria-labelledby")),
    ).toEqual(["moments-year-0", "moments-year-1", "moments-year-2"]);
    expect(
      within(groups[0])
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["海边的下午", "周末的厨房实验"]);
    expect(
      within(groups[1]).getByRole("heading", { level: 3 }),
    ).toHaveTextContent("雪夜散步");
  });

  it("每张卡片是一个链接：日期、心情、地点、第几天、标题、摘要、谁记录的", () => {
    renderList(items);

    const card = screen.getByRole("link", { name: /海边的下午/ });
    expect(card).toHaveAttribute("href", "/moments/m-1");
    expect(card).toHaveTextContent("2026.12.22");
    // 宽屏左侧日期栏不在卡片里，它和卡片里的日期是同一个值。
    expect(screen.getByText("22").closest("time")).toHaveTextContent(
      "22DEC2026",
    );
    expect(card).toHaveTextContent("开心");
    expect(card).toHaveTextContent("青岛");
    expect(card).toHaveTextContent("第 2030 天");
    expect(card).toHaveTextContent("风很大，照片里全是笑。");
    expect(card).toHaveTextContent("由 阿明 记录");
    expect(card).toHaveTextContent("查看这段回忆");

    // 机器可读的日期两边一致。
    expect(card.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-12-22T00:00:00",
    );
    expect(screen.getByText("22").closest("time")).toHaveAttribute(
      "datetime",
      "2026-12-22T00:00:00",
    );

    // 整张卡片只有一个链接，里面的标题不是另一个可点的目标。
    expect(card.querySelectorAll("a")).toHaveLength(0);
  });

  it("上锁的记录标出锁定状态，提示要输入密码", () => {
    renderList([
      moment({
        title: "写给未来的一封信",
        isProtected: true,
        isLocked: true,
        excerpt: "这段回忆已上锁，输入密码后才能查看",
      }),
    ]);

    const card = screen.getByRole("link", { name: /写给未来的一封信/ });
    expect(card).toHaveTextContent("已上锁");
    expect(card).toHaveTextContent("输入密码打开");
    expect(card).not.toHaveTextContent("查看这段回忆");
    // 这一页只有这一条。
    expect(screen.getByText("1 个瞬间")).toBeInTheDocument();
  });

  it("个人模式：接口给的「在一起天数」是 0，统计里就没有这一项", () => {
    renderList(
      items.map((item) => ({ ...item, loveDay: 0 })),
      { loveDays: 0 },
    );

    expect(screen.queryByText(/相恋第/)).not.toBeInTheDocument();
    expect(screen.queryByText(/第 \d+ 天/)).not.toBeInTheDocument();
    expect(screen.getByText("4 个瞬间")).toBeInTheDocument();
  });

  it("访客看不到「记录这一刻」；登录后能看到，指向后台编辑页", () => {
    const guest = renderList(items);
    expect(screen.queryByRole("link", { name: "记录这一刻" })).toBeNull();
    guest.unmount();

    renderList(items, {}, { authenticated: true });
    expect(screen.getByRole("link", { name: "记录这一刻" })).toHaveAttribute(
      "href",
      "/admin/moments/edit",
    );
  });

  it("一条记录都没有：空状态", () => {
    renderList([]);

    expect(
      screen.getByRole("heading", { level: 2, name: "第一段回忆，等你来写" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "翻页" })).toBeNull();
    expect(screen.queryByText(/个瞬间/)).toBeNull();
  });

  it("翻过了最后一页：说明这一页没有记录，并给出回第一页的链接", () => {
    renderList([], { page: 4, totalPages: 3, totalCount: 25 }, { page: 4 });

    expect(
      screen.getByRole("heading", { level: 2, name: "这一页还没有记录" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "回到第一页" })).toHaveAttribute(
      "href",
      "/moments",
    );
  });

  it("页数多了出现翻页器，当前页标出来", () => {
    renderList(items, { page: 2, totalPages: 3, totalCount: 25 }, { page: 2 });

    const nav = screen.getByRole("navigation", { name: "翻页" });
    expect(within(nav).getByText("2")).toHaveAttribute("aria-current", "page");
  });
});
