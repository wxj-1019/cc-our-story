import { render, screen, waitFor, within } from "@testing-library/react";
import { useRouter } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "@/lib/api-types";
import { Providers } from "@/lib/providers";
import { momentDetail } from "@/test/fixtures";
import { MomentDetailPageView } from "./moment-detail-page";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

const bootstrap: Bootstrap = {
  ok: true,
  authenticated: false,
  user: null,
  site: {
    title: "我们的小站",
    description: "",
    colorMode: "auto",
    membersOnly: false,
    personalMode: false,
  },
  today: "2026-12-25",
  csrfToken: "t",
};

/** 假的后端：取令牌和写请求都答「好」。记下发了哪些写请求（不算取令牌那一次）。 */
function stubBackend() {
  const seen: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({ path, init });
      const body = path === "/api/v1/me" ? bootstrap : { ok: true };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return () => seen.filter((call) => call.path !== "/api/v1/me");
}

function renderDetail(
  overrides: Parameters<typeof momentDetail>[0] = {},
  contentHtml = "<p>风很大。</p>",
  returnTo?: string,
) {
  vi.mocked(useRouter).mockReturnValue({ refresh: vi.fn() } as never);
  const data = momentDetail(overrides, contentHtml);
  render(
    <Providers bootstrap={bootstrap}>
      <MomentDetailPageView data={data} returnTo={returnTo} />
    </Providers>,
  );
  return data;
}

const article = () => {
  const body = document.querySelector(".article-body");
  if (!body) throw new Error("正文不存在");
  return body;
};

// 正文显示出来会自动报一次浏览；所有用例都接上假后端，不发真请求。
beforeEach(() => stubBackend());

afterEach(() => vi.unstubAllGlobals());

describe("MomentDetailPageView", () => {
  it("标题、日期、标签、署名、留言数，正文原样输出", () => {
    renderDetail(
      {},
      "<p>风很大。</p><blockquote><p>下次还来。</p></blockquote>",
    );

    const title = screen.getByRole("heading", { level: 1, name: "海边的下午" });
    expect(title).toHaveAttribute("tabindex", "-1");
    expect(screen.getByText("2026 年 12 月 04 日")).toHaveAttribute(
      "datetime",
      "2026-12-04T00:00:00",
    );
    expect(screen.getByText("开心")).toBeInTheDocument();
    expect(screen.getByText("青岛")).toBeInTheDocument();
    expect(screen.getByText("第 2030 天")).toBeInTheDocument();
    expect(screen.getByText(/由 阿明 记录/)).toBeInTheDocument();
    expect(screen.getByText("2 条留言")).toBeInTheDocument();
    expect(article().innerHTML).toBe(
      "<p>风很大。</p><blockquote><p>下次还来。</p></blockquote>",
    );
    expect(screen.getByRole("link", { name: "返回点点滴滴" })).toHaveAttribute(
      "href",
      "/moments",
    );
  });

  it("从照片墙进来时返回链接保留筛选、页码和照片定位点", () => {
    const returnTo = "/album?year=2026&page=2#album-photo-moment-1-0";
    renderDetail({}, "<p>风很大。</p>", returnTo);

    expect(screen.getByRole("link", { name: "返回照片墙" })).toHaveAttribute(
      "href",
      returnTo,
    );
    expect(screen.queryByRole("link", { name: "返回点点滴滴" })).toBeNull();
  });

  it("上一篇、下一篇：更早的在后端给的 previous，更新的在 next", () => {
    renderDetail({
      previous: {
        title: "周末的厨房实验",
        slug: "kitchen",
        url: "/moments/kitchen",
      },
      next: { title: "雪夜散步", slug: "snow", url: "/moments/snow" },
    });

    const nav = screen.getByRole("navigation", { name: "更早和更新的记录" });
    const previous = within(nav).getByRole("link", { name: /更早的一篇/ });
    const next = within(nav).getByRole("link", { name: /更新的一篇/ });
    expect(previous).toHaveAttribute("href", "/moments/kitchen");
    expect(previous).toHaveAttribute("rel", "prev");
    expect(previous).toHaveTextContent("周末的厨房实验");
    expect(next).toHaveAttribute("href", "/moments/snow");
    expect(next).toHaveAttribute("rel", "next");
    expect(next).toHaveTextContent("雪夜散步");
  });

  it("全站只有这一篇：两头都没有可去的，整块导航不渲染", () => {
    renderDetail();

    expect(
      screen.queryByRole("navigation", { name: "更早和更新的记录" }),
    ).toBeNull();
    expect(screen.queryByText("已经是最早的记录了")).toBeNull();
    expect(screen.queryByText("已经是最新的记录了")).toBeNull();
  });

  it("到头了：那一侧不是链接，说明已经是最早或最新；另一侧照常是链接", () => {
    renderDetail({
      next: { title: "雪夜散步", slug: "snow", url: "/moments/snow" },
    });

    const nav = screen.getByRole("navigation", { name: "更早和更新的记录" });
    expect(within(nav).getByText("已经是最早的记录了").closest("a")).toBeNull();
    expect(within(nav).queryByText("已经是最新的记录了")).toBeNull();
    expect(within(nav).getAllByRole("link")).toHaveLength(1);
    expect(
      within(nav).getByRole("link", { name: /更新的一篇/ }),
    ).toHaveAttribute("href", "/moments/snow");
  });

  it("没有留言时写「暂无留言」", () => {
    renderDetail({ commentCount: 0 });

    expect(screen.getByText("暂无留言")).toBeInTheDocument();
  });

  it("上锁又没解开：不给正文，换成密码表单，也不记这次浏览", () => {
    const writes = stubBackend();
    renderDetail({ isProtected: true, isLocked: true }, "");

    expect(screen.queryByText("这是一段上了锁的回忆")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "海边的下午" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已上锁")).toBeInTheDocument();
    expect(document.querySelector(".article-body")).toBeNull();
    expect(screen.getByLabelText("密码")).toHaveAttribute("type", "password");
    expect(writes()).toHaveLength(0);
  });

  it("上过锁、已经解锁：标出「已解锁」，正文照常显示", () => {
    renderDetail({ isProtected: true, isLocked: false });

    expect(screen.getByText("已解锁")).toBeInTheDocument();
    expect(article()).toHaveTextContent("风很大。");
  });

  it("正文显示出来以后，向后端报一次浏览", async () => {
    const writes = stubBackend();
    // 同一页里一篇记录只报一次；别的用例已经显示过默认的那一篇，这里换一篇。
    renderDetail({ slug: "viewed" });

    await waitFor(() => expect(writes()).toHaveLength(1));
    const { path, init } = writes()[0];
    expect(path).toBe("/api/v1/moments/viewed/view");
    expect(init.method).toBe("POST");
  });

  it("个人模式：接口给的「在一起第几天」是 0，就不显示这一项", () => {
    renderDetail({ loveDay: 0 });

    expect(screen.queryByText(/第 \d+ 天/)).toBeNull();
  });
});
