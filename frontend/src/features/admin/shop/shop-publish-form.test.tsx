import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShopPresetData } from "@/lib/api-types";
import { ShopPublishForm } from "./shop-publish-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const push = vi.fn();
const presets: ShopPresetData[] = [
  {
    id: 5,
    title: "电影之夜",
    description: "一起安安静静看完",
    coverUrl: "/uploads/demo/movie.jpg",
    redeemMode: "mutualConfirm",
    isActive: true,
    sortOrder: 10,
  },
];

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 201,
    body: { success: true, message: "已经上架" },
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
  push.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ push } as never);
});

describe("ShopPublishForm", () => {
  it("没写名字先拦下；写好了发布，带上 presetId", async () => {
    const seen = stubBackend();
    render(<ShopPublishForm presets={presets} />);

    await userEvent.click(screen.getByRole("button", { name: "发布心愿" }));
    expect(screen.getByText("心愿得有个名字哦~")).toBeInTheDocument();
    expect(
      seen.filter((call) => call.path === "/api/v1/admin/shop"),
    ).toHaveLength(0);

    await userEvent.type(screen.getByLabelText(/^心愿名称/), "一起看一次日出");
    await userEvent.click(screen.getByRole("button", { name: "发布心愿" }));
    await userEvent.click(screen.getByRole("button", { name: "确认发布" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/shop"));
    expect(
      seen.find((call) => call.path === "/api/v1/admin/shop")?.body,
    ).toMatchObject({
      title: "一起看一次日出",
      price: 30,
      isPrivate: false,
      redeemMode: "mutualConfirm",
      listingDays: 30,
      validDays: 30,
      presetId: null,
    });
  });

  it("选预设只填没填过的栏目：已经写好的不被覆盖", async () => {
    render(<ShopPublishForm presets={presets} />);

    await userEvent.type(screen.getByLabelText(/^心愿名称/), "一起看一次日出");
    await userEvent.selectOptions(
      screen.getByLabelText(/^用一个预设（可选）/),
      "5",
    );

    expect(screen.getByLabelText(/^心愿名称/)).toHaveValue("一起看一次日出");
    expect(screen.getByLabelText(/^心愿描述/)).toHaveValue("一起安安静静看完");
    expect(screen.getByLabelText(/^封面图片地址（可留空）/)).toHaveValue(
      "/uploads/demo/movie.jpg",
    );
  });

  it("取消发布：不发请求，已经填好的内容原样保留", async () => {
    const seen = stubBackend();
    render(<ShopPublishForm presets={presets} />);

    await userEvent.type(screen.getByLabelText(/^心愿名称/), "一起看一次日出");
    await userEvent.click(screen.getByRole("button", { name: "发布心愿" }));
    await userEvent.click(screen.getByRole("button", { name: "取消" }));

    expect(
      seen.filter((call) => call.path === "/api/v1/admin/shop"),
    ).toHaveLength(0);
    expect(screen.getByLabelText(/^心愿名称/)).toHaveValue("一起看一次日出");
  });

  it("后端按字段拒绝：错误放到那一栏旁边，不跳走", async () => {
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: { price: "标价范围不合法，范围 1 ~ 99999" },
      },
    });
    render(<ShopPublishForm presets={presets} />);

    await userEvent.type(screen.getByLabelText(/^心愿名称/), "一起看一次日出");
    await userEvent.click(screen.getByRole("button", { name: "发布心愿" }));
    await userEvent.click(screen.getByRole("button", { name: "确认发布" }));

    expect(
      await screen.findByText("标价范围不合法，范围 1 ~ 99999"),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
