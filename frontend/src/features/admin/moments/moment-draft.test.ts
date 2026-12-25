import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearMomentDraft,
  draftTime,
  loadMomentDraft,
  sameDraft,
  saveMomentDraft,
  type MomentDraft,
} from "./moment-draft";

const KEY = "cc-moment-draft:7";

const values = {
  title: "海边的下午",
  slug: "seaside",
  content: "风很大，照片里全是笑。",
  summary: "",
  coverUrl: "/uploads/sea.jpg",
  mood: "开心",
  location: "青岛",
  momentDate: "2026-12-22T15:40",
  status: "draft" as const,
  allowComment: false,
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("saveMomentDraft / loadMomentDraft", () => {
  it("存了再读，内容和存下的时候一样，另外带上时间", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);

    saveMomentDraft(7, values);

    expect(loadMomentDraft(7)).toEqual({
      ...values,
      savedAt: 1_800_000_000_000,
    });
  });

  it("新建的那一份和编辑某一篇的各存各的", () => {
    saveMomentDraft("new", { ...values, title: "还没写完的" });
    saveMomentDraft(7, values);

    expect(loadMomentDraft("new")?.title).toBe("还没写完的");
    expect(loadMomentDraft(7)?.title).toBe("海边的下午");
    expect(loadMomentDraft(8)).toBeNull();
  });

  it("就算递进来的是整份表单的值，密码也不会落到浏览器里", () => {
    saveMomentDraft(7, {
      ...values,
      password: "绝对不能存下来",
      clearPassword: true,
    } as never);

    const raw = localStorage.getItem(KEY) ?? "";
    expect(raw).not.toContain("绝对不能存下来");
    expect(raw).not.toContain("password");
    expect(Object.keys(loadMomentDraft(7) ?? {})).not.toContain("password");
  });

  it("clearMomentDraft 之后读不回来", () => {
    saveMomentDraft(7, values);

    clearMomentDraft(7);

    expect(loadMomentDraft(7)).toBeNull();
    expect(localStorage.length).toBe(0);
  });
});

describe("loadMomentDraft 对付坏数据", () => {
  const broken = [
    ["不是 JSON", "{title"],
    ["不是对象", "42"],
    ["是 null", "null"],
    ["没有标题", JSON.stringify({ content: "只有正文", savedAt: 1 })],
    ["没有正文", JSON.stringify({ title: "只有标题", savedAt: 1 })],
    ["没有时间", JSON.stringify({ title: "标题", content: "正文" })],
    [
      "标题不是字符串",
      JSON.stringify({ title: 1, content: "正文", savedAt: 1 }),
    ],
    ["空字符串", ""],
  ];

  for (const [name, raw] of broken) {
    it(`${name}：当作没有草稿`, () => {
      localStorage.setItem(KEY, raw as string);

      expect(loadMomentDraft(7)).toBeNull();
    });
  }

  it("少了的可选栏目补成默认值，坏掉的栏目也补上", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        title: "标题",
        content: "正文",
        savedAt: 5,
        status: "已发布的某种旧写法",
        allowComment: "yes",
        mood: 123,
      }),
    );

    expect(loadMomentDraft(7)).toEqual({
      title: "标题",
      content: "正文",
      savedAt: 5,
      slug: "",
      summary: "",
      coverUrl: "",
      mood: "",
      location: "",
      momentDate: "",
      status: "published",
      allowComment: true,
    });
  });
});

describe("浏览器不让用本地存储", () => {
  it("读的时候抛异常：当作没有草稿", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    expect(loadMomentDraft(7)).toBeNull();
  });

  it("写的时候抛异常：不挡住编辑", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    expect(() => saveMomentDraft(7, values)).not.toThrow();
    expect(() => clearMomentDraft(7)).not.toThrow();
  });
});

describe("sameDraft", () => {
  it("各栏都一样就是一样", () => {
    expect(sameDraft(values, { ...values })).toBe(true);
  });

  it("任何一栏不同就不一样", () => {
    expect(sameDraft(values, { ...values, content: "改了一个字" })).toBe(false);
    expect(sameDraft(values, { ...values, allowComment: true })).toBe(false);
    expect(sameDraft(values, { ...values, status: "published" })).toBe(false);
  });
});

describe("draftTime", () => {
  it("今天的草稿只说几点几分", () => {
    const now = new Date(2026, 11, 25, 20, 0).getTime();
    const saved = new Date(2026, 11, 25, 14, 5).getTime();

    expect(draftTime(saved, now)).toBe("今天 14:05");
  });

  it("不是今天的带上日期", () => {
    const now = new Date(2026, 11, 25, 9, 0).getTime();
    const saved = new Date(2026, 10, 3, 8, 7).getTime();

    expect(draftTime(saved, now)).toBe("2026-11-03 08:07");
  });

  it("跨年也不说成今年", () => {
    const now = new Date(2027, 0, 1, 9, 0).getTime();
    const saved = new Date(2026, 11, 31, 23, 55).getTime();

    expect(draftTime(saved, now)).toBe("2026-12-31 23:55");
  });
});

// 类型层面确认：草稿里根本没有密码这两个字段。
const shape: MomentDraft = {
  ...values,
  savedAt: 0,
};
void shape;
