import { expect, test } from "./fixtures";
import { signIn } from "./helpers";

test.describe("阶段 6 后台的个人模式边界", () => {
  test("氛围组页面和 API 关闭；纪念日仍可管理", async ({ page }) => {
    await signIn(page);

    for (const path of ["/admin/atmosphere", "/admin/atmosphere/edit"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
    }
    const atmosphere = await page.request.get("/api/v1/admin/atmosphere", {
      maxRedirects: 0,
    });
    expect(atmosphere.status()).toBeGreaterThanOrEqual(300);
    expect(atmosphere.status()).toBeLessThan(400);
    expect(atmosphere.headers()["location"]).toBe("/");

    for (const path of ["/admin/anniversaries", "/admin/anniversaries/edit"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
    }
    const anniversaries = await page.request.get("/api/v1/admin/anniversaries");
    expect(anniversaries.status()).toBe(200);

    await page.goto("/admin");
    await expect(page.getByRole("link", { name: "氛围组" })).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "纪念日" }).first(),
    ).toBeVisible();
  });

  test("账号、留言、备份、通知和站点设置不因个人模式关闭", async ({ page }) => {
    await signIn(page);
    for (const path of [
      "/admin/account",
      "/admin/comments",
      "/admin/backup",
      "/admin/media",
      "/admin/notifications",
      "/admin/settings",
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
    }

    // 表单虽然在个人模式下隐藏，直接 API 也不能给对方发消息。
    const me = await (await page.request.get("/api/v1/me")).json();
    const direct = await page.request.post("/api/push/send", {
      maxRedirects: 0,
      headers: { "x-csrf-token": me.csrfToken },
      data: { body: "个人模式下不该发出去" },
    });
    expect(direct.status()).toBeGreaterThanOrEqual(300);
    expect(direct.status()).toBeLessThan(400);
    expect(direct.headers()["location"]).toBe("/");
  });

  test("个人模式天气设置只显示默认城市，不显示男生/女生城市字段", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/admin/settings");
    const form = page.getByRole("form", { name: "天气与氛围" });
    await expect(form).toBeVisible();

    const defaultCity = form.getByLabel("默认城市", { exact: true });
    await expect(defaultCity).toBeVisible();
    await expect(defaultCity).toHaveValue("雪夜城");
    await expect(form.getByLabel("男生城市", { exact: true })).toHaveCount(0);
    await expect(form.getByLabel("女生城市", { exact: true })).toHaveCount(0);
  });
});
