import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AdminMomentsPage } from "@/lib/api-types";
import { AdminHomePage } from "./admin-home";

function card(overrides: Partial<AdminMomentsPage["items"][number]> = {}) {
  return {
    id: 1,
    title: "海边的下午",
    slug: "seaside-afternoon",
    url: "/moments/seaside-afternoon",
    status: "published",
    momentDate: "2026-12-22T15:40:00",
    coverUrl: null,
    cover: "",
    authorName: "阿明",
    isProtected: false,
    allowComment: true,
    ...overrides,
  };
}

function page(
  items: ReturnType<typeof card>[],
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

function renderHome(moments: AdminMomentsPage, personal = false) {
  return render(<AdminHomePage moments={moments} personal={personal} />);
}

const couplePending = [
  "纪念日",
  "留言",
  "氛围组",
  "图片",
  "通知",
  "导出备份",
  "站点设置",
  "账号",
];
const personalPending = couplePending.filter(
  (label) => !["心有灵犀", "心意商城", "氛围组", "花信如期"].includes(label),
);

describe("AdminHomePage", () => {
  it("写下第一篇的入口，和去全部记录的入口", () => {
    renderHome(page([card()]));

    expect(screen.getByRole("link", { name: "写一篇" })).toHaveAttribute(
      "href",
      "/admin/moments/edit",
    );
    expect(screen.getByRole("link", { name: /全部记录/ })).toHaveAttribute(
      "href",
      "/admin/moments",
    );
  });

  it("说出一共几篇、其中几篇是草稿（总数按接口给的，不只数这一页）", () => {
    renderHome(
      page([card(), card({ id: 2, title: "新年烟花", status: "draft" })], {
        totalCount: 37,
      }),
    );

    expect(screen.getByText(/一共/)).toHaveTextContent(
      "一共 37 篇，其中 1 篇还是草稿",
    );
  });

  it("没有草稿时不提草稿", () => {
    renderHome(page([card()]));

    expect(screen.getByText(/一共/)).toHaveTextContent("一共 1 篇");
    expect(screen.getByText(/一共/)).not.toHaveTextContent("草稿");
  });

  it("最近 5 篇能点进去编辑，草稿标出来", () => {
    renderHome(
      page(
        Array.from({ length: 7 }, (_, index) =>
          card({
            id: index + 1,
            title: `第 ${index + 1} 篇`,
            slug: `no-${index + 1}`,
          }),
        ),
      ),
    );

    const list = screen.getAllByRole("list")[0];
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    expect(within(list).getByRole("link", { name: /第 1 篇/ })).toHaveAttribute(
      "href",
      "/admin/moments/edit/1",
    );
    expect(screen.queryByRole("link", { name: /第 6 篇/ })).toBeNull();
  });

  it("一篇都没有时说明从哪儿开始", () => {
    renderHome(page([]));

    expect(
      screen.getByText("还没有记录，从第一篇开始吧。"),
    ).toBeInTheDocument();
  });

  it("其余栏目：还没迁过来的只列名字，不给点开就是 404 的链接", () => {
    renderHome(page([card()]));

    const others = screen.getByRole("region", { name: "其余栏目" });
    expect(within(others).getAllByRole("listitem")).toHaveLength(11);
    for (const label of couplePending) {
      expect(
        within(others).queryByRole("link", { name: new RegExp(label) }),
        label,
      ).toBeNull();
      expect(within(others).getByText(label), label).toBeInTheDocument();
    }
  });

  it("个人模式下不留情侣栏目", () => {
    renderHome(page([card()]), true);

    const others = screen.getByRole("region", { name: "其余栏目" });
    expect(within(others).getAllByRole("listitem")).toHaveLength(7);
    for (const label of personalPending) {
      expect(within(others).getByText(label)).toBeInTheDocument();
    }
  });
});
