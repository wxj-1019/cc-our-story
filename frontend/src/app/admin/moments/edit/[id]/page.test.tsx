import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMomentEdit } from "@/lib/api-types";
import { ApiError, getAdminMoment } from "@/lib/api";
import EditMomentRoute from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));
// 只换掉取数那一个；ApiError 要用真的，路由靠它认「是不是 404」。
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  getAdminMoment: vi.fn(),
}));
vi.mock("@/features/admin/moments/moment-editor", () => ({
  MomentEditor: () => null,
}));

const existing: AdminMomentEdit = {
  id: 12,
  title: "海边的下午",
  slug: "seaside",
  content: "风很大。",
  summary: null,
  coverUrl: null,
  mood: null,
  location: null,
  momentDate: "2026-12-22T15:40:00",
  hasPassword: false,
  status: "published",
  allowComment: true,
  url: "/moments/seaside",
};

const render = (id: string) =>
  EditMomentRoute({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.mocked(getAdminMoment).mockReset();
  vi.mocked(getAdminMoment).mockResolvedValue(existing);
});

describe("/admin/moments/edit/[id]", () => {
  it("按地址里的编号取这一篇，交给编辑器", async () => {
    const view = await render("12");

    expect(getAdminMoment).toHaveBeenCalledWith(12);
    expect(view).toMatchObject({ props: { moment: existing } });
  });

  it("编号不是数字：404，不去问后端", async () => {
    for (const id of ["abc", "", "-"]) {
      await expect(render(id)).rejects.toThrow("NOT_FOUND");
    }
    expect(getAdminMoment).not.toHaveBeenCalled();
  });

  it("编号是 0 或负数：404", async () => {
    for (const id of ["0", "-3"]) {
      await expect(render(id)).rejects.toThrow("NOT_FOUND");
    }
    expect(getAdminMoment).not.toHaveBeenCalled();
  });

  it("记录已经不存在了：404", async () => {
    vi.mocked(getAdminMoment).mockRejectedValue(
      new ApiError(404, "这条记录不存在。"),
    );

    await expect(render("99")).rejects.toThrow("NOT_FOUND");
  });

  it("后端出了别的错：照实抛出去，不装成「记录不存在」", async () => {
    vi.mocked(getAdminMoment).mockRejectedValue(
      new ApiError(500, "服务暂时没有响应，请稍后重试。"),
    );

    await expect(render("12")).rejects.toThrow(
      "服务暂时没有响应，请稍后重试。",
    );
  });
});
