import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PresetButtons } from "./preset-buttons";
import { PresetForm } from "./preset-form";
import type { ShopPresetData } from "@/lib/api-types";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 200,
    body: { ok: true },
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
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("PresetForm", () => {
  it("没填名字先拦下；填好了创建并清空", async () => {
    const seen = stubBackend({ status: 201, body: { ok: true, id: 9 } });
    render(<PresetForm />);

    await userEvent.click(screen.getByRole("button", { name: "新建预设" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "请填写心愿名称",
    );

    await userEvent.type(screen.getByLabelText("心愿名称"), "电影之夜");
    await userEvent.type(screen.getByLabelText("心愿描述"), "一起安安静静看完");
    await userEvent.click(screen.getByRole("button", { name: "新建预设" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(
      seen.find((call) => call.path === "/api/v1/admin/shop/presets")?.body,
    ).toMatchObject({
      title: "电影之夜",
      description: "一起安安静静看完",
      redeemMode: "mutualConfirm",
      sortOrder: 0,
    });
    expect(screen.getByLabelText("心愿名称")).toHaveValue("");
  });
});

describe("PresetButtons", () => {
  it("启用中的可以停用，删除要先问一句", async () => {
    const seen = stubBackend();
    const preset: ShopPresetData = {
      id: 5,
      title: "电影之夜",
      description: "",
      coverUrl: null,
      redeemMode: "mutualConfirm",
      isActive: true,
      sortOrder: 10,
    };
    render(<PresetButtons preset={preset} />);

    await userEvent.click(screen.getByRole("button", { name: "停用" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(seen.find((call) => call.path.includes("/toggle"))?.body).toEqual({
      active: false,
    });

    await userEvent.click(screen.getByRole("button", { name: "删除" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("已经发布的心愿不受影响");
    await userEvent.click(within(dialog).getByRole("button", { name: "删除" }));
    expect(seen.some((call) => call.path.includes("/delete"))).toBe(true);
  });
});
