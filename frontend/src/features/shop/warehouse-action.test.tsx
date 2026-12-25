import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WarehouseAction } from "./warehouse-action";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 200,
    body: { success: true, message: "已使用" },
  },
) {
  const seen: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      seen.push(path);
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

describe("WarehouseAction", () => {
  it("三个动作各打各的地址，成功后重新取这一页", async () => {
    const seen = stubBackend();
    const { rerender } = render(
      <WarehouseAction id={7} action="use" label="使用" />,
    );
    await userEvent.click(screen.getByRole("button", { name: "使用" }));
    expect(seen).toContain("/api/v1/shop/7/use");

    rerender(<WarehouseAction id={7} action="confirm" label="确认完成" />);
    await userEvent.click(screen.getByRole("button", { name: "确认完成" }));
    expect(seen).toContain("/api/v1/shop/7/confirm");

    rerender(<WarehouseAction id={7} action="cancel" label="撤回" />);
    await userEvent.click(screen.getByRole("button", { name: "撤回" }));
    expect(seen).toContain("/api/v1/shop/7/cancel");
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("失败时把后端的话说出来", async () => {
    stubBackend({
      status: 400,
      body: { ok: false, message: "当前没有待确认的核销记录" },
    });
    render(<WarehouseAction id={7} action="confirm" label="确认完成" />);

    await userEvent.click(screen.getByRole("button", { name: "确认完成" }));

    expect(toast.error).toHaveBeenCalledWith("当前没有待确认的核销记录");
    expect(refresh).not.toHaveBeenCalled();
  });
});
