import { expect, test } from "./fixtures";
import {
  createMoment,
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  removeTrackedMoments,
  signIn,
} from "./helpers";

// 心意商城 `/shop`、心愿仓库 `/shop/warehouse` 和后台 `/admin/shop`。
// 兑换和发布会写数据，所以跑在写沙箱里；沙箱之间共享状态，按身份和编号断言。

/** 给当前登录的人发几篇记录攒心意（记录奖励是站点设置里的那一档）。 */
async function earnHeartPoints(
  page: import("@playwright/test").Page,
  title: string,
) {
  await createMoment(page, { title, content: "攒一点心意。" });
}

test.describe("心意商城", () => {
  test.afterEach(async ({ baseURL }) => {
    // 攒心意发的那几篇记录清掉，别把演示内容越堆越多
    await removeTrackedMoments(baseURL as string);
  });

  test("访客只看到公开的心愿，提示登录后才能兑换；按发布者筛选", async ({
    page,
  }) => {
    const response = await page.goto("/shop");
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: "心意商城" }),
    ).toBeVisible();
    await expect(page.getByText("一起看一次日出")).toBeVisible();
    // 私密的心愿不给访客看
    await expect(page.getByText("做一顿不放辣椒的晚饭")).toHaveCount(0);
    await expect(page.getByText("登录后才能兑换").first()).toBeVisible();

    await page.getByRole("link", { name: "她发布的" }).click();
    await expect(page).toHaveURL(/\/shop\?seller=girl/);
    await expect(page.getByText("一起看一次日出")).toHaveCount(0);
    await expect(page.getByText("牵手逛一圈旧书市集")).toBeVisible();
    await expect(page.getByText("做一顿不放辣椒的晚饭")).toHaveCount(0);
  });

  test("兑换：心愿进仓库，双方确认后才完成；发布者也能看到待履约", async ({
    page,
    browser,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    const baseURL = test.info().project.use.baseURL as string;
    await signIn(page, "girl");
    // 先攒够心意（记录奖励一笔一笔来，攒到 20 以上）
    const balance = async () => {
      const response = await page.request.get("/api/v1/shop");
      return (await response.json()).balance as number;
    };
    for (let index = 0; (await balance()) < 20; index++) {
      await earnHeartPoints(page, `攒心意 ${Date.now().toString(36)}-${index}`);
    }

    await page.goto("/shop");
    const card = page.locator("article").filter({ hasText: "一起看一次日出" });
    await card.getByRole("button", { name: "立即兑换" }).click();
    await expect(page.getByText(/已放入心愿仓库/)).toBeVisible();

    await page.goto("/shop/warehouse");
    const holding = page
      .locator("article")
      .filter({ hasText: "一起看一次日出" });
    await holding.getByRole("button", { name: "使用" }).click();
    await expect(page.getByText("已发起使用，等待对方确认")).toBeVisible();

    // 发布者那边：等我履约，确认完成
    const other = await browser.newContext({ baseURL });
    try {
      const seller = await other.newPage();
      await signIn(seller, "boy");
      await seller.goto("/shop/warehouse");
      const promise = seller
        .locator("article")
        .filter({ hasText: "一起看一次日出" });
      await promise.getByRole("button", { name: "确认完成" }).click();
      await expect(seller.getByText(/已确认完成/)).toBeVisible();
    } finally {
      await other.close();
    }

    await page.reload();
    await expect(
      page
        .locator("article")
        .filter({ hasText: "一起看一次日出" })
        .getByText("已使用"),
    ).toBeVisible();
    // 心意账单里有这一笔支出
    await expect(page.getByText("兑换心愿").first()).toBeVisible();
  });

  test("后台发布和预设：发布一件、新建一个预设、停用再删掉", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/admin/shop");
    await expect(page.getByRole("heading", { name: "心意商城" })).toBeVisible();

    // 选预设填名字，描述也带出来
    await page.getByRole("link", { name: "发布心愿" }).click();
    await page.getByLabel("用一个预设（可选）").selectOption({ index: 1 });
    const title = `发布 ${Date.now().toString(36)}`;
    await page.getByLabel("心愿名称").fill(title);
    await page.getByLabel("兑换需要的心意").fill("5");
    await page.getByRole("button", { name: "发布心愿" }).click();
    await page.waitForURL(/\/admin\/shop$/);
    await expect(page.getByText(title)).toBeVisible();

    // 新建一个预设，再停用、删掉
    const preset = `预设 ${Date.now().toString(36)}`;
    await page.getByLabel("心愿名称", { exact: true }).fill(preset);
    await page.getByRole("button", { name: "新建预设" }).click();
    await expect(page.getByText(preset)).toBeVisible();
    const row = page.locator("li").filter({ hasText: preset });
    await row.getByRole("button", { name: "停用" }).click();
    await expect(row.getByText("已停用")).toBeVisible();
    await row.getByRole("button", { name: "删除" }).click();
    await page
      .getByRole("button", { name: "删除", exact: true })
      .last()
      .click();
    await expect(page.getByText(preset)).toHaveCount(0);
  });
});

test.describe("心意商城的深色模式和手机宽度", () => {
  test.use({ colorScheme: "dark" });

  test("商城、仓库和后台两个页面都没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    await signIn(page);
    for (const path of [
      "/shop",
      "/shop/warehouse",
      "/admin/shop",
      "/admin/shop/publish",
    ]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expectEveryImageLoads(page, { minimum: 0 });
      await expectNoHorizontalOverflow(page, path);
      await expectNoAxeViolations(page);
    }
  });
});
