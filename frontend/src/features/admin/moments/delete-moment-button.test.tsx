import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteMomentButton } from "./delete-moment-button";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type Reply = { status: number; body: unknown };

const token: Reply = { status: 200, body: { ok: true, csrfToken: "token-1" } };
const deleted: Reply = { status: 200, body: { ok: true } };

/** 假的后端：取令牌单独答复，删除请求按给定的答复。 */
function stubBackend(reply: Reply) {
  const seen: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({ path, init });
      const answer = path === "/api/v1/me" ? token : reply;
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return seen;
}

const refresh = vi.fn();

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("DeleteMomentButton", () => {
  it("平时只有一个删除按钮，按钮名字里带着是哪一篇", () => {
    render(<DeleteMomentButton id={7} title="海边的下午" />);

    expect(
      screen.getByRole("button", { name: "删除 海边的下午" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("点了先问，问的时候说清楚留言也会没、找不回来", async () => {
    stubBackend(deleted);
    render(<DeleteMomentButton id={7} title="海边的下午" />);

    await userEvent.click(
      screen.getByRole("button", { name: "删除 海边的下午" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleName("删除这篇记录？");
    expect(dialog).toHaveTextContent("海边的下午");
    expect(dialog).toHaveTextContent("留言会一并删除");
    expect(dialog).toHaveTextContent("找不回来了");
    // 还没真删。
    expect(refresh).not.toHaveBeenCalled();
  });

  it("确认了才删，删的是这一篇，删完让列表重新取一遍", async () => {
    const seen = stubBackend(deleted);
    render(<DeleteMomentButton id={7} title="海边的下午" />);

    await userEvent.click(
      screen.getByRole("button", { name: "删除 海边的下午" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "删除" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    const request = seen.find((call) => call.path.includes("/delete"));
    expect(request?.path).toBe("/api/v1/admin/moments/7/delete");
    expect(request?.init.method).toBe("POST");
    expect(request?.init.headers).toMatchObject({ "x-csrf-token": "token-1" });
    expect(toast.success).toHaveBeenCalledWith("这条记录已经删掉了。");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("点了取消：什么都不发生", async () => {
    const seen = stubBackend(deleted);
    render(<DeleteMomentButton id={7} title="海边的下午" />);

    await userEvent.click(
      screen.getByRole("button", { name: "删除 海边的下午" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "取消" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(seen).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("没删成：把后端的话告诉人，对话框留着可以再试，列表不动", async () => {
    stubBackend({
      status: 500,
      body: { ok: false, message: "数据库正忙，稍后再试。" },
    });
    render(<DeleteMomentButton id={7} title="海边的下午" />);

    await userEvent.click(
      screen.getByRole("button", { name: "删除 海边的下午" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "删除" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("数据库正忙，稍后再试。"),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // 「正在删除」已经结束，按钮可以再点。
    expect(screen.getByRole("button", { name: "删除" })).toBeEnabled();
  });

  it("删的时候按钮先变成「正在删除」，不让人连点两下", async () => {
    let finish!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path === "/api/v1/me") {
          return new Response(JSON.stringify(token.body), { status: 200 });
        }
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      }),
    );
    render(<DeleteMomentButton id={7} title="海边的下午" />);

    await userEvent.click(
      screen.getByRole("button", { name: "删除 海边的下午" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "删除" }));

    const busy = await screen.findByRole("button", { name: "正在删除…" });
    expect(busy).toBeDisabled();

    await act(async () => {
      finish(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    expect(toast.success).toHaveBeenCalled();
  });

  it("没登录了：提示去登录，不刷新列表", async () => {
    stubBackend({
      status: 401,
      body: { ok: false, message: "请先登录后台。" },
    });
    render(<DeleteMomentButton id={7} title="海边的下午" />);

    await userEvent.click(
      screen.getByRole("button", { name: "删除 海边的下午" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "删除" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("请先登录后台。"),
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
