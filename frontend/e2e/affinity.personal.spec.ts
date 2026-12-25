import { expect, test } from "./fixtures";
import { signIn } from "./helpers";

// 个人模式的站点没有「心有灵犀」：导航里没有，直接地址和接口也都不开。
test.describe("心有灵犀（个人模式）", () => {
  test("页面和后台都是 404，接口直接回站点首页，导航里没有这个栏目", async ({
    page,
  }) => {
    await signIn(page);

    for (const path of ["/affinity", "/admin/affinity"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
    }

    // 接口这一层由 SitePrivacy 拦下，回到首页，而不是把题库交出来
    const api = await page.request.get("/api/v1/affinity", { maxRedirects: 0 });
    expect(api.status()).toBeGreaterThanOrEqual(300);
    expect(api.status()).toBeLessThan(400);
    expect(api.headers()["location"]).toBe("/");
    const admin = await page.request.get("/api/v1/admin/affinity", {
      maxRedirects: 0,
    });
    expect(admin.headers()["location"]).toBe("/");

    await page.goto("/");
    await expect(
      page.getByRole("navigation", { name: "站内导航" }).getByRole("link", {
        name: "心有灵犀",
      }),
    ).toHaveCount(0);
  });
});
