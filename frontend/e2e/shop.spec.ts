import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn,
} from "./helpers";

// 心意商城 `/shop`、心愿仓库 `/shop/warehouse` 和后台 `/admin/shop`。
// 兑换和发布会写数据，所以跑在写沙箱里；沙箱之间共享状态，按身份和编号断言。

const execFileAsync = promisify(execFile);

/** 只在隔离账本里补一笔测试心意；每日奖励是否已经领过不影响兑换用例。 */
async function seedHeartPoints(userId: number, amount: number) {
  const database = path.join(
    __dirname,
    "..",
    ".e2e",
    "data-writer",
    "ourstory.db",
  );
  const sourceKey = `e2e:${crypto.randomUUID()}`;
  const script = [
    "import sqlite3",
    `db=sqlite3.connect(${JSON.stringify(database)},timeout=10)`,
    `db.execute('insert into heart_point_entries (UserId,ChangeAmount,Reason,SourceKey,Note,IsBackfill,CreatedAt) values (?,?,?,?,?,?,?)',(${userId},${amount},5,${JSON.stringify(sourceKey)},'端到端测试心意',1,${Date.now()}))`,
    "db.commit()",
  ].join(";");
  await execFileAsync("python", ["-I", "-c", script]);
}

/** 他发一件 5 点的心愿，她有一笔明确的测试心意；自己发布的心愿不能自己兑换。 */
async function prepareHeartPoints(
  page: import("@playwright/test").Page,
  browser: import("@playwright/test").Browser,
  baseURL: string,
): Promise<string> {
  const title = `一块小心意 ${Date.now().toString(36)}`;
  const sellerContext = await browser.newContext({ baseURL });
  try {
    const seller = await sellerContext.newPage();
    await signIn(seller, "boy");
    const me = await (await seller.request.get("/api/v1/me")).json();
    const published = await seller.request.post("/api/v1/admin/shop", {
      headers: { "x-csrf-token": me.csrfToken },
      data: {
        title,
        description: "就用一点心意试试兑换。",
        price: 5,
        isPrivate: false,
        redeemMode: "mutualConfirm",
        listingDays: 30,
        validDays: 30,
      },
    });
    expect(published.status(), "发布一件心愿应当成功").toBe(201);
  } finally {
    await sellerContext.close();
  }

  const buyer = await (await page.request.get("/api/v1/me")).json();
  await seedHeartPoints(buyer.user.id, 5);
  const shop = await (await page.request.get("/api/v1/shop")).json();
  expect(
    shop.balance,
    "隔离账本里应当准备好这次兑换的心意",
  ).toBeGreaterThanOrEqual(5);
  return title;
}

test.describe("心意商城", () => {
  test("访客只看到公开的心愿，提示登录后才能兑换；按发布者筛选", async ({
    page,
  }) => {
    const response = await page.goto("/shop?focus=1");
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
    // 重复运行会新增心愿，用 focus 定位演示数据，别假设它总在第一页。
    await page.goto("/shop?seller=girl&focus=2");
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
    // 他发布，她兑换：自己发布的心愿不能自己兑换
    const wish = await prepareHeartPoints(page, browser, baseURL);

    await page.goto("/shop");
    const card = page.locator("article").filter({ hasText: wish });
    await card.getByRole("button", { name: "立即兑换" }).click();
    await page.getByRole("button", { name: "确认兑换" }).click();
    await expect(page.getByText(/已放入心愿仓库/)).toBeVisible();

    await page.goto("/shop/warehouse");
    const holding = page.locator("article").filter({ hasText: wish });
    await holding.getByRole("button", { name: "使用" }).click();
    await expect(page.getByText("已发起使用，等待对方确认")).toBeVisible();

    // 发布者那边：等我履约，确认完成
    const other = await browser.newContext({ baseURL });
    try {
      const seller = await other.newPage();
      await signIn(seller, "boy");
      await seller.goto("/shop/warehouse");
      const promise = seller.locator("article").filter({ hasText: wish });
      await promise.getByRole("button", { name: "确认完成" }).click();
      await expect(seller.getByText(/已确认完成/)).toBeVisible();
    } finally {
      await other.close();
    }

    await page.reload();
    await expect(
      page
        .locator("article")
        .filter({ hasText: wish })
        .getByText("已使用")
        .first(),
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
    await page.getByRole("button", { name: "确认发布" }).click();
    await page.waitForURL(/\/admin\/shop$/);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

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
