import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  expectNoPrivateText,
  flatten,
  lockedSlug,
  lockedTitle,
  privateTexts,
  publicTitle,
  signIn,
} from "./helpers";

// 搜索页。搜索在服务端做，页面上只有一张普通的 GET 表单。
// 上锁的记录访客搜得到标题，但正文一个字都不给；草稿对访客不存在。

const searchBox = (page: Page) => page.getByRole("searchbox");
const hits = (page: Page) => page.locator("main ol > li");

/** 标题是这一个的那条结果。 */
const hitTitled = (page: Page, title: string) =>
  hits(page).filter({
    has: page.getByRole("heading", { level: 2, name: title }),
  });

type SearchApi = {
  totalCount: number;
  items: { snippet: { match: string } }[];
};

test.describe("搜索", () => {
  test("空着打开是一句提示；结果跟着关键词变，不让搜索引擎收录", async ({
    page,
  }) => {
    const response = await page.goto("/search");
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "找一段回忆" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "想找点什么？" }),
    ).toBeVisible();
    await expect(searchBox(page)).toHaveValue("");
    expect(
      await page.locator('meta[name="robots"]').getAttribute("content"),
    ).toContain("noindex");
  });

  test("搜「海」：条数对得上接口，正文里命中的词看得出来，没有控制台报错", async ({
    page,
    consoleErrors,
  }) => {
    const api: SearchApi = await (
      await page.request.get("/api/v1/search?q=海")
    ).json();
    expect(api.totalCount).toBeGreaterThanOrEqual(2);
    expect(api.items.some((item) => item.snippet.match === "海")).toBe(true);

    await page.goto("/search");
    await searchBox(page).fill("海");
    await searchBox(page).press("Enter");
    await page.waitForURL(/\/search\?/);
    expect(new URL(page.url()).searchParams.get("q")).toBe("海");

    await expect(
      page.getByText(`找到 ${api.totalCount} 条和「海」有关的记录`),
    ).toBeVisible();
    await expect(hits(page)).toHaveCount(api.totalCount);
    await expect(searchBox(page)).toHaveValue("海");
    expect(await page.title()).toContain("「海」的搜索结果");

    const seaside = hitTitled(page, publicTitle);
    await expect(
      seaside.getByRole("link", { name: new RegExp(publicTitle) }),
    ).toHaveAttribute("href", "/moments/seaside-afternoon");
    // 正文里命中的那个词单独标出来，而且底色看得见（不是透明的）
    const mark = seaside.locator("mark");
    await expect(mark).toHaveText("海");
    const background = await mark.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    expect(background, "命中的词要有底色").not.toBe("rgba(0, 0, 0, 0)");
    expect(consoleErrors).toEqual([]);
  });

  test("访客搜上锁的记录：只有标题、心情地点和一句提示，没有封面也没有片段", async ({
    page,
  }) => {
    // 「未来」在上锁那一篇的标题和正文里都出现了，访客只能靠标题搜到它
    const api: SearchApi = await (
      await page.request.get("/api/v1/search?q=未来")
    ).json();
    expect(api.totalCount).toBe(1);

    await page.goto("/search?q=未来");
    await expect(
      page.getByText(`找到 ${api.totalCount} 条和「未来」有关的记录`),
    ).toBeVisible();

    const hit = hitTitled(page, lockedTitle);
    await expect(hit).toHaveCount(1);
    await expect(hit).toContainText("已上锁");
    await expect(hit).toContainText("输入密码打开");
    await expect(hit).toContainText("这段回忆已上锁，输入密码后才能查看");
    await expect(hit.locator("img, mark")).toHaveCount(0);
    await expect(hit.getByRole("link")).toHaveAttribute(
      "href",
      `/moments/${lockedSlug}`,
    );
  });

  test("只出现在上锁正文里、草稿里的词：访客什么都搜不到", async ({ page }) => {
    // 「拌嘴」只在上锁那篇的正文里；「烟花」只在草稿的标题和正文里
    for (const word of ["拌嘴", "烟花"]) {
      const response = await page.goto(`/search?q=${encodeURIComponent(word)}`);
      expect(response?.status(), word).toBe(200);
      await expect(
        page.getByRole("heading", { level: 2, name: `没有找到「${word}」` }),
      ).toBeVisible();
      await expect(hits(page)).toHaveCount(0);
    }
  });

  test("登录的成员搜上锁的记录：正文里的词也找得到，和没上锁的一样", async ({
    page,
  }) => {
    await signIn(page);

    await page.goto("/search?q=拌嘴");
    const hit = hitTitled(page, lockedTitle);
    await expect(hit).toHaveCount(1);
    await expect(hit.locator("mark")).toHaveText("拌嘴");
    await expect(hit.locator("img")).toHaveCount(1);
    await expect(hit).toContainText("已解锁");
    await expect(hit).not.toContainText("输入密码打开");
  });

  test("访客拿到的页面、数据流和接口里都没有上锁和草稿的正文；页码乱写当第 1 页", async ({
    page,
  }) => {
    const query = encodeURIComponent("未来");

    for (const [name, path, control] of [
      ["搜索页 HTML", `/search?q=${query}`, lockedTitle],
      ["搜索页数据流", `/search?q=${query}`, lockedTitle],
      ["空查询页 HTML", "/search", "找一段回忆"],
    ] as const) {
      const response = await page.request.get(
        path,
        name.includes("数据流") ? { headers: { RSC: "1" } } : {},
      );
      await expectNoPrivateText(name, await response.text(), control);
    }

    // 接口里的中文可能被转成 \uXXXX，所以按解析后的字符串值查，不按原始文本查。
    const strings = flatten(
      await (await page.request.get(`/api/v1/search?q=${query}`)).json(),
    );
    expect(
      strings.some((value) => value.includes(lockedTitle)),
      "接口里应当有上锁那一篇的标题",
    ).toBe(true);
    for (const text of privateTexts) {
      expect(
        strings.filter((value) => value.includes(text)),
        `接口里不该有「${text}」`,
      ).toEqual([]);
    }

    // 页码不是一串数字时当第 1 页，不报错
    for (const path of [
      `/api/v1/search?q=${query}&page=abc`,
      "/api/v1/moments?page=abc",
    ]) {
      const response = await page.request.get(path);
      expect(response.status(), path).toBe(200);
      const json: { page: number } = await response.json();
      expect(json.page, path).toBe(1);
    }

    // 页面上也一样：带着乱的页码打开，照样出第 1 页的结果
    const response = await page.goto(`/search?q=${query}&page=abc`);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 2, name: lockedTitle }),
    ).toBeVisible();
  });
});

test.describe("搜索页深色模式", () => {
  test.use({ colorScheme: "dark" });

  test("整页是深色的，图片都能加载，没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    await page.goto("/search?q=海");

    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expectEveryImageLoads(page, { minimum: 2 });
    await expectNoHorizontalOverflow(page, "搜索页");
    await expectNoAxeViolations(page);
  });
});
