import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMomentsPage } from "@/lib/api-types";
import { getAdminMoments } from "@/lib/api";
import AdminMomentsRoute from "./page";

vi.mock("@/lib/api", () => ({ getAdminMoments: vi.fn() }));
vi.mock("@/features/admin/moments/admin-moments-page", () => ({
  // 只看路由把什么交给了视图，不真的画列表。
  AdminMomentsPageView: () => null,
}));

const empty = (page: number): AdminMomentsPage => ({
  ok: true,
  items: [],
  page,
  pageSize: 20,
  totalCount: 0,
  totalPages: 0,
  hasPrevious: false,
  hasNext: false,
});

const render = (searchParams: Record<string, string | string[] | undefined>) =>
  AdminMomentsRoute({ searchParams: Promise.resolve(searchParams) });

beforeEach(() => {
  vi.mocked(getAdminMoments).mockReset();
  vi.mocked(getAdminMoments).mockImplementation(async (page) => empty(page));
});

describe("/admin/moments", () => {
  it("没有页码就是第 1 页", async () => {
    const view = await render({});

    expect(getAdminMoments).toHaveBeenCalledWith(1);
    expect(view).toMatchObject({ props: { data: { page: 1 } } });
  });

  it("按地址里的页码取", async () => {
    const view = await render({ page: "3" });

    expect(getAdminMoments).toHaveBeenCalledWith(3);
    expect(view).toMatchObject({ props: { data: { page: 3 } } });
  });

  it("页码不是数字、是 0 或负数：都当第 1 页；小数向下取整", async () => {
    for (const page of ["abc", "0", "-2", ""]) {
      await render({ page });
    }
    await render({ page: "1.9" });

    expect(vi.mocked(getAdminMoments).mock.calls.map(([page]) => page)).toEqual(
      [1, 1, 1, 1, 1],
    );
  });

  it("页码后面带了别的东西（分享链接被加参数时会出现）：按前面的数字算", async () => {
    await render({ page: "4x" });

    expect(getAdminMoments).toHaveBeenCalledWith(4);
  });

  it("同样的参数写了两遍：取第一个", async () => {
    await render({ page: ["6", "9"] });

    expect(getAdminMoments).toHaveBeenCalledWith(6);
  });
});
