import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { accounts, lockedLetter, lockedSlug } from "./helpers";

const list = "/moments";
const lockedPath = `/moments/${lockedSlug}`;

/** 从登录页登录，回来还停在 returnUrl 指的那一页。 */
async function login(
  page: Page,
  returnUrl: string,
  password = accounts.boy.password,
) {
  await page.goto(`/login?returnUrl=${encodeURIComponent(returnUrl)}`);
  await page.getByLabel("登录名").fill(accounts.boy.userName);
  await page.getByLabel("口令", { exact: true }).fill(password);
  await page.getByRole("button", { name: "进入后台" }).click();
}

test.describe("登录", () => {
  // 每个用例都是全新的浏览器会话，身上一个 Cookie 都没有。
  // 防伪令牌必须和浏览器手里的防伪 Cookie 配成一对，而这一对只能由浏览器自己发起的请求去要；
  // 这里不刷新页面就能登录，说明那条路是通的。
  test("第一次来的访客：不刷新页面就能登录，并回到来之前的那一页", async ({
    page,
    consoleErrors,
  }) => {
    await login(page, list);
    await page.waitForURL(list);

    // 登录后的身份差异体现在页面上：草稿也在列表里，写入口出现了。
    await expect(page.getByText("8 个瞬间")).toBeVisible();
    await expect(page.getByRole("link", { name: "记录这一刻" })).toBeVisible();

    const me = await (await page.request.get("/api/v1/me")).json();
    expect(me.authenticated).toBe(true);
    expect(me.user.userName).toBe(accounts.boy.userName);
    // 引导数据里不该有口令哈希这类东西。
    expect(JSON.stringify(me)).not.toMatch(/password/i);
    expect(consoleErrors).toEqual([]);
  });

  test("口令不对：提示来自后端，登录名还在，焦点回到口令框", async ({
    page,
  }) => {
    await page.goto(`/login?returnUrl=${encodeURIComponent(list)}`);
    await page.getByLabel("登录名").fill(accounts.boy.userName);
    await page.getByLabel("口令", { exact: true }).fill("not-the-password");
    await page.getByRole("button", { name: "进入后台" }).click();

    const alert = page.locator("form [role='alert']");
    await expect(alert).toHaveText("登录名或口令不对。");
    await expect(page.getByLabel("登录名")).toHaveValue(accounts.boy.userName);
    await expect(page.getByLabel("口令", { exact: true })).toBeFocused();
    expect(new URL(page.url()).pathname).toBe("/login");

    // 改对之后不用重新加载页面就能进去。
    await page.getByLabel("口令", { exact: true }).fill(accounts.boy.password);
    await page.getByRole("button", { name: "进入后台" }).click();
    await page.waitForURL(list);
    await expect(page.getByRole("link", { name: "记录这一刻" })).toBeVisible();
  });

  test("登录状态只在登录过的那个浏览器会话里", async ({ browser, page }) => {
    const baseURL = test.info().project.use.baseURL as string;
    await login(page, list);
    await page.waitForURL(list);

    // 另一个会话看到的仍是访客的样子。
    const other = await browser.newContext({ baseURL });
    try {
      const guest = await other.newPage();
      await guest.goto(list);
      await expect(guest.getByText("7 个瞬间")).toBeVisible();
      await expect(guest.getByRole("link", { name: "记录这一刻" })).toHaveCount(
        0,
      );

      const me = await (await other.request.get("/api/v1/me")).json();
      expect(me.authenticated).toBe(false);
      expect(me.user).toBeNull();
    } finally {
      await other.close();
    }

    // 成员这边不用密码就能看上锁的记录。
    await page.goto(lockedPath);
    await expect(page.locator(".article-body")).toContainText(lockedLetter);
  });

  test("已经登录的人再打开登录页：直接送去要去的地方", async ({ page }) => {
    await login(page, list);
    await page.waitForURL(list);

    await page.goto(`/login?returnUrl=${encodeURIComponent(list)}`);
    await page.waitForURL(list);
    await expect(page.getByRole("link", { name: "记录这一刻" })).toBeVisible();
  });
});
