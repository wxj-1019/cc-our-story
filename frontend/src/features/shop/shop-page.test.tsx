import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ShopPage } from "@/lib/api-types";
import { ShopPageView } from "./shop-page";
import { card } from "./shop-fixtures";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function data(overrides: Partial<ShopPage> = {}): ShopPage {
  return {
    items: [
      card({ id: 1 }),
      card({ id: 2, title: "做一顿不放辣椒的晚饭", isPrivate: true }),
    ],
    page: 1,
    pageSize: 12,
    totalCount: 30,
    totalPages: 3,
    hasPrevious: false,
    hasNext: true,
    balance: 35,
    onSaleCount: 30,
    myRole: "girl",
    focus: null,
    ok: true,
    ...overrides,
  };
}

describe("ShopPageView", () => {
  it("上架中的心愿、余额、筛选和翻页都带着筛选值", () => {
    render(<ShopPageView data={data()} seller="girl" />);

    expect(screen.getByText("一起看一次日出")).toBeInTheDocument();
    expect(screen.getByText("做一顿不放辣椒的晚饭")).toBeInTheDocument();
    expect(screen.getByText("35")).toBeInTheDocument();
    expect(screen.getByText(/上架中的心愿有 30 件/)).toBeInTheDocument();
    // 筛选：当前的标出来；翻页把 seller 带上
    expect(screen.getByRole("link", { name: "她发布的" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "下一页" })).toHaveAttribute(
      "href",
      "/shop?seller=girl&page=2",
    );
    // 私密的心愿也标出来
    expect(screen.getByText("仅双方可见")).toBeInTheDocument();
    expect(document.getElementById("wish-1")).toHaveAccessibleName(
      "一起看一次日出",
    );
  });

  it("只有一页时不摆翻页器；没有心愿时给一句空状态", () => {
    render(
      <ShopPageView
        data={data({
          items: [],
          totalCount: 0,
          totalPages: 1,
          hasNext: false,
          onSaleCount: 0,
        })}
      />,
    );

    expect(
      screen.getByText(/这个筛选下暂时没有上架中的心愿/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "下一页" })).toBeNull();
  });
});
