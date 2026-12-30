import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BuyButton } from "./buy-button";
import { card } from "./shop-fixtures";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 200,
    body: { success: true, message: "已放入心愿仓库" },
  },
) {
  const seen: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({
        path,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      const answer =
        path === "/api/v1/me"
          ? { status: 200, body: { ok: true, csrfToken: "token-1" } }
          : reply;
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return seen;
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("BuyButton", () => {
  it("访客：提示登录后才能兑换", () => {
    render(<BuyButton item={card()} myRole="guest" balance={0} />);
    expect(screen.getByText("登录后才能兑换")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "立即兑换" })).toBeNull();
  });

  it("自己发布的：不去买自己的心愿", () => {
    render(<BuyButton item={card()} myRole="boy" balance={100} />);
    expect(screen.getByText("你发布的心愿")).toBeInTheDocument();
  });

  it("不在货架上：直接写状态", () => {
    render(
      <BuyButton
        item={card({ status: "used", statusName: "已使用", isOnSale: false })}
        myRole="girl"
        balance={100}
      />,
    );
    expect(screen.getByText("已使用")).toBeInTheDocument();
  });

  it("心意不够：说清楚还差多少", () => {
    render(<BuyButton item={card({ price: 20 })} myRole="girl" balance={5} />);
    expect(screen.getByText("还差 15 心意")).toBeInTheDocument();
  });

  it("能兑换：成功就重新取这一页", async () => {
    const seen = stubBackend();
    render(<BuyButton item={card({ id: 7 })} myRole="girl" balance={50} />);

    await userEvent.click(screen.getByRole("button", { name: "立即兑换" }));
    await userEvent.click(screen.getByRole("button", { name: "确认兑换" }));

    expect(refresh).toHaveBeenCalled();
    expect(seen.some((call) => call.path === "/api/v1/shop/7/purchase")).toBe(
      true,
    );
    expect(toast.success).toHaveBeenCalledWith("已放入心愿仓库");
  });

  it("取消兑换：不发请求，焦点回到立即兑换", async () => {
    const seen = stubBackend();
    render(<BuyButton item={card({ id: 7 })} myRole="girl" balance={50} />);
    const trigger = screen.getByRole("button", { name: "立即兑换" });

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("button", { name: "取消" }));

    expect(seen.some((call) => call.path === "/api/v1/shop/7/purchase")).toBe(
      false,
    );
    expect(trigger).toHaveFocus();
  });

  it("兑换失败：把后端的话说出来", async () => {
    stubBackend({
      status: 400,
      body: { ok: false, message: "这件心愿已经不在货架上了" },
    });
    render(<BuyButton item={card({ id: 7 })} myRole="girl" balance={50} />);

    await userEvent.click(screen.getByRole("button", { name: "立即兑换" }));
    await userEvent.click(screen.getByRole("button", { name: "确认兑换" }));

    expect(toast.error).toHaveBeenCalledWith("这件心愿已经不在货架上了");
    expect(refresh).not.toHaveBeenCalled();
  });
});
