import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoAxeViolations } from "./helpers";

// 个人模式：站点对访客表现成「一个人的记录」，首页上不能出现任何双人内容。
// 这组测试只跑在 personal- 开头的项目里，指向第二套（个人模式）沙箱。

const coupleTexts = [
  "两个人的小宇宙",
  "想你",
  "祝福",
  "心动珍藏",
  "在一起",
  "始于",
  "花信如期",
  "心意商城",
];

async function expectEveryImageLoads(page: Page) {
  const images = page.locator("main img");
  const count = await images.count();
  expect(count, "页面上应当有图片").toBeGreaterThanOrEqual(3);
  for (let index = 0; index < count; index++) {
    const image = images.nth(index);
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        image.evaluate(
          (element) =>
            (element as HTMLImageElement).complete &&
            (element as HTMLImageElement).naturalWidth > 0,
        ),
      )
      .toBe(true);
  }
}

test("首页是个人版：标题是站名，没有双人区块、情侣栏目和「第 N 天」", async ({
  page,
  consoleErrors,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);

  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const title = (await heading.textContent())?.trim() ?? "";
  expect(title).not.toBe("");
  expect(title).not.toBe("两个人的小宇宙");

  // 「下一个日子」预告条：纪念日是站长自己记的日子，个人模式照常预告，整条链到那个日子。
  const nextDay = page.getByRole("region", { name: "下一个日子" });
  await expect(nextDay.getByRole("link")).toHaveAttribute(
    "href",
    /^\/anniversaries\/\d+$/,
  );

  // 整个正文区（含不显示的文字）都不该有这些词，不依赖「有没有渲染某个区块」的假设。
  // 预告条里的标题是站长自己写的日子名（和 /anniversaries 页同一份数据，演示数据里就叫「在一起纪念日」），不算情侣信息，摘出去再查。
  const text =
    (await page.locator("main").evaluate((main) => {
      const clone = main.cloneNode(true) as HTMLElement;
      clone.querySelector("section[aria-labelledby=next-day-title]")?.remove();
      return clone.textContent;
    })) ?? "";
  for (const word of coupleTexts) {
    expect(text, `首页正文里不该有「${word}」`).not.toContain(word);
  }
  expect(text).not.toMatch(/第 \d+ 天/);

  for (const label of ["相伴", "心动珍藏", "最近发布的心愿"]) {
    await expect(page.getByRole("region", { name: label })).toHaveCount(0);
  }
  for (const href of ["/cycles", "/shop"]) {
    await expect(page.locator(`a[href^='${href}']`)).toHaveCount(0);
  }

  // 栏目卡片只有点点滴滴、纪念日和塔罗占卜三张（相册、年度回顾、心意商城属于情侣阵）。
  const space = page.getByRole("region", { name: "专属空间" });
  await expect(space.getByRole("link")).toHaveCount(3);
  await expect(space.getByRole("link", { name: /^点点滴滴/ })).toHaveAttribute(
    "href",
    "/moments",
  );
  await expect(space.getByRole("link", { name: /^纪念日/ })).toHaveAttribute(
    "href",
    "/anniversaries",
  );
  await expect(space.getByRole("link", { name: /^塔罗占卜/ })).toHaveAttribute(
    "href",
    "/tarot",
  );

  // 页面底部的落款换了说法。
  await expect(page.getByText("— 今日小记")).toBeAttached();
  await expect(page.getByText("今日恋爱小记")).toHaveCount(0);

  // 个人模式也有最近记录直达入口，点击后焦点落到同一个目标区块。
  const latest = page.getByRole("link", { name: /阅读最近记录/ });
  await expect(latest).toBeVisible();
  await latest.click();
  await expect(page).toHaveURL(/#recent-moments$/);
  await expect(
    page.getByRole("region", { name: "最近的点点滴滴" }),
  ).toBeFocused();

  expect(consoleErrors).toEqual([]);
});

test("导航里没有情侣栏目", async ({ page }) => {
  await page.goto("/");
  await page.locator("footer").waitFor();

  const desktop = test.info().project.name.startsWith("personal-desktop");
  const navigation = desktop
    ? page.getByRole("navigation", { name: "站内导航" })
    : (await openDrawer(page)).getByRole("navigation", {
        name: "移动站内导航",
      });

  // 塔罗占卜在个人模式下也保留（只隐藏情侣牌阵），和双人模式一样排在首页后面。
  const hrefs = await navigation
    .getByRole("link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(hrefs).toEqual([
    "/",
    "/tarot",
    "/moments",
    "/album",
    "/anniversaries",
    "/review",
  ]);
});

test("接口给访客的首页数据里没有双人信息", async ({ page }) => {
  const home = await (await page.request.get("/api/v1/home")).json();

  expect(home.site.personalMode).toBe(true);
  expect(home.site.boyName).toBe("");
  expect(home.site.girlName).toBe("");
  expect(home.site.boyAvatar).toBe("");
  expect(home.site.girlAvatar).toBe("");
  expect(home.site.loveLetters).toEqual([]);
  expect(home.loveDays).toBe(0);
  expect(home.loveStartedAt).toBe("");
  expect(home.loveStartedAtUnixMs).toBe(0);
  expect(home.heartbeatToken).toBe("");
  expect(home.loveLetter).toBe("");
  expect(home.latestShopItems).toEqual([]);
  expect(home.shopCount).toBe(0);
  // 正向对照：记录本身照常给出，只是不带「在一起第几天」。
  expect(home.latestMoments.length).toBeGreaterThan(0);
  for (const moment of home.latestMoments) {
    expect(moment.loveDay).toBe(0);
  }
});

test("图片都能加载，没有横向溢出，无障碍检查没有违规项", async ({ page }) => {
  await page.goto("/");
  await expectEveryImageLoads(page);
  await page.evaluate(() => window.scrollTo(0, 0));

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

async function openDrawer(page: Page) {
  await page.getByRole("button", { name: "打开导航菜单" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}
