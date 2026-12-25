import { describe, expect, it } from "vitest";
import { pageHref, pageNumber, paginationItems } from "./pagination";

function pages(items: ReturnType<typeof paginationItems>) {
  return items
    .filter((item) => item.type === "page")
    .map((item) => (item.type === "page" ? item.page : 0));
}

function gaps(items: ReturnType<typeof paginationItems>) {
  return items
    .filter((item) => item.type === "gap")
    .map((item) => (item.type === "gap" ? item.narrowOnly : false));
}

describe("paginationItems", () => {
  it("只有一页时什么都不用显示", () => {
    expect(paginationItems(1, 1)).toEqual([]);
    expect(paginationItems(1, 0)).toEqual([]);
  });

  it("中间的页：首页、左右各两页、尾页，中间用省略号隔开", () => {
    const items = paginationItems(5, 12);

    expect(pages(items)).toEqual([1, 3, 4, 5, 6, 7, 12]);
    expect(gaps(items)).toEqual([false, false]);
    expect(
      items.filter((item) => item.type === "page" && item.current),
    ).toEqual([{ type: "page", page: 5, current: true, far: false }]);
  });

  // 首页和尾页什么时候都显示，不算「远」。
  it("离当前页超过一页的页码算「远」，窄屏上要收起来", () => {
    const far = paginationItems(5, 12)
      .filter((item) => item.type === "page" && item.far)
      .map((item) => (item.type === "page" ? item.page : 0));

    expect(far).toEqual([3, 7]);
  });

  it("页数不多、不需要省略号时把所有页码列出来", () => {
    for (const [page, total, expected] of [
      [2, 3, [1, 2, 3]],
      [3, 3, [1, 2, 3]],
      [2, 4, [1, 2, 3, 4]],
    ] as const) {
      const items = paginationItems(page, total);
      expect(pages(items)).toEqual(expected);
      expect(gaps(items)).toEqual([]);
    }
  });

  it("在开头和结尾时窗口贴着那一头", () => {
    // 窗口不会为了凑满而越过另一头：第 1 页右边只有 2、3，尾页隔着省略号。
    expect(pages(paginationItems(1, 12))).toEqual([1, 2, 3, 12]);
    expect(pages(paginationItems(12, 12))).toEqual([1, 10, 11, 12]);
    expect(pages(paginationItems(4, 12))).toEqual([1, 2, 3, 4, 5, 6, 12]);
    expect(pages(paginationItems(9, 12))).toEqual([1, 7, 8, 9, 10, 11, 12]);
  });

  it("窄屏只留左右各一页：有的省略号只在窄屏上有意义", () => {
    // 第 4 页：宽屏列出 2、3、4、5、6，第 2 页在窄屏上被收起，需要省略号顶替。
    const leading = paginationItems(4, 12);
    expect(gaps(leading)).toEqual([true, false]);

    // 第 9 页：对称的尾部那一个。
    const trailing = paginationItems(9, 12);
    expect(gaps(trailing)).toEqual([false, true]);

    // 第 5 页：宽屏和窄屏两端都隔着页，省略号两边都要。
    expect(gaps(paginationItems(5, 12))).toEqual([false, false]);

    // 第 4 页、共 6 页：宽屏上是连续的 1 到 6；窄屏上第 2 页被收起，要用省略号顶替，免得看着像漏了一页。
    const fourOfSix = paginationItems(4, 6);
    expect(pages(fourOfSix)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(gaps(fourOfSix)).toEqual([true]);
  });

  it("页码越界或不是数字时按边界处理，不会排出不存在的页", () => {
    expect(pages(paginationItems(99, 3))).toEqual([1, 2, 3]);
    expect(paginationItems(99, 3).at(-1)).toMatchObject({
      page: 3,
      current: true,
    });
    expect(paginationItems(0, 3).at(0)).toMatchObject({
      page: 1,
      current: true,
    });
    expect(
      paginationItems(2.7, 3).filter(
        (item) => item.type === "page" && item.current,
      ),
    ).toEqual([{ type: "page", page: 2, current: true, far: false }]);
  });
});

describe("pageHref", () => {
  it("第 1 页就是栏目本身，不带参数；其余页带 page", () => {
    expect(pageHref("/moments", 1)).toBe("/moments");
    expect(pageHref("/moments", 0)).toBe("/moments");
    expect(pageHref("/moments", 3)).toBe("/moments?page=3");
  });

  it("带着关键词和筛选条件翻页；空值不留，别的参数排在 page 前面", () => {
    expect(pageHref("/search", 2, { q: "海边 下午" })).toBe(
      "/search?q=%E6%B5%B7%E8%BE%B9+%E4%B8%8B%E5%8D%88&page=2",
    );
    expect(
      pageHref("/album", 1, { year: "2026", mood: "", location: "" }),
    ).toBe("/album?year=2026");
    // 第 1 页也留着筛选条件，不然翻回第一页筛选就没了
    expect(pageHref("/album", 2, { year: "2026", mood: "开心" })).toBe(
      "/album?year=2026&mood=%E5%BC%80%E5%BF%83&page=2",
    );
    expect(pageHref("/album", 1, { year: "", mood: "", location: "" })).toBe(
      "/album",
    );
  });
});

describe("pageNumber", () => {
  it("正常的页码原样读取，重复的参数取第一个", () => {
    expect(pageNumber("3")).toBe(3);
    expect(pageNumber(" 7 ")).toBe(7);
    expect(pageNumber(["4", "9"])).toBe(4);
  });

  it("不是大于等于 1 的整数就当第 1 页", () => {
    for (const value of [
      undefined,
      "",
      "abc",
      "0",
      "-2",
      "2.5",
      "1e3",
      ["x"],
      "99999999999999999999",
    ]) {
      expect(pageNumber(value)).toBe(1);
    }
  });
});
