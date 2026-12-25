import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CommentNode } from "@/lib/api-types";
import { CommentList } from "./comment-list";

function node(overrides: Partial<CommentNode> = {}): CommentNode {
  return {
    id: 1,
    authorName: "阿客",
    authorUrl: null,
    contentHtml: "<p>这条路很好走。</p>\n<p>下次还来。</p>",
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

const renderList = (items: CommentNode[]) =>
  render(<CommentList items={items} slug="seaside-afternoon" />);

describe("CommentList", () => {
  it("每条留言有自己的锚点，能通过 #comment-编号 直达", () => {
    renderList([node(), node({ id: 5, authorName: "路过的" })]);

    expect(document.getElementById("comment-1")).toBeInTheDocument();
    expect(document.getElementById("comment-5")).toBeInTheDocument();
  });

  it("名字、站点时间、正文", () => {
    renderList([node()]);

    const item = document.getElementById("comment-1") as HTMLElement;
    expect(within(item).getByText("阿客")).toBeInTheDocument();
    // 接口给的是站点时区的时间，原样显示，不经浏览器再换算。
    expect(within(item).getByText("2026-12-20 14:30")).toHaveAttribute(
      "datetime",
      "2026-12-20T14:30",
    );
    expect(
      item.querySelector(".article-body")?.querySelectorAll("p"),
    ).toHaveLength(2);
    expect(item).toHaveTextContent("这条路很好走。");
    expect(item).toHaveTextContent("下次还来。");
  });

  it("「作者」徽章只给这篇记录的作者本人；氛围组的话标成「朋友」", () => {
    renderList([
      node({ id: 1, isOwner: true, isAuthor: false }),
      node({ id: 2, isAuthor: true }),
      node({ id: 3, authorName: "路过的朋友", isAtmosphere: true }),
    ]);

    const first = document.getElementById("comment-1") as HTMLElement;
    const second = document.getElementById("comment-2") as HTMLElement;
    const third = document.getElementById("comment-3") as HTMLElement;
    expect(within(first).queryByText("作者")).toBeNull();
    expect(within(second).getByText("作者")).toBeInTheDocument();
    expect(within(third).getByText("朋友")).toHaveAttribute(
      "title",
      "来自氛围组",
    );
  });

  it("「回复」是一个真链接：没有脚本时带着 replyTo 重新打开本页，表单落在回复状态", () => {
    renderList([node({ id: 7 })]);

    const reply = screen.getByRole("link", { name: "回复 阿客" });
    expect(reply).toHaveAttribute(
      "href",
      "/moments/seaside-afternoon?replyTo=7#respond",
    );
    expect(reply).toHaveAttribute("data-reply-to", "7");
    expect(reply).toHaveAttribute("data-reply-name", "阿客");
    expect(
      screen.getByRole("link", { name: "阿客 这条留言的链接" }),
    ).toHaveAttribute("href", "#comment-7");
  });

  it("留了个人网站的，名字链过去，并且不带权重、不暴露来源", () => {
    renderList([node({ authorUrl: "https://ke.example/about" })]);

    const link = screen.getByRole("link", { name: "阿客" });
    expect(link).toHaveAttribute("href", "https://ke.example/about");
    expect(link).toHaveAttribute("rel", expect.stringContaining("nofollow"));
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("网站地址不是 http(s) 的（比如 javascript:），不当成链接", () => {
    renderList([node({ authorUrl: "javascript:alert(1)" })]);

    expect(screen.queryByRole("link", { name: "阿客" })).toBeNull();
    expect(screen.getByText("阿客")).toBeInTheDocument();
  });

  it("回复挂在留言下面，写明回复的是谁", () => {
    renderList([
      node({
        replies: [
          node({
            id: 2,
            authorName: "小予",
            replyToId: 1,
            replyToName: "阿客",
            isOwner: true,
            avatarUrl: "/uploads/girl.jpg",
          }),
        ],
      }),
    ]);

    const reply = document.getElementById("comment-2") as HTMLElement;
    // 回复挂在那条留言自己下面的子列表里，不在顶层列表里。
    const top = document.querySelector("ol") as HTMLOListElement;
    expect(top.children).toHaveLength(1);
    expect(top.contains(reply)).toBe(true);
    expect(reply.closest("ol")).not.toBe(top);
    expect(within(reply).getByRole("link", { name: "@阿客" })).toHaveAttribute(
      "href",
      "#comment-1",
    );
    // 回复不重复显示年份。
    expect(within(reply).getByText("12-20 14:30")).toBeInTheDocument();
    // 站主的头像是站点设置里的那一张。
    expect(reply.querySelector("img")).toHaveAttribute(
      "src",
      "/uploads/girl.jpg",
    );
  });

  it("没有头像的用名字的第一个字", () => {
    renderList([node({ initial: "阿" }), node({ id: 2, initial: undefined })]);

    const first = document.getElementById("comment-1") as HTMLElement;
    const second = document.getElementById("comment-2") as HTMLElement;
    expect(first.querySelector("[aria-hidden]")?.textContent).toBe("阿");
    expect(second.querySelector("[aria-hidden]")?.textContent).toBe("?");
  });

  it("回复不超过 3 条时全部摊开", () => {
    renderList([
      node({
        replies: [2, 3, 4].map((id) => node({ id, authorName: `回复${id}` })),
      }),
    ]);

    expect(screen.queryByText(/展开 \d+ 条回复/)).toBeNull();
    for (const id of [2, 3, 4]) {
      expect(document.getElementById(`comment-${id}`)).toBeInTheDocument();
    }
  });

  it("回复多于 3 条：先露 3 条，其余的折进一个不依赖脚本的展开框", () => {
    renderList([
      node({
        replies: [2, 3, 4, 5, 6].map((id) =>
          node({ id, authorName: `回复${id}` }),
        ),
      }),
    ]);

    const more = screen
      .getByText("展开 2 条回复")
      .closest("details") as HTMLElement;
    expect(more).not.toHaveAttribute("open");
    // 展开框之外摆着前 3 条回复。
    const siblings = Array.from(more.closest("ol")?.children ?? []).filter(
      (child) => !child.contains(more),
    );
    expect(siblings.map((child) => child.id)).toEqual([
      "comment-2",
      "comment-3",
      "comment-4",
    ]);
    expect(more?.querySelector("#comment-5")).toBeInTheDocument();
    expect(more?.querySelector("#comment-6")).toBeInTheDocument();
    expect(screen.getByText("收起回复")).toHaveClass("hidden");
  });

  it("接口里字段可能缺：照常渲染，不抛错", () => {
    renderList([
      node({
        id: undefined,
        authorName: undefined,
        createdAt: undefined,
        contentHtml: undefined,
      }),
    ]);

    expect(document.querySelector("li")).toBeInTheDocument();
  });
});
