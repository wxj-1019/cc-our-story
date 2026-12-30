import { expect, test } from "./fixtures";

/** 阶段 7 的只读加固：SEO、缓存、静态资源与首屏性能预算。 */
test.describe("SEO、缓存与性能", () => {
  test("robots.txt 和 sitemap.xml 可公开读取，只写公开栏目", async ({
    page,
    baseURL,
  }) => {
    const base = baseURL!;
    const robots = await page.request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    const rules = await robots.text();
    expect(rules).toContain("User-Agent: *");
    expect(rules).toContain("Disallow: /admin");
    expect(rules).toContain("Disallow: /api/");
    expect(rules).toContain("Disallow: /search");
    expect(rules).not.toContain("Disallow: /\n");
    expect(rules).toContain(`Sitemap: ${base}/sitemap.xml`);

    const response = await page.request.get("/sitemap.xml");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("xml");
    const xml = await response.text();
    for (const path of [
      "/",
      "/moments",
      "/album",
      "/anniversaries",
      "/review",
      "/shop",
    ]) {
      expect(xml).toContain(`<loc>${base}${path}</loc>`);
    }
    expect(xml).not.toContain("/admin");
    expect(xml).not.toContain("/cycles");
    expect(xml).not.toContain("letter-to-future");
  });

  test("公开页的 canonical 去掉筛选参数，上锁记录不建索引", async ({
    page,
    baseURL,
  }) => {
    const base = baseURL!;
    for (const [path, expected] of [
      ["/", "/"],
      ["/moments?page=2", "/moments"],
      ["/album?year=2025", "/album"],
      ["/anniversaries?year=2025&month=12", "/anniversaries"],
      ["/shop?focus=1", "/shop"],
      ["/moments/seaside-afternoon?replyTo=1", "/moments/seaside-afternoon"],
    ] as const) {
      await page.goto(path);
      const href = await page
        .locator('link[rel="canonical"]')
        .getAttribute("href");
      expect(href).toBeTruthy();
      const target = new URL(href!, base);
      expect(target.origin).toBe(base);
      expect(target.pathname).toBe(expected);
    }

    await page.goto("/review");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new URL("/review/2026", base).href,
    );

    await page.goto("/moments/letter-to-future");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
  });

  test("动态页面不进缓存，指纹静态资源才长期缓存", async ({ page }) => {
    for (const path of [
      "/",
      "/moments",
      "/album",
      "/anniversaries",
      "/login",
    ]) {
      const response = await page.request.get(path);
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toContain("no-store");
      expect(response.headers()["cache-control"]).toContain("private");
    }

    await page.goto("/");
    const script = await page
      .locator('script[src*="/_next/static/"]')
      .first()
      .getAttribute("src");
    expect(script).toBeTruthy();
    const asset = await page.request.get(script!);
    expect(asset.status()).toBe(200);
    expect(asset.headers()["cache-control"]).toContain("immutable");
    expect(asset.headers()["cache-control"]).toContain("max-age=31536000");
  });

  test("安全头在 HTML 与后端 API 上一致，不依赖某一层网关", async ({
    page,
  }) => {
    const html = await page.request.get("/");
    const api = await page.request.get("/api/v1/me");
    for (const name of [
      "x-content-type-options",
      "x-frame-options",
      "referrer-policy",
      "permissions-policy",
      "content-security-policy",
    ]) {
      expect(html.headers()[name], name).toBeTruthy();
      expect(html.headers()[name], name).toBe(api.headers()[name]);
    }
    expect(html.headers()["permissions-policy"]).toContain(
      "geolocation=(self)",
    );
    expect(html.headers()["permissions-policy"]).not.toContain(
      "geolocation=()",
    );
    expect(html.headers()["x-frame-options"]).toBe("DENY");
    expect(html.headers()["content-security-policy"]).toContain(
      "frame-ancestors 'none'",
    );
    expect(html.headers()["content-security-policy"]).toContain(
      "object-src 'none'",
    );
  });

  test("原图与派生图都使用 private/no-store，不进入共享缓存", async ({
    page,
  }) => {
    await page.goto("/moments/seaside-afternoon");
    const frame = page.locator(".article-body [data-full]").first();
    const derived = await frame.locator("img").getAttribute("src");
    const original = await frame.getAttribute("data-full");
    expect(derived).toContain("/media/");
    expect(original).toContain("/uploads/");

    for (const path of [derived!, original!]) {
      const response = await page.request.get(path);
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toContain("private");
      expect(response.headers()["cache-control"]).toContain("no-store");
      expect(response.headers()["cache-control"]).not.toContain("public");
      expect(response.headers()["cache-control"]).not.toContain("immutable");
    }
  });

  test("首页在首屏预算内，不加载运行时外部 CDN", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    expect((await response!.body()).byteLength).toBeLessThan(300_000);

    const state = await page.evaluate(() => {
      const navigation = performance.getEntriesByType(
        "navigation",
      )[0] as PerformanceNavigationTiming;
      return {
        responseStart: navigation.responseStart,
        origins: [
          ...new Set(
            performance
              .getEntriesByType("resource")
              .map((entry) => new URL(entry.name, location.href).origin)
              .filter((origin) => origin !== location.origin),
          ),
        ],
      };
    });
    // 这是回归预算，不是基准跑分；即使 CI 较慢，也应远低于 5 秒。
    expect(state.responseStart).toBeLessThan(5000);
    expect(state.origins).toEqual([]);
  });
});
