import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AdminShopPage } from "@/lib/api-types";
import { AdminShopPageView } from "./admin-shop-page";
import { card } from "@/features/shop/shop-fixtures";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function data(overrides: Partial<AdminShopPage> = {}): AdminShopPage {
  return {
    items: [
      card({ id: 1, sellerRole: "boy" }),
      card({
        id: 2,
        title: "电影之夜",
        sellerRole: "girl",
        buyerRole: "boy",
        buyerName: "阿明",
        status: "pendingConfirm",
        statusName: "待履约",
      }),
      card({
        id: 3,
        title: "旧书市集",
        status: "used",
        statusName: "已使用",
        isFinal: true,
      }),
    ],
    page: 1,
    pageSize: 20,
    totalCount: 3,
    totalPages: 1,
    hasPrevious: false,
    hasNext: false,
    balances: [
      { role: "boy", name: "阿明", balance: 12, earned: 40, spent: 28 },
      { role: "girl", name: "小予", balance: 8, earned: 30, spent: 22 },
    ],
    presets: [
      {
        id: 5,
        title: "电影之夜",
        description: "一起安安静静看完",
        coverUrl: null,
        redeemMode: "mutualConfirm",
        isActive: true,
        sortOrder: 10,
      },
    ],
    ok: true,
    ...overrides,
  };
}

describe("AdminShopPageView", () => {
  it("全部状态的心愿都在，动作按身份给链接或说明", () => {
    render(<AdminShopPageView data={data()} myRole="girl" />);

    // 对方上架的：可以立即兑换；自己发布的要去确认
    expect(screen.getByRole("link", { name: "立即兑换" })).toHaveAttribute(
      "href",
      "/shop?focus=1",
    );
    expect(screen.getByRole("link", { name: "前往确认" })).toHaveAttribute(
      "href",
      "/shop/warehouse?focus=2",
    );
    expect(screen.getByText("已使用")).toBeInTheDocument();
    // 两个人的余额都在
    expect(screen.getByText(/阿明：12 心意/)).toBeInTheDocument();
    expect(screen.getByText(/小予：8 心意/)).toBeInTheDocument();
    // 预设：启用中，能停用、能删
    expect(screen.getAllByText("电影之夜").length).toBeGreaterThan(0);
    expect(screen.getByText("启用中")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "停用" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除" })).toBeInTheDocument();
    // 发布入口
    expect(screen.getByRole("link", { name: "发布心愿" })).toHaveAttribute(
      "href",
      "/admin/shop/publish",
    );
  });

  it("没有心愿时给一句空状态", () => {
    render(
      <AdminShopPageView
        data={data({ items: [], totalCount: 0 })}
        myRole="boy"
      />,
    );
    expect(screen.getByText("还没有心愿。")).toBeInTheDocument();
  });

  it("自己发布的和等着对方做的，只给一句说明", () => {
    render(<AdminShopPageView data={data()} myRole="boy" />);

    // 自己上架的那件是「等待兑换」，等着对方确认的是「等待确认」
    expect(screen.getByText("等待兑换")).toBeInTheDocument();
    expect(screen.getByText("等待确认")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "立即兑换" })).toBeNull();
  });
});
