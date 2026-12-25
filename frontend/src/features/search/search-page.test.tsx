import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { searchHit, searchPage } from "@/test/fixtures";
import type { SearchHit, SearchPage as SearchPageData } from "@/lib/api-types";
import { QUERY_LIMIT, searchApiQuery, searchQueryOf } from "./search-query";
import { SearchPageView } from "./search-page";

function renderSearch(
  items: SearchHit[],
  query = "",
  overrides: Partial<SearchPageData> = {},
) {
  const data = searchPage(items, query, overrides);
  const view = render(<SearchPageView data={data} />);
  return { ...view, data };
}

afterEach(() => cleanup());

describe("search-query", () => {
  it("关键词首尾空白去掉、超过 100 个字符的截掉", () => {
    expect(searchQueryOf({})).toBe("");
    expect(searchQueryOf({ q: "  海边 下午 " })).toBe("海边 下午");
    expect(searchQueryOf({ q: ["第一个", "第二个"] })).toBe("第一个");
    expect(searchQueryOf({ q: "字".repeat(150) })).toBe("字".repeat(100));
    expect(QUERY_LIMIT).toBe(100);
  });

  it("给接口的查询串：关键词在前，页码在后", () => {
    expect(searchApiQuery({})).toBe("");
    expect(searchApiQuery({ q: "海边", page: "1" })).toBe(
      "q=%E6%B5%B7%E8%BE%B9",
    );
    expect(searchApiQuery({ q: "海边 下午", page: "3" })).toBe(
      "q=%E6%B5%B7%E8%BE%B9+%E4%B8%8B%E5%8D%88&page=3",
    );
    expect(searchApiQuery({ q: "海边", page: "abc" })).toBe(
      "q=%E6%B5%B7%E8%BE%B9",
    );
  });
});

describe("SearchPageView", () => {
  it("搜索框是一张普通的 GET 表单，没有脚本也能提交", () => {
    renderSearch([]);

    expect(
      screen.getByRole("heading", { level: 1, name: "找一段回忆" }),
    ).toBeInTheDocument();
    const form = screen.getByRole("search", { name: "搜索记录" });
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/search");
    const input = screen.getByLabelText("关键词");
    expect(input).toHaveAttribute("type", "search");
    expect(input).toHaveAttribute("name", "q");
    expect(input).toHaveAttribute("maxlength", "100");
    expect(screen.getByRole("button", { name: "搜索" })).toHaveAttribute(
      "type",
      "submit",
    );
  });

  it("没给关键词：一句引导，不出结果", () => {
    renderSearch([searchHit()], "");

    expect(
      screen.getByRole("heading", { level: 2, name: "想找点什么？" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("结果：一条说明、每条结果是一个链到记录的链接，命中的词高亮", () => {
    renderSearch(
      [
        searchHit(),
        searchHit({
          id: 2,
          title: "第一次一起旅行",
          snippet: { before: "", match: "", after: "" },
          excerpt: "两张站票。",
        }),
      ],
      "海水",
    );

    expect(
      screen.getByText("找到 2 条和「海水」有关的记录"),
    ).toBeInTheDocument();
    const results = screen.getAllByRole("article");
    expect(results).toHaveLength(2);

    const first = within(results[0]).getByRole("link");
    expect(first).toHaveAttribute("href", "/moments/seaside");
    expect(within(first).getByRole("heading", { level: 2 })).toHaveTextContent(
      "海边的下午",
    );
    // 前后两段原样显示，只有命中的那个词在 mark 里
    const mark = within(first).getByText("海水", { selector: "mark" });
    expect(mark).toHaveTextContent("海水");
    expect(mark.parentElement).toHaveTextContent("…你说海水比去年凉了…");
    expect(within(first).getByText("点点滴滴")).toBeInTheDocument();
    expect(within(first).getByText("开心")).toBeInTheDocument();
    expect(within(first).getByText("青岛")).toBeInTheDocument();
    expect(within(first).getByText("第 2030 天")).toBeInTheDocument();
    expect(within(first).getByText("查看这段回忆")).toBeInTheDocument();

    // 正文里没有命中时退回显示摘要
    const second = within(results[1]).getByRole("link");
    expect(second.querySelectorAll("mark")).toHaveLength(0);
    expect(within(second).getByText("两张站票。")).toBeInTheDocument();
  });

  it("上锁又没解开的记录：只有标题、心情、地点和一句提示，没有封面和片段", () => {
    renderSearch(
      [
        searchHit({
          title: "写给未来的一封信",
          url: "/moments/letter-to-future",
          snippet: { before: "", match: "", after: "" },
          excerpt: "这段回忆已上锁，输入密码后才能查看",
          coverUrl: "",
          cover: "",
          isProtected: true,
          isLocked: true,
          actionHint: "输入密码打开",
        }),
      ],
      "未来",
    );

    const link = screen.getByRole("link");
    expect(link.querySelectorAll("img")).toHaveLength(0);
    expect(within(link).getByRole("heading", { level: 2 })).toHaveTextContent(
      "写给未来的一封信",
    );
    expect(within(link).getByText("已上锁")).toBeInTheDocument();
    expect(
      within(link).getByText("这段回忆已上锁，输入密码后才能查看"),
    ).toBeInTheDocument();
    expect(within(link).getByText("输入密码打开")).toBeInTheDocument();
  });

  it("纪念日的结果带着分类和「私密」标记", () => {
    renderSearch(
      [
        searchHit({
          source: "anniversary",
          sourceName: "纪念日",
          url: "/anniversaries/7",
          kind: "birthday",
          kindName: "生日",
          mood: "",
          loveDay: 0,
          isPrivate: true,
          actionHint: "查看这个日子",
        }),
      ],
      "生日",
    );

    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/anniversaries/7");
    expect(within(link).getByText("纪念日")).toBeInTheDocument();
    expect(within(link).getByText("生日")).toBeInTheDocument();
    expect(within(link).getByText("私密")).toBeInTheDocument();
    expect(within(link).queryByText("开心")).toBeNull();
  });

  it("没有结果：说出找的是什么", () => {
    renderSearch([], "不存在的词");

    expect(
      screen.getByRole("heading", { level: 2, name: "没有找到「不存在的词」" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("不存在的词");
  });

  it("翻页带着关键词", () => {
    renderSearch([searchHit()], "海边", {
      totalCount: 11,
      totalPages: 2,
      hasNext: true,
    });

    expect(screen.getByRole("link", { name: "下一页" })).toHaveAttribute(
      "href",
      "/search?q=%E6%B5%B7%E8%BE%B9&page=2",
    );
  });
});
