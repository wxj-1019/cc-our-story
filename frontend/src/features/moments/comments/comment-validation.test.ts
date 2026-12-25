import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMMENT_MAX_LENGTH,
  fieldOf,
  safeWebsite,
  validateComment,
} from "./comment-validation";
import { clearDraft, loadDraft, saveDraft } from "@/lib/comment-draft";

describe("validateComment（和后端同一套规则）", () => {
  const filled = { author: "阿客", mail: "a@b.c", url: "", text: "真好。" };
  const guest = { authenticated: false, requireMail: false };
  const member = { authenticated: true, requireMail: false };

  it("都填了就没有问题", () => {
    expect(validateComment(filled, guest)).toBeNull();
    expect(validateComment({ ...filled, mail: "" }, guest)).toBeNull();
    expect(validateComment(filled, member)).toBeNull();
  });

  it("留言内容不能是空的，也不能全是空格", () => {
    expect(validateComment({ ...filled, text: "  \n " }, member)).toEqual({
      field: "text",
      message: "留言内容不能为空。",
    });
  });

  it("超过 2000 字提示太长，按字符串长度算", () => {
    const long = "字".repeat(COMMENT_MAX_LENGTH + 1);
    expect(validateComment({ ...filled, text: long }, member)).toEqual({
      field: "text",
      message: "留言太长了，2000 字以内吧。",
    });
    expect(
      validateComment(
        { ...filled, text: long.slice(0, COMMENT_MAX_LENGTH) },
        member,
      ),
    ).toBeNull();
  });

  it("访客必须填称呼；成员不用", () => {
    expect(validateComment({ ...filled, author: "  " }, guest)).toEqual({
      field: "author",
      message: "还没有填写称呼。",
    });
    expect(
      validateComment({ ...filled, author: "", mail: "" }, member),
    ).toBeNull();
  });

  it("邮箱只在站点要求时才是必填的", () => {
    expect(
      validateComment(
        { ...filled, mail: " " },
        { authenticated: false, requireMail: true },
      ),
    ).toEqual({ field: "mail", message: "请填写邮箱。" });
    expect(
      validateComment(
        { ...filled, mail: " " },
        { authenticated: false, requireMail: false },
      ),
    ).toBeNull();
  });

  it("成员的内容为空时先报内容，不去管称呼", () => {
    expect(
      validateComment({ author: "", mail: "", url: "", text: "" }, member),
    ).toMatchObject({
      field: "text",
    });
  });
});

describe("fieldOf（后端只给一句话，猜是哪一栏）", () => {
  it("称呼、邮箱、留言各归各的；猜不出来就不猜", () => {
    expect(fieldOf("还没有填写称呼。")).toBe("author");
    expect(fieldOf("请填写邮箱。")).toBe("mail");
    expect(fieldOf("留言内容不能为空。")).toBe("text");
    expect(fieldOf("这条记录现在不能留言。")).toBe("text");
    expect(fieldOf("页面已过期，请刷新后重试。")).toBeUndefined();
  });
});

describe("safeWebsite（访客自己填的网站地址）", () => {
  it("只认完整的 http(s) 地址", () => {
    expect(safeWebsite("https://ke.example")).toBe("https://ke.example/");
    expect(safeWebsite("http://ke.example/a?b=1")).toBe(
      "http://ke.example/a?b=1",
    );
  });

  it("空的、javascript: 之类的、不成地址的都不要", () => {
    for (const bad of [
      "",
      "   ",
      null,
      undefined,
      "javascript:alert(1)",
      "data:text/html,x",
      "ftp://x.y",
      "ke.example",
    ]) {
      expect(safeWebsite(bad), String(bad)).toBeNull();
    }
  });
});

describe("留言草稿（存在访客自己的浏览器里）", () => {
  beforeEach(() => localStorage.clear());

  afterEach(() => vi.restoreAllMocks());

  it("存了就能读回来；按记录分开", () => {
    saveDraft("sea", { text: "写到一半", replyTo: 3 });
    saveDraft("rain", { text: "另一篇的", replyTo: null });

    expect(loadDraft("sea")).toEqual({ text: "写到一半", replyTo: 3 });
    expect(loadDraft("rain")).toEqual({ text: "另一篇的", replyTo: null });
    expect(loadDraft("other")).toBeNull();
  });

  it("内容是空的就不算草稿；回复对象不是正整数就当作没有", () => {
    saveDraft("a", { text: "  ", replyTo: null });
    saveDraft("b", { text: "有内容", replyTo: -1 });
    saveDraft("c", { text: "有内容", replyTo: 2.5 });

    expect(loadDraft("a")).toBeNull();
    expect(loadDraft("b")).toEqual({ text: "有内容", replyTo: null });
    expect(loadDraft("c")).toEqual({ text: "有内容", replyTo: null });
  });

  it("存坏了、或者被别的东西占了位置，都当作没有，不抛错", () => {
    localStorage.setItem("cc-comment-draft:broken", "{不是 json");
    localStorage.setItem(
      "cc-comment-draft:weird",
      JSON.stringify({ text: 123 }),
    );
    localStorage.setItem("cc-comment-draft:null", "null");

    expect(loadDraft("broken")).toBeNull();
    expect(loadDraft("weird")).toBeNull();
    expect(loadDraft("null")).toBeNull();
  });

  it("发出去之后清掉", () => {
    saveDraft("sea", { text: "写到一半", replyTo: null });
    clearDraft("sea");

    expect(loadDraft("sea")).toBeNull();
  });

  it("访客禁用了站点数据：读写都不抛，只是没有草稿", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });

    expect(() => saveDraft("sea", { text: "x", replyTo: null })).not.toThrow();
    expect(loadDraft("sea")).toBeNull();
    expect(() => clearDraft("sea")).not.toThrow();
  });
});
