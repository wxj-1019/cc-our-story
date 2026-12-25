import { expect, test } from "./fixtures";
import { signIn } from "./helpers";

// 个人模式的站点没有心意商城：导航里没有，直接地址和接口也都不开。
test.describe("心意商城（个人模式）", () => {
  test("页面、仓库和后台都是 404，接口直接回站点首页", async ({ page }) => {
    await signIn(page);

    for (const path of [
      "/shop",
      "/shop/warehouse",
      "/admin/shop",
      "/admin/shop/publish",
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
    }

    for (const path of [
      "/api/v1/shop",
      "/api/v1/shop/warehouse",
      "/api/v1/admin/shop",
    ]) {
      const response = await page.request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBeGreaterThanOrEqual(300);
      expect(response.status()).toBeLessThan(400);
      expect(response.headers()["location"]).toBe("/");
    }

    await page.goto("/");
    await expect(
      page.getByRole("navigation", { name: "站内导航" }).getByRole("link", {
        name: "心意商城",
      }),
    ).toHaveCount(0);
  });
});
