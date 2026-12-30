import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommentActions } from "./comment-actions";
import type { AdminCommentData } from "@/lib/api-types";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const comment: AdminCommentData = {
  id: 8,
  momentTitle: "周末散步",
  momentUrl: "/moments/walk",
  parentId: null,
  authorName: "小满",
  content: "这一张真好看。",
  isApproved: true,
  source: "guest",
  createdAt: "2026-12-25 20:00",
};
const refresh = vi.fn();

function stubBackend() {
  const seen: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({
        path,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      const body =
        path === "/api/v1/me"
          ? { ok: true, csrfToken: "token-1" }
          : { ok: true };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  return seen;
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("留言操作", () => {
  it("放出中的留言可以压下，并重新取列表", async () => {
    const seen = stubBackend();
    render(<CommentActions comment={comment} />);

    await userEvent.click(screen.getByRole("button", { name: "压下" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(seen.find((call) => call.path.includes("/toggle"))).toMatchObject({
      path: "/api/v1/admin/comments/8/toggle",
      body: { approved: false },
    });
  });

  it("删除先确认，取消不会发请求", async () => {
    const seen = stubBackend();
    render(<CommentActions comment={comment} />);

    await userEvent.click(screen.getByRole("button", { name: "删除" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("找不回来");
    await userEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(seen).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "删除" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "删除" }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(
      seen.some((call) => call.path === "/api/v1/admin/comments/8/delete"),
    ).toBe(true);
  });
});
