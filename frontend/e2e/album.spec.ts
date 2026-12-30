import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  expectNoPrivateText,
  expectWallKeepsRatios,
  measureWall,
  publicTitle,
  signIn,
} from "./helpers";

// 照片墙：看的是演示内容在访客和登录成员眼里各是什么样。
// 会往沙箱里上传照片、检验各种长宽比和翻页的用例在 admin.spec.ts 里。

type AlbumCount = { value: string; count: number };
type AlbumApi = {
  totalCount: number;
  page: number;
  items: { url: string; thumb: string; preview: string }[];
  filters: {
    year: number | null;
    mood: string | null;
    location: string | null;
  };
  options: {
    years: AlbumCount[];
    moods: AlbumCount[];
    locations: AlbumCount[];
  };
};

async function album(
  request: APIRequestContext,
  query = "",
): Promise<AlbumApi> {
  const path = `/api/v1/album${query ? `?${query}` : ""}`;
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.json();
}

const tiles = (page: Page) => page.locator(".album-grid > li");

/** 墙上每张照片链到哪儿，按顺序。 */
const tileHrefs = (page: Page) =>
  tiles(page)
    .locator("a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));

/** 照片仍去接口给出的故事地址，并额外带回当前筛选、页码和照片定位点。 */
async function expectTileStoryLinks(page: Page, items: { url: string }[]) {
  const links = tiles(page).locator("a");
  const hrefs = await tileHrefs(page);
  const ids = await links.evaluateAll((elements) =>
    elements.map((link) => link.id),
  );
  const current = new URL(page.url());
  expect(hrefs).toHaveLength(items.length);

  hrefs.forEach((href, index) => {
    const target = new URL(href ?? "", current);
    const expected = new URL(items[index].url, current);
    expect(target.searchParams.get("from")).toBe(
      `${current.pathname}${current.search}#${ids[index]}`,
    );
    target.searchParams.delete("from");
    expect(`${target.pathname}${target.search}`).toBe(
      `${expected.pathname}${expected.search}`,
    );
  });
}

/** 下拉里每一项的文字。 */
const optionsOf = (select: Locator) =>
  select
    .locator("option")
    .evaluateAll((options) =>
      options.map((option) => (option.textContent ?? "").trim()),
    );

const moodSelect = (page: Page) => page.getByLabel("心情", { exact: true });

/** 这批照片里有没有链到某一篇记录的。 */
const linksTo = (items: { url: string }[], slug: string) =>
  items.some((item) => item.url.includes(slug));

test.describe("照片墙", () => {
  test("总数对得上接口；每张照片是链到它所属记录的链接，按自己的长宽比排、互不重叠", async ({
    page,
    consoleErrors,
  }) => {
    const api = await album(page.request);

    const response = await page.goto("/album");
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    await expect(page.getByText(`一共 ${api.totalCount} 张`)).toBeVisible();

    await expectTileStoryLinks(page, api.items);
    // 墙上铺的是缩略图，点开看的是等比的大图，不是原图
    await expect(tiles(page).first().locator("img")).toHaveAttribute(
      "src",
      api.items[0].thumb,
    );
    await expect(tiles(page).first().locator("a")).toHaveAttribute(
      "data-full",
      api.items[0].preview,
    );

    expectWallKeepsRatios(await measureWall(page));
    expect(consoleErrors).toEqual([]);
  });

  test("点一张照片：留在墙上放大看，不跟着链接跳走；关掉以后焦点回到那张照片", async ({
    page,
  }) => {
    const api = await album(page.request);
    // 大图第一次取时要现生成，先取一遍，免得查看器里一直在等图
    expect((await page.request.get(api.items[0].preview)).status()).toBe(200);
    await page.goto("/album");

    const first = tiles(page).first().locator("a");
    await first.click();

    const viewer = page.getByRole("dialog", { name: "查看图片" });
    await expect(viewer).toBeVisible();
    expect(new URL(page.url()).pathname, "不应当跳走").toBe("/album");
    expect(
      await page.evaluate(() => window.history.state?.ourStoryLightbox),
    ).toBe(true);
    await expect(
      viewer.locator(`img[src="${api.items[0].preview}"]`).first(),
    ).toBeVisible({ timeout: 15_000 });

    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(first).toBeFocused();
    await expect
      .poll(() =>
        page.evaluate(() => window.history.state?.ourStoryLightbox === true),
      )
      .toBe(false);
  });

  test("浏览器返回先关灯箱；进入所属故事后按原筛选和照片位置返回", async ({
    page,
  }) => {
    const api = await album(page.request, "mood=开心");
    expect((await page.request.get(api.items[0].preview)).status()).toBe(200);
    await page.goto("/album?mood=开心");
    const first = tiles(page).first().locator("a");
    const photoId = await first.getAttribute("id");

    await first.click();
    const viewer = page.getByRole("dialog", { name: "查看图片" });
    await expect(viewer).toBeVisible();
    await page.goBack();
    await expect(viewer).toHaveCount(0);
    await expect(first).toBeFocused();
    expect(new URL(page.url()).searchParams.get("mood")).toBe("开心");

    await first.click();
    await expect(viewer).toBeVisible();
    await viewer.locator(`a.album-story-link[href*="${photoId}"]`).click();
    await page.waitForURL(/\/moments\//);

    const back = page.getByRole("link", { name: "返回照片墙" });
    await expect(back).toBeVisible();
    const returnTo = await back.getAttribute("href");
    expect(returnTo).toBe(
      `/album?mood=${encodeURIComponent("开心")}#${photoId}`,
    );
    await back.click();

    await page.waitForURL(/\/album\?.*#album-photo-/);
    await expect(moodSelect(page)).toHaveValue("开心");
    await expect(first).toBeFocused();
  });

  test("按心情筛选：下拉里带着张数，结果对得上接口，清除筛选回到全部", async ({
    page,
  }) => {
    const all = await album(page.request);
    await page.goto("/album");

    // 每个下拉的第一项是「全部」，其余各项带着「其余条件不变时」的张数
    expect(await optionsOf(page.getByLabel("年份", { exact: true }))).toEqual([
      "全部年份",
      ...all.options.years.map(
        (option) => `${option.value} 年 · ${option.count} 张`,
      ),
    ]);
    expect(await optionsOf(moodSelect(page))).toEqual([
      "全部心情",
      ...all.options.moods.map(
        (option) => `${option.value} · ${option.count} 张`,
      ),
    ]);

    // 心情选「开心」：演示内容里只有海边的下午是开心，它的封面和正文配图都在墙上
    const happy = await album(page.request, "mood=开心");
    expect(happy.totalCount).toBeGreaterThanOrEqual(2);

    await moodSelect(page).selectOption("开心");
    await page.getByRole("button", { name: "筛选" }).click();
    await page.waitForURL(/\/album\?/);
    expect(new URL(page.url()).searchParams.get("mood")).toBe("开心");

    await expect(
      page.getByText(`这个筛选下有 ${happy.totalCount} 张`),
    ).toBeVisible();
    await expectTileStoryLinks(page, happy.items);
    await expect(moodSelect(page)).toHaveValue("开心");

    await page
      .getByRole("form", { name: "筛选照片" })
      .getByRole("link", { name: "清除筛选" })
      .click();
    await page.waitForURL(/\/album$/);
    await expect(page.getByText(`一共 ${all.totalCount} 张`)).toBeVisible();
    // 这是站内跳转，表单没有重新挂载：下拉也得跟着回到「全部」，不然下次提交会带上看不见的旧条件
    await expect(moodSelect(page)).toHaveValue("");
    await expect(page.getByLabel("年份", { exact: true })).toHaveValue("");
  });

  test("筛选条件下没有照片：说明一句，给清除筛选的入口", async ({ page }) => {
    const all = await album(page.request);
    await page.goto("/album?year=1900");

    await expect(
      page.getByRole("heading", { level: 2, name: "这个筛选下没有照片" }),
    ).toBeVisible();
    await expect(tiles(page)).toHaveCount(0);

    // 筛选表单里也有一个「清除筛选」，这里点的是空状态卡片里那个
    await page
      .getByRole("heading", { level: 2, name: "这个筛选下没有照片" })
      .locator("xpath=ancestor::section")
      .getByRole("link", { name: "清除筛选" })
      .click();
    await page.waitForURL(/\/album$/);
    await expect(page.getByText(`一共 ${all.totalCount} 张`)).toBeVisible();
    await expect(page.getByLabel("年份", { exact: true })).toHaveValue("");
  });

  test("访客的墙上没有上锁记录和草稿的照片；登录的成员两篇的封面都在", async ({
    page,
  }) => {
    const guest = await album(page.request);
    expect(guest.totalCount).toBeGreaterThan(0);
    expect(linksTo(guest.items, "letter-to-future")).toBe(false);
    expect(linksTo(guest.items, "new-year-fireworks")).toBe(false);

    for (const [name, path] of [
      ["照片墙 HTML", "/album"],
      ["照片墙数据流", "/album"],
    ] as const) {
      const response = await page.request.get(
        path,
        name.includes("数据流") ? { headers: { RSC: "1" } } : {},
      );
      await expectNoPrivateText(name, await response.text(), publicTitle);
    }

    // 成员本来就看得见上锁的和草稿（和列表页一致）
    await signIn(page);
    const member = await album(page.request);
    expect(linksTo(member.items, "letter-to-future")).toBe(true);
    expect(linksTo(member.items, "new-year-fireworks")).toBe(true);

    await page.goto("/album");
    await expect(
      tiles(page).locator('a[href^="/moments/letter-to-future?from="]'),
    ).toHaveCount(1);
    await expect(
      tiles(page).locator('a[href^="/moments/new-year-fireworks?from="]'),
    ).toHaveCount(1);
  });

  test("页码乱写当第 1 页，年份乱写当没给：接口和页面都是", async ({
    page,
  }) => {
    const all = await album(page.request);
    for (const query of ["page=abc", "page=-1"]) {
      const result = await album(page.request, query);
      expect(result.page, query).toBe(1);
      expect(result.items, query).toEqual(all.items);
    }

    const odd = await album(page.request, "year=abcd&page=2");
    expect(odd.page).toBe(1);
    expect(odd.filters).toEqual({ year: null, mood: null, location: null });
    expect(odd.totalCount).toBe(all.totalCount);
    expect(odd.items).toEqual(all.items);

    await page.goto("/album?year=abcd&page=abc");
    await expect(page.getByText(`一共 ${all.totalCount} 张`)).toBeVisible();
    await expect(page.getByLabel("年份", { exact: true })).toHaveValue("");
  });
});

test.describe("照片墙深色模式", () => {
  test.use({ colorScheme: "dark" });

  test("整页是深色的，图片都能加载，没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    await page.goto("/album");

    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expectEveryImageLoads(page, { scope: ".album-grid img" });
    await expectNoHorizontalOverflow(page, "照片墙");
    await expectNoAxeViolations(page);
  });
});
