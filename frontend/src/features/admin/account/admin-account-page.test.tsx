import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AdminAccountPage } from "@/lib/api-types";
import { AdminAccountPageView } from "./admin-account-page";

const longName = "account-with-a-name-that-wraps";
const data: AdminAccountPage = {
  ok: true,
  accounts: [
    {
      id: 1,
      userName: longName,
      role: "boy",
      displayName: "一个需要完整显示出来的称呼",
      lastLoginAt: "2026-12-28 14:03",
    },
  ],
};

describe("AdminAccountPageView", () => {
  it("手机使用带字段名称的卡片，桌面保留账号表", () => {
    render(<AdminAccountPageView data={data} />);

    const cards = screen.getByRole("list", { name: "账号列表" });
    expect(cards).toHaveClass("sm:hidden");
    expect(within(cards).getByText(longName)).toHaveClass(
      "[overflow-wrap:anywhere]",
    );
    expect(within(cards).getByText("登录名")).toBeInTheDocument();
    expect(within(cards).getByText("角色")).toBeInTheDocument();
    expect(within(cards).getByText("最近登录")).toBeInTheDocument();

    const table = screen.getByRole("table", { name: "账号列表" });
    expect(table).toHaveClass("hidden");
    expect(table).toHaveClass("sm:table");
    expect(within(table).getByText(longName)).toHaveClass(
      "[overflow-wrap:anywhere]",
    );
  });
});
