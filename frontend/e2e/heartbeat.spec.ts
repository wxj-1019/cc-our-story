import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { signIn } from "./helpers";

const home = "/";

/** 首页上「祝福」那一格里的数字：访客送出的总数。 */
const guestNumber = (page: Page) =>
  page
    .locator("span.rounded-full", { hasText: /^祝福\s*\d/ })
    .locator("strong.heart-number");

/** 成员自己那一侧（左边那张卡片）「想你」的数字。 */
const memberNumber = (page: Page) =>
  page
    .locator("span.rounded-full", { hasText: /^想你\s*\d/ })
    .first()
    .locator("strong.heart-number");

/** 访客的心动按钮：没到上限和到上限时，读屏用的说明不一样。 */
const guestHeart = (page: Page) =>
  page.getByRole("button", { name: /送上一句祝福|已经全部送达/ });

const memberHeart = (page: Page) =>
  page.getByRole("button", { name: "送出一颗心，让对方知道你在想他" });

/** 按钮下面那一行提示。 */
const feedback = (page: Page) => page.getByRole("status");

const isHeartbeat = (response: import("@playwright/test").Response) =>
  new URL(response.url()).pathname === "/api/heartbeat";

interface Stubbed {
  status: number;
  body: string;
}

/** 把心动接口换成固定的答复，返回「被调过几次」。 */
async function stubHeartbeat(page: Page, reply: () => Stubbed) {
  let calls = 0;
  await page.route("**/api/heartbeat", async (route) => {
    calls += 1;
    const answer = reply();
    await route.fulfill({
      status: answer.status,
      contentType: "application/json",
      body: answer.body,
    });
  });
  return () => calls;
}

test.describe("首页心动", () => {
  test("访客点一下：数字马上加一，后端记上了，刷新后还是新的数", async ({
    page,
    consoleErrors,
  }) => {
    await page.goto(home);
    const heart = guestHeart(page);
    // 脚本接上之前它只是一个装饰；变成按钮就说明接上了。
    await expect(heart).toHaveAttribute("aria-label", "送上一句祝福");
    const before = Number(await guestNumber(page).innerText());

    const receipt = page.waitForResponse(isHeartbeat);
    await heart.click();
    // 不等后端回话，数字先加上去。
    await expect(guestNumber(page)).toHaveText(String(before + 1));

    // 页面上带的令牌是服务端渲染时签给「这个访客」的：后端认得它，才说明两边看到的是同一个人。
    const response = await receipt;
    expect(response.status()).toBe(200);
    const json = (await response.json()) as { accepted?: number };
    expect(json.accepted, "后端应当记下这一下").toBeGreaterThan(0);
    await expect(feedback(page)).toContainText("祝福已送达");

    await page.reload();
    await expect(guestHeart(page)).toBeVisible();
    await expect(guestNumber(page)).toHaveText(String(before + 1));
    expect(consoleErrors).toEqual([]);
  });

  test("登录的成员点一下：自己那一侧的数字加一，后端也认", async ({ page }) => {
    await signIn(page);
    await page.goto(home);
    const heart = memberHeart(page);
    await expect(heart).toBeVisible();
    const before = Number(await memberNumber(page).innerText());

    const receipt = page.waitForResponse(isHeartbeat);
    await heart.click();
    await expect(memberNumber(page)).toHaveText(String(before + 1));

    const response = await receipt;
    expect(response.status()).toBe(200);
    const json = (await response.json()) as { accepted?: number };
    expect(json.accepted).toBeGreaterThan(0);
    // 提示用的是成员的说法。
    await expect(feedback(page)).toContainText("想你已送达");
  });

  test("到上限：按钮说明变了，再点数字不涨，也不再往后端发", async ({
    page,
  }) => {
    const calls = await stubHeartbeat(page, () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        accepted: 0,
        limited: true,
        dailyLimit: 3,
        role: "guest",
        totals: { boy: 5, girl: 6, guest: 30 },
        self: { today: 3 },
        display: { today: 9, streak: 2, best: 9 },
      }),
    }));
    await page.goto(home);
    const heart = guestHeart(page);
    await expect(heart).toHaveAttribute("aria-label", "送上一句祝福");

    await heart.click();

    // 一切以后端为准：显示的是回执里的总数。
    await expect(guestNumber(page)).toHaveText("30");
    await expect(heart).toHaveAttribute("aria-disabled", "true");
    await expect(heart).toHaveAttribute(
      "aria-label",
      "今天的 3 份祝福已经全部送达，明天再继续",
    );
    await expect(feedback(page)).toContainText("今日祝福已达上限");

    // 到上限以后按钮还能点（好让人看到提示），但点了不涨、不发请求。
    await heart.click({ force: true });
    await heart.click({ force: true });
    await page.waitForTimeout(900);
    await expect(guestNumber(page)).toHaveText("30");
    expect(calls()).toBe(1);
  });

  test("页面开太久令牌过期：说清楚要刷新，数字不白涨一遍", async ({ page }) => {
    const calls = await stubHeartbeat(page, () => ({
      status: 403,
      body: JSON.stringify({
        ok: false,
        message: "页面停留太久啦，刷新一下再点。",
      }),
    }));
    await page.goto(home);
    const heart = guestHeart(page);
    await expect(heart).toHaveAttribute("aria-label", "送上一句祝福");
    const before = Number(await guestNumber(page).innerText());

    await heart.click();

    // 这一下没记上：浮动通知说明原因，数字退回去。
    await expect(page.getByText("这一下没记上")).toBeVisible();
    await expect(
      page.getByText("页面停留太久啦，刷新一下再点。"),
    ).toBeVisible();
    await expect(guestNumber(page)).toHaveText(String(before));

    // 再点：不往后端发了，按钮下面直接说同一句，数字不动。
    await heart.click();
    await expect(feedback(page)).toContainText(
      "页面停留太久啦，刷新一下再点。",
    );
    await page.waitForTimeout(900);
    expect(calls()).toBe(1);
    await expect(guestNumber(page)).toHaveText(String(before));
  });

  test("发不出去：数字退回去，提醒一次就够", async ({ page }) => {
    await page.route("**/api/heartbeat", (route) =>
      route.abort("connectionfailed"),
    );

    await page.goto(home);
    const heart = guestHeart(page);
    await expect(heart).toHaveAttribute("aria-label", "送上一句祝福");
    const before = Number(await guestNumber(page).innerText());

    await heart.click();
    await expect(page.getByText("这一下没记上")).toBeVisible();
    await expect(guestNumber(page)).toHaveText(String(before));

    // 再失败也不一直弹：头一条通知还在（它约 4 秒后才消失），条数仍然是一。
    await heart.click();
    await page.waitForTimeout(900);
    await expect(page.getByText("这一下没记上")).toHaveCount(1);
    await expect(guestNumber(page)).toHaveText(String(before));
  });

  test("没有脚本时它只是一个装饰，不是按钮", async ({ browser }) => {
    const baseURL = test.info().project.use.baseURL as string;
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
    });
    try {
      const page = await context.newPage();
      await page.goto(home);
      await expect(page.locator(".heart-disc")).toBeVisible();
      await expect(page.locator("button.heart-button")).toHaveCount(0);
      // 数字照样显示（服务端渲染的那一份）。
      await expect(guestNumber(page)).toHaveText(/^\d/);
    } finally {
      await context.close();
    }
  });

  test("触屏上按钮够大好点", async ({ page }) => {
    test.skip(
      !test.info().project.name.includes("mobile"),
      "只在触屏那一套里跑",
    );
    await page.goto(home);
    const box = await guestHeart(page).boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
});

test.describe("每日来访", () => {
  const isVisit = (request: import("@playwright/test").Request) =>
    request.method() === "POST" &&
    new URL(request.url()).pathname === "/api/v1/visit";

  test("登录后打开首页：向后端报一次到，后端认了", async ({ page }) => {
    await signIn(page);

    const reported = page.waitForResponse(
      (response) => isVisit(response.request()),
      { timeout: 15_000 },
    );
    await page.goto(home);
    // 等首页彻底加载完，看会不会重复报。
    await expect(memberHeart(page)).toBeVisible();
    await page.locator("footer").waitFor();

    const response = await reported;
    expect(response.status()).toBe(200);
    expect(((await response.json()) as { ok?: boolean }).ok).toBe(true);
  });

  test("没登录不报：访客没有「今天来过」这一说", async ({ page }) => {
    const visits: string[] = [];
    page.on("request", (request) => {
      if (isVisit(request)) visits.push(request.url());
    });

    await page.goto(home);
    await expect(guestHeart(page)).toBeVisible();
    await page.locator("footer").waitFor();

    expect(visits).toEqual([]);
  });
});
