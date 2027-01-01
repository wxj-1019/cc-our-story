import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoAxeViolations } from "./helpers";

// 演示数据里上了锁的那一篇（密码见 DemoSeeder.LockedPassword）和唯一的一篇草稿。
// 匿名访客从任何一个入口都不该读到它们的正文。
const lockedLetter = "这封信写给五年以后的我们";
const draftFireworks = "跨年夜的烟花";
const draftBody = "人很多，烟花很响";
const privateTexts = [lockedLetter, draftFireworks, draftBody];

// 一篇谁都能看的记录，用来确认「没查到」不是「根本没查」。
const publicTitle = "海边的下午";

const region = (page: Page, name: string) => page.getByRole("region", { name });

/**
 * 页面上每张图滚到可见时都能加载出来。
 * 懒加载的图片离视口太远时浏览器本来就不会去取，所以不能滚回顶部再检查「是否都加载了」。
 */
async function expectEveryImageLoads(page: Page) {
  const images = page.locator("main img");
  const count = await images.count();
  expect(count, "页面上应当有图片").toBeGreaterThanOrEqual(5);

  for (let index = 0; index < count; index++) {
    const image = images.nth(index);
    const src = await image.getAttribute("src");
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(
        () =>
          image.evaluate(
            (element) =>
              (element as HTMLImageElement).complete &&
              (element as HTMLImageElement).naturalWidth > 0,
          ),
        { message: `第 ${index + 1} 张图片（${src}）应当加载出来` },
      )
      .toBe(true);
  }
  return count;
}

/** JSON 里所有字符串值摊平成一串，后端把中文转成 \uXXXX 也能查到。 */
function flatten(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) value.forEach((item) => flatten(item, into));
  else if (value && typeof value === "object")
    Object.values(value).forEach((item) => flatten(item, into));
  return into;
}

async function expectNoPrivateText(name: string, body: string) {
  expect(body, `${name} 是空的`).not.toBe("");
  // 正向对照：公开内容查得到，说明这个响应确实被检查到了。
  expect(body, `${name} 里应当有公开内容`).toContain(publicTitle);
  for (const text of privateTexts) {
    expect(body, `${name} 里不该有「${text}」`).not.toContain(text);
  }
}

test.describe("首页", () => {
  test("匿名访客看到主视觉和各个区块，计时在走，没有控制台报错", async ({
    page,
    consoleErrors,
  }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "两个人的小宇宙" }),
    ).toBeVisible();
    for (const name of [
      "相伴",
      "心动珍藏",
      "我们的专属空间",
      "最近的点点滴滴",
      "那年今日",
      "最近发布的心愿",
    ]) {
      await expect(region(page, name)).toBeAttached();
    }

    // 匿名访客在专属空间里也看得到塔罗占卜的入口卡（进去再登录），提示语是「登录后抽一张」。
    const space = region(page, "我们的专属空间");
    const tarot = space.getByRole("link", { name: /^塔罗占卜/ });
    await expect(tarot).toHaveAttribute("href", "/tarot");
    await expect(tarot).toContainText("登录后抽一张");

    // 「下一个日子」预告条：整条是去那个日子的链接，倒计时按站点时区的今天算。
    const nextDay = region(page, "下一个日子");
    await expect(nextDay.getByRole("link")).toHaveAttribute(
      "href",
      /^\/anniversaries\/\d+$/,
    );
    await expect(nextDay).toContainText(/还有 \d+ 天|就是今天|就在明天/);

    // 相伴计时：首次渲染的数字来自服务端，水合后才跟着浏览器时钟每秒走一格。
    const together = region(page, "相伴");
    const digits = together.locator("[aria-hidden='true'] strong");
    await expect(digits).toHaveCount(4);
    const seconds = digits.last();
    const first = await seconds.textContent();
    await expect(seconds).not.toHaveText(first ?? "");
    await expect(together).toContainText("始于 2020.04.20 20:00");

    expect(consoleErrors).toEqual([]);
  });

  test("最近记录入口带着最新标题，点击后滚动并把焦点交给目标区块", async ({
    page,
  }) => {
    await page.goto("/");
    const latest = page.getByRole("link", { name: /阅读最近记录/ });
    await expect(latest).toContainText(`「${publicTitle}」`);

    await latest.click();

    await expect(page).toHaveURL(/#recent-moments$/);
    const recent = region(page, "最近的点点滴滴");
    await expect(recent).toBeFocused();
    await expect(recent).toBeInViewport();
  });

  test("每秒在跳的数字不交给读屏，读屏听到的是一句概述", async ({ page }) => {
    await page.goto("/");

    const together = region(page, "相伴");
    await expect(
      together.getByText(/^在一起 \d+ 天 \d+ 小时 \d+ 分钟$/),
    ).toHaveCount(1);
    expect(await together.locator("[aria-live]").count()).toBe(0);

    // 概述里的天数和看得见的天数是同一个数。
    const shownDays = await together.locator("strong").first().textContent();
    const summary = await together.getByText(/^在一起 /).textContent();
    expect(summary).toContain(`在一起 ${shownDays} 天`);
  });

  test("访客拿到的任何响应里都没有上锁和草稿的正文", async ({ page }) => {
    await page.goto("/");
    await page.locator("footer").waitFor();

    // 接口里的中文可能被转成 \uXXXX，所以按解析后的字符串值查，不按原始文本查。
    const apiBodies = new Map<string, string[]>();
    const readApi = async (path: string) => {
      const response = await page.request.get(path);
      const strings = flatten(await response.json());
      apiBodies.set(path, strings);
      return response;
    };

    const sources: [string, string][] = [
      ["首页 HTML", await (await page.request.get("/")).text()],
      // 带 RSC 头的请求会被重定向到带缓存标记的地址，跟随过去拿到的就是数据流。
      [
        "首页数据流",
        await (await page.request.get("/", { headers: { RSC: "1" } })).text(),
      ],
    ];
    for (const [name, body] of sources) {
      await expectNoPrivateText(name, body);
    }

    for (const path of [
      "/api/v1/home",
      "/api/v1/moments",
      "/api/v1/moments/letter-to-future",
    ]) {
      await readApi(path);
      const strings = apiBodies.get(path) ?? [];
      expect(strings.length, `${path} 是空的`).toBeGreaterThan(0);
      // 正向对照：列表和首页接口里都有公开记录；上锁那篇的详情接口里只有标题。
      expect(
        strings.some((value) =>
          value.includes(
            path.includes("letter") ? "写给未来的一封信" : publicTitle,
          ),
        ),
        `${path} 里应当有公开内容`,
      ).toBe(true);
      for (const text of privateTexts) {
        expect(
          strings.filter((value) => value.includes(text)),
          `${path} 里不该有「${text}」`,
        ).toEqual([]);
      }
    }

    // 上锁的那一篇以「上锁」的状态出现在列表里，摘要换成了一句提示；草稿直接是不存在。
    const list = JSON.parse(
      await (await page.request.get("/api/v1/moments")).text(),
    ) as { items: { slug: string; isLocked: boolean; excerpt: string }[] };
    const locked = list.items.find((item) => item.slug === "letter-to-future");
    expect(locked?.isLocked).toBe(true);
    expect(locked?.excerpt).toBe("这段回忆已上锁，输入密码后才能查看");
    expect(list.items.map((item) => item.slug)).not.toContain(
      "new-year-fireworks",
    );

    const draft = await page.request.get("/api/v1/moments/new-year-fireworks");
    expect(draft.status()).toBe(404);
  });

  test("页面和接口都明确不进缓存", async ({ page }) => {
    await page.goto("/");

    const html = await page.request.get("/");
    expect(html.headers()["cache-control"]).toContain("no-store");
    for (const path of ["/api/v1/me", "/api/v1/home"]) {
      const api = await page.request.get(path);
      expect(api.headers()["cache-control"], path).toContain("no-store");
    }
  });

  test("每张图滚到可见时都加载出来了", async ({ page }) => {
    await page.goto("/");
    const loaded = await expectEveryImageLoads(page);
    // 两张头像、三张最新记录的封面、两张那年今日的封面、一张心愿封面。
    expect(loaded).toBe(8);
  });

  test("栏目、记录和心愿卡片的链接都能打开", async ({ page }) => {
    await page.goto("/");
    await page.locator("footer").waitFor();

    const hrefs = await page
      .locator("main a[href]")
      .evaluateAll((links) => [
        ...new Set(
          links
            .filter(
              (link) =>
                (link as HTMLAnchorElement).origin === window.location.origin,
            )
            .map((link) => link.getAttribute("href") ?? ""),
        ),
      ]);
    // Open-Meteo 来源署名是外链，由 weather.spec 单独验证，不请求第三方做站内回归。
    // 防止选择器失效后什么都没查、测试空过。
    expect(hrefs.length).toBeGreaterThanOrEqual(10);

    for (const href of hrefs) {
      const response = await page.request.get(href);
      expect(response.status(), href).toBe(200);
    }
  });
});

test.describe("首页深色模式", () => {
  test.use({ colorScheme: "dark" });

  test("整页是深色，没有横向溢出，无障碍检查没有违规项", async ({ page }) => {
    await page.goto("/");
    await expectEveryImageLoads(page);
    await page.evaluate(() => window.scrollTo(0, 0));

    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      const viewportWidth = window.innerWidth;
      const offenders = [...document.querySelectorAll<HTMLElement>("body *")]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            getComputedStyle(element).position !== "fixed" &&
            rect.right > viewportWidth + 1
          );
        })
        .slice(0, 5)
        .map(
          (element) =>
            `${element.tagName.toLowerCase()}.${[...element.classList].slice(0, 3).join(".")}`,
        );
      return {
        scrollWidth: root.scrollWidth,
        innerWidth: viewportWidth,
        offenders,
      };
    });
    expect(
      overflow.scrollWidth,
      `伸出视口的元素：${overflow.offenders.join("、") || "无"}`,
    ).toBeLessThanOrEqual(overflow.innerWidth);

    await expectNoAxeViolations(page);
  });
});
