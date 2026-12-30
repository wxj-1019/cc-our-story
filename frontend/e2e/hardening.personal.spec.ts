import { expect, test } from "./fixtures";

test.describe("个人模式的 SEO 边界", () => {
  test("sitemap 不列商城，robots 明确屏蔽商城", async ({ page }) => {
    const robots = await page.request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain("Disallow: /shop\n");

    const sitemap = await page.request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    const xml = await sitemap.text();
    expect(xml).not.toContain("/shop</loc>");
    expect(xml).toContain("/moments</loc>");
  });
});
