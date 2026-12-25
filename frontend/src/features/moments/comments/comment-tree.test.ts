import { describe, expect, it } from "vitest";
import type { CommentNode } from "@/lib/api-types";
import { commentNames, findComment, replyIdOf } from "./comment-tree";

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

const tree: CommentNode[] = [
  node({
    replies: [
      node({ id: 2, authorName: "小予", replyToId: 1, replyToName: "阿客" }),
      node({ id: 3, authorName: "阿明", replyToId: 2, replyToName: "小予" }),
    ],
  }),
  node({ id: 4, authorName: "路过的" }),
];

describe("replyIdOf（地址里的 ?replyTo=）", () => {
  it("只认一个正整数", () => {
    expect(replyIdOf({ replyTo: "3" })).toBe(3);
    expect(replyIdOf({})).toBeNull();
    expect(replyIdOf({ replyTo: ["4", "9"] })).toBe(4);
  });

  it("0、负数、小数、带别的字符、空的都当作没有", () => {
    for (const bad of ["0", "-1", "1.5", "3abc", "", " 3", "abc", ["x"]]) {
      expect(replyIdOf({ replyTo: bad }), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("commentNames", () => {
  it("两层留言的名字都收进来，按编号查", () => {
    expect(commentNames(tree)).toEqual({
      1: "阿客",
      2: "小予",
      3: "阿明",
      4: "路过的",
    });
  });

  it("接口里字段可能缺：没有编号或没有名字的不收，也不抛错", () => {
    expect(
      commentNames([
        node({ id: undefined, authorName: undefined }),
        node({ replies: [undefined as unknown as CommentNode] }),
      ]),
    ).toEqual({ 1: "阿客" });
    expect(commentNames([])).toEqual({});
  });
});

describe("findComment", () => {
  it("顶层留言和回复都找得到", () => {
    expect(findComment(tree, 1)).toEqual({ id: 1, name: "阿客" });
    expect(findComment(tree, 3)).toEqual({ id: 3, name: "阿明" });
  });

  it("找不到就是 null", () => {
    expect(findComment(tree, 99)).toBeNull();
    expect(findComment([], 1)).toBeNull();
  });
});
