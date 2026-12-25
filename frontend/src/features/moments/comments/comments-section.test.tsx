import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CommentNode, CommentsTree } from "@/lib/api-types";
import { CommentsSection } from "./comments-section";

// 表单是客户端组件，会向 Next 要路由器。
vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function node(overrides: Partial<CommentNode> = {}): CommentNode {
  return {
    id: 1,
    authorName: "阿客",
    authorUrl: null,
    contentHtml: "<p>真好。</p>",
    createdAt: "2026-12-20T14:30:00",
    isOwner: false,
    isAuthor: false,
    source: 0,
    isAtmosphere: false,
    avatarUrl: "",
    avatarTone: 2,
    replyToId: null,
    replyToName: null,
    initial: "阿",
    replies: [],
    ...overrides,
  };
}

const tree = (items: CommentNode[]): CommentsTree => ({
  ok: true,
  items,
  totalCount: items.length,
});

const open = {
  allowComment: true,
  requireMail: false,
  allowGuestComments: true,
  totalCount: 1,
};

function renderSection({
  comments = tree([node()]),
  config = open,
  member = null,
  replyTo = null,
}: {
  comments?: CommentsTree | null;
  config?: typeof open;
  member?: { displayName: string } | null;
  replyTo?: { id: number; name: string } | null;
} = {}) {
  render(
    <CommentsSection
      slug="sea"
      comments={comments}
      config={config}
      member={member}
      replyTo={replyTo}
    />,
  );
}

describe("CommentsSection", () => {
  it("列表是服务端渲染的，没脚本也读得到", () => {
    renderSection();

    const section = screen.getByRole("region", { name: "1 条留言" });
    expect(within(section).getByText("阿客")).toBeInTheDocument();
    expect(within(section).getByText("真好。")).toBeInTheDocument();
  });

  it("一条都没有时说「还没有留言」", () => {
    renderSection({ comments: tree([]) });

    expect(
      screen.getByRole("heading", { level: 2, name: "还没有留言" }),
    ).toBeInTheDocument();
  });

  it("访客能留言：显示表单和只在禁用脚本时出现的提示", () => {
    renderSection();

    expect(screen.getByRole("form")).toHaveAttribute("data-js-only");
    expect(screen.getByLabelText(/名字/)).toBeInTheDocument();
    expect(screen.getByLabelText(/邮箱/)).not.toHaveAttribute("aria-required");
  });

  it("没有脚本时：提示在服务端渲染出来的 HTML 里，表单带着收起它用的标记", () => {
    // jsdom 开着脚本，noscript 的内容不会进 DOM；没脚本的浏览器拿到的是服务端渲染的这份 HTML。
    const html = renderToStaticMarkup(
      <CommentsSection
        slug="sea"
        comments={tree([node()])}
        config={open}
        member={null}
      />,
    );

    expect(html).toMatch(/<noscript>[^]*写留言需要启用 JavaScript。/);
    expect(html).toMatch(/<form[^]*data-js-only/);
  });

  it("站点要求留邮箱时，邮箱是必填的", () => {
    renderSection({ config: { ...open, requireMail: true } });

    expect(screen.getByLabelText(/邮箱/)).toHaveAttribute(
      "aria-required",
      "true",
    );
  });

  it("登了录的成员：没有名字邮箱这些输入框，说明以谁的身份留言", () => {
    renderSection({ member: { displayName: "阿明" } });

    expect(screen.queryByLabelText(/名字/)).toBeNull();
    expect(screen.queryByLabelText(/邮箱/)).toBeNull();
    expect(screen.getByText(/正在以/)).toHaveTextContent(
      "正在以 阿明 的身份留言。",
    );
  });

  it("个人模式下的成员没有称呼：不说身份，但照样能留言", () => {
    renderSection({ member: { displayName: "" } });

    expect(screen.queryByText(/正在以/)).toBeNull();
    expect(screen.getByLabelText(/留言内容/)).toBeInTheDocument();
  });

  it("访客不能留言、只接受成员：说明原因并给出登录入口，回来还停在这一篇", () => {
    renderSection({ config: { ...open, allowGuestComments: false } });

    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByText("这篇记录只接受成员的留言。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "登录后再来" })).toHaveAttribute(
      "href",
      "/login?returnUrl=%2Fmoments%2Fsea",
    );
  });

  it("关闭了留言：成员也写不了", () => {
    renderSection({
      config: { ...open, allowComment: false },
      member: { displayName: "阿明" },
    });

    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByText("这篇记录暂时关闭了留言。")).toBeInTheDocument();
  });

  it("留言没能取回来：说明一句，不给写（免得写完了却看不见）", () => {
    renderSection({ comments: null });

    expect(screen.getByRole("status")).toHaveTextContent(
      "留言暂时没能加载出来",
    );
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("地址里带着回复对象（没有脚本时的入口）：表单落在回复状态", () => {
    renderSection({ replyTo: { id: 1, name: "阿客" } });

    expect(
      screen.getByRole("heading", { level: 3, name: "回复 @阿客" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "取消回复" }),
    ).toBeInTheDocument();
  });
});
