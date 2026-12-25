import { render, screen, within } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdminMomentsPage } from "@/lib/api-types";
import { AdminMomentsPageView } from "./admin-moments-page";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function card(
  overrides: Partial<AdminMomentsPage["items"][number]> = {},
): AdminMomentsPage["items"][number] {
  return {
    id: 1,
    title: "海边的下午",
    slug: "seaside-afternoon",
    url: "/moments/seaside-afternoon",
    status: "published",
    momentDate: "2026-12-22T15:40:00",
    coverUrl: "/uploads/2026/seaside.jpg",
    cover: "/media/cover/2026/seaside.jpg",
    authorName: "阿明",
    isProtected: false,
    allowComment: true,
    ...overrides,
  };
}

function page(
  items: AdminMomentsPage["items"],
  overrides: Partial<AdminMomentsPage> = {},
): AdminMomentsPage {
  return {
    ok: true,
    items,
    page: 1,
    pageSize: 20,
    totalCount: items.length,
    totalPages: 1,
    hasPrevious: false,
    hasNext: false,
    ...overrides,
  };
}

function renderList(data: AdminMomentsPage) {
  vi.mocked(useRouter).mockReturnValue({ refresh: vi.fn() } as never);
  return render(<AdminMomentsPageView data={data} />);
}

describe("AdminMomentsPageView", () => {
  it("标题、一共几条、写一篇的入口", () => {
    renderList(page([card()]));

    expect(
      screen.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeInTheDocument();
    expect(screen.getByText("一共 1 条记录。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "写一篇" })).toHaveAttribute(
      "href",
      "/admin/moments/edit",
    );
  });

  it("每一条：标题能点进去编辑，下面是日期、作者、状态", () => {
    renderList(
      page([
        card(),
        card({
          id: 2,
          title: "山上的日出",
          slug: "sunrise",
          url: "/moments/sunrise",
          status: "draft",
          authorName: "小雨",
          cover: "",
          momentDate: "2026-12-20T06:05:00",
        }),
      ]),
    );

    const [first, second] = screen.getAllByRole("listitem");
    expect(
      within(first).getByRole("link", { name: "海边的下午" }),
    ).toHaveAttribute("href", "/admin/moments/edit/1");
    expect(first).toHaveTextContent("2026.12.22");
    expect(first).toHaveTextContent("阿明");
    expect(first).toHaveTextContent("已发布");

    expect(second).toHaveTextContent("山上的日出");
    expect(second).toHaveTextContent("草稿");
    expect(second).toHaveTextContent("小雨");
  });

  it("已发布的：可以查看（新标签）、编辑、删除", () => {
    renderList(page([card()]));

    const group = screen.getByRole("group", { name: "海边的下午 的操作" });
    const view = within(group).getByRole("link", { name: "查看" });
    expect(view).toHaveAttribute("href", "/moments/seaside-afternoon");
    expect(view).toHaveAttribute("target", "_blank");
    expect(view).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(within(group).getByRole("link", { name: "编辑" })).toHaveAttribute(
      "href",
      "/admin/moments/edit/1",
    );
    expect(
      within(group).getByRole("button", { name: "删除 海边的下午" }),
    ).toBeInTheDocument();
  });

  it("草稿在前台看不到，所以不给「查看」，免得点开是 404", () => {
    renderList(page([card({ status: "draft" })]));

    const group = screen.getByRole("group", { name: "海边的下午 的操作" });
    expect(within(group).queryByRole("link", { name: "查看" })).toBeNull();
    expect(
      within(group).getByRole("link", { name: "编辑" }),
    ).toBeInTheDocument();
  });

  it("上了锁的标出来", () => {
    renderList(page([card({ isProtected: true })]));

    expect(screen.getByRole("listitem")).toHaveTextContent("上锁");
  });

  it("没有封面的留一个占位，不渲染空地址的图片", () => {
    const { container } = renderList(
      page([card({ cover: "", coverUrl: null })]),
    );

    expect(container.querySelector("img")).toBeNull();
  });

  it("有封面的显示缩略图，装饰用的不重复念标题", () => {
    const { container } = renderList(page([card()]));

    const image = container.querySelector("img");
    expect(image).toHaveAttribute("src", "/media/cover/2026/seaside.jpg");
    expect(image).toHaveAttribute("alt", "");
  });

  it("一页都没有：说一声", () => {
    renderList(page([], { totalCount: 0, totalPages: 0 }));

    expect(screen.getByText("还没有任何记录。")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("多于一页时有翻页器，指向自己这一栏", () => {
    renderList(
      page([card()], {
        page: 2,
        totalCount: 45,
        totalPages: 3,
        hasPrevious: true,
        hasNext: true,
      }),
    );

    const nav = screen.getByRole("navigation", { name: "记录翻页" });
    expect(within(nav).getByRole("link", { name: "上一页" })).toHaveAttribute(
      "href",
      "/admin/moments",
    );
    expect(within(nav).getByRole("link", { name: "下一页" })).toHaveAttribute(
      "href",
      "/admin/moments?page=3",
    );
    expect(within(nav).getByText("2")).toHaveAttribute("aria-current", "page");
  });

  it("只有一页时不显示翻页器", () => {
    renderList(page([card()]));

    expect(screen.queryByRole("navigation", { name: "记录翻页" })).toBeNull();
  });

  it("没有 JavaScript 也能看清列表：整页是服务端渲染的", () => {
    vi.mocked(useRouter).mockReturnValue({ refresh: vi.fn() } as never);
    const html = renderToStaticMarkup(
      <AdminMomentsPageView data={page([card()])} />,
    );

    expect(html).toContain("海边的下午");
    expect(html).toContain("/admin/moments/edit/1");
    expect(html).toContain("已发布");
  });
});
