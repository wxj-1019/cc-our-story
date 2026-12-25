import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WarehousePage } from "@/lib/api-types";
import { WarehousePageView } from "./warehouse-page";
import { card } from "./shop-fixtures";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function data(overrides: Partial<WarehousePage> = {}): WarehousePage {
  return {
    holdings: [
      card({ id: 1, status: "redeemed", statusName: "可使用" }),
      card({
        id: 2,
        title: "电影之夜",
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
    promises: [
      card({
        id: 4,
        title: "牵手逛一圈旧书市集",
        status: "pendingConfirm",
        statusName: "待履约",
      }),
    ],
    balance: 30,
    ledger: {
      items: [
        {
          id: 11,
          changeAmount: -20,
          reason: "purchase",
          reasonName: "兑换心愿",
          note: "一起看一次日出",
          isBackfill: false,
          createdAt: "2026-12-25T10:00:00",
        },
        {
          id: 10,
          changeAmount: 8,
          reason: "momentPublished",
          reasonName: "点点滴滴",
          note: "海边的下午",
          isBackfill: false,
          createdAt: "2026-12-22T15:40:00",
        },
      ],
      page: 1,
      pageSize: 20,
      totalCount: 41,
      totalPages: 3,
      hasPrevious: false,
      hasNext: true,
    },
    ok: true,
    ...overrides,
  };
}

describe("WarehousePageView", () => {
  it("我兑换的、等我履约的、心意账单三块都在，按钮按状态给", () => {
    render(<WarehousePageView data={data()} />);

    // 能用的给「使用」；待确认的给「撤回」；已经用掉的只写状态
    expect(screen.getByRole("button", { name: "使用" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "撤回" })).toBeInTheDocument();
    expect(screen.getAllByText("已使用").length).toBeGreaterThan(0);
    expect(screen.getByText("已发起使用，等待对方确认")).toBeInTheDocument();
    // 等我履约的：确认和还没做到
    expect(
      screen.getByRole("button", { name: "确认完成" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "还没做到" }),
    ).toBeInTheDocument();

    // 账单：正数负数、原因、备注、时间、翻页
    expect(screen.getByText("-20")).toBeInTheDocument();
    expect(screen.getByText("+8")).toBeInTheDocument();
    expect(screen.getByText("兑换心愿")).toBeInTheDocument();
    expect(screen.getByText("点点滴滴")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "下一页" })).toHaveAttribute(
      "href",
      "/shop/warehouse?page=2",
    );
  });

  it("都是空的：三块各给一句空状态", () => {
    const empty = data();
    empty.holdings = [];
    empty.promises = [];
    empty.ledger = {
      ...empty.ledger,
      items: [],
      totalCount: 0,
      totalPages: 1,
      hasNext: false,
    };
    render(<WarehousePageView data={empty} />);

    expect(screen.getByText("现在没有等我确认的心愿。")).toBeInTheDocument();
    expect(screen.getByText(/仓库还空着/)).toBeInTheDocument();
    expect(screen.getByText("还没有心意变动。")).toBeInTheDocument();
  });
});
