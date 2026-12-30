import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaDeleteButton } from "./media-delete-button";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function stubBackend(reply: { status: number; body: unknown }) {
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
      });
    }),
  );
  return seen;
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("删除图片", () => {
  it("确认后删除，并刷新图片库", async () => {
    const seen = stubBackend({ status: 200, body: { ok: true } });
    render(<MediaDeleteButton objectKey="uploads/photo.jpg" />);

    await userEvent.click(screen.getByRole("button", { name: "删除" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "删除" }),
    );

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(
      seen.find((call) => call.path.endsWith("/media/delete"))?.body,
    ).toEqual({ objectKey: "uploads/photo.jpg" });
  });

  it("仍被引用时不删除，列出可去修改的地方", async () => {
    stubBackend({
      status: 409,
      body: {
        ok: false,
        message: "这张图片还在使用。",
        references: [
          {
            area: "记录",
            description: "海边的下午",
            editUrl: "/admin/moments/edit/3",
          },
        ],
      },
    });
    render(<MediaDeleteButton objectKey="uploads/photo.jpg" />);

    await userEvent.click(screen.getByRole("button", { name: "删除" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "删除" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("海边的下午");
    expect(within(alert).getByRole("link", { name: "去改" })).toHaveAttribute(
      "href",
      "/admin/moments/edit/3",
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
