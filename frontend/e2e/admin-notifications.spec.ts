import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  dismissToasts,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn,
} from "./helpers";

const p256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString(
  "base64url",
);
const auth = Buffer.alloc(16, 11).toString("base64url");

/** 只替换浏览器之外的推送服务；Service Worker、CSRF、.NET 设备台账都走真实实现。 */
async function fakeBrowserPush(page: Page, endpoint: string) {
  await page.addInitScript(
    ({ endpoint, p256dh, auth }) => {
      let current: PushSubscription | null = null;
      const subscription = {
        endpoint,
        toJSON: () => ({ keys: { p256dh, auth } }),
        unsubscribe: async () => {
          current = null;
          return true;
        },
      } as unknown as PushSubscription;
      Object.defineProperty(Notification, "permission", {
        configurable: true,
        get: () => "granted",
      });
      Notification.requestPermission = async () => "granted";
      PushManager.prototype.getSubscription = async () => current;
      PushManager.prototype.subscribe = async () => {
        current = subscription;
        return subscription;
      };
    },
    { endpoint, p256dh, auth },
  );
}

async function unsubscribe(request: APIRequestContext, endpoint: string) {
  const me = await (await request.get("/api/v1/me")).json();
  await request.post("/api/push/unsubscribe", {
    headers: { "x-csrf-token": me.csrfToken },
    data: { endpoint },
  });
}

test.describe("通知、Push 与 PWA", () => {
  test("manifest、图标、元数据和根作用域 Service Worker 都可公开读取，不带私密配置", async ({
    page,
  }) => {
    const manifest = await page.request.get("/manifest.webmanifest");
    expect(manifest.status()).toBe(200);
    const data = await manifest.json();
    expect(data.scope).toBe("/");
    expect(data.start_url).toBe("/");
    expect(data.icons).toHaveLength(3);
    expect(JSON.stringify(data)).not.toMatch(/private|vapid|smtp/i);

    for (const icon of [
      "/assets/icons/icon-192.png",
      "/assets/icons/icon-512.png",
      "/assets/icons/icon-maskable-512.png",
    ]) {
      const response = await page.request.get(icon);
      expect(response.status(), icon).toBe(200);
      const bytes = await response.body();
      expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    }

    const worker = await page.request.get("/sw.js");
    expect(worker.status()).toBe(200);
    const source = await worker.text();
    expect(source).toContain("pushsubscriptionchange");
    expect(source).toContain("x-csrf-token");
    expect(source).not.toContain("caches.");

    await page.goto("/");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/manifest.webmanifest",
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      "href",
      "/assets/icons/icon-180.png",
    );
    await expect
      .poll(() =>
        page.evaluate(async () => (await navigator.serviceWorker.ready).scope),
      )
      .toBe(`${new URL(page.url()).origin}/`);
  });

  test("通知偏好能保存；站点未配邮件时测试按钮说明情况", async ({ page }) => {
    await signIn(page);
    await page.goto("/admin/notifications");
    const before = await (
      await page.request.get("/api/v1/admin/notifications")
    ).json();
    try {
      await page.getByLabel("每天提醒时间").fill("21:30");
      await page.getByLabel("新记录", { exact: true }).uncheck();
      await page.getByRole("button", { name: "保存通知偏好" }).click();
      await expect(page.getByText("通知偏好已经保存。")).toBeVisible();
      await page.reload();
      await expect(page.getByLabel("每天提醒时间")).toHaveValue("21:30");
      await expect(
        page.getByLabel("新记录", { exact: true }),
      ).not.toBeChecked();
      await expect(
        page.getByRole("button", { name: "发一封测试邮件" }),
      ).toBeDisabled();
      await expect(
        page.getByText("站点还没配好邮件渠道；邮箱保持原样。"),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page, "通知设置");
      await dismissToasts(page);
      await expectNoAxeViolations(page);
    } finally {
      const me = await (await page.request.get("/api/v1/me")).json();
      await page.request.post("/api/v1/admin/notifications", {
        headers: { "x-csrf-token": me.csrfToken },
        data: before.preferences,
      });
    }
  });

  test("订阅真实写入设备台账，另一个账号明确开启可接管；写接口缺防伪令牌会被拒绝", async ({
    page,
    browser,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    const baseURL = test.info().project.use.baseURL as string;
    const endpoint = `https://push.example.test/device/${Date.now().toString(36)}`;
    await fakeBrowserPush(page, endpoint);
    await signIn(page, "boy");
    await page.goto("/admin/notifications");

    const noCsrf = await page.request.post("/api/push/subscribe", {
      data: { endpoint, p256dh, auth },
    });
    expect(noCsrf.status()).toBe(400);

    const other = await browser.newContext({ baseURL });
    try {
      await page.getByRole("button", { name: "开启这台设备的通知" }).click();
      await expect(
        page.getByText("通知已开启，这台设备会收到新动态。"),
      ).toBeVisible();
      const boyDevices = page.locator(
        'section[aria-labelledby="push-devices"]',
      );
      await expect(boyDevices.getByRole("listitem")).toHaveCount(1);

      const girl = await other.newPage();
      await fakeBrowserPush(girl, endpoint);
      await signIn(girl, "girl");
      await girl.goto("/admin/notifications");
      await girl.getByRole("button", { name: "开启这台设备的通知" }).click();
      await expect(
        girl.getByText("通知已开启，这台设备会收到新动态。"),
      ).toBeVisible();
      await expect(
        girl
          .locator('section[aria-labelledby="push-devices"]')
          .getByRole("listitem"),
      ).toHaveCount(1);

      await page.reload();
      await expect(page.getByText("还没有设备开启浏览器推送。")).toBeVisible();
    } finally {
      await unsubscribe(page.request, endpoint);
      await unsubscribe(other.request, endpoint);
      await other.close();
    }
  });
});
