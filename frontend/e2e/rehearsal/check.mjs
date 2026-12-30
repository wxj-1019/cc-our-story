import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const restored = process.argv.includes("--restored");
const baseURL = "http://127.0.0.1:3103";
const sourceURL = "http://127.0.0.1:3100";
const publicOrigin = "https://love.example.test";
const accounts = JSON.parse(
  readFileSync(new URL("../accounts.json", import.meta.url), "utf8"),
);
const sandbox = path.join(process.cwd(), ".e2e");
const browser = await chromium.launch({ channel: "msedge" });

async function signIn(page) {
  const me = await (await page.request.get("/api/v1/me")).json();
  const response = await page.request.post("/api/v1/auth/login", {
    headers: { "x-csrf-token": me.csrfToken },
    data: { ...accounts.boy, rememberMe: false, returnUrl: "/" },
  });
  assert.equal(response.status(), 200);
}

try {
  const source = await browser.newContext({ baseURL: sourceURL });
  const sourcePage = await source.newPage();
  await signIn(sourcePage);
  const cookies = await source.cookies();

  const context = await browser.newContext({ baseURL });
  if (!restored) await context.addCookies(cookies);
  const page = await context.newPage();
  // 源环境可能已重启并换过密钥；恢复后的登录态由同目录的 Cookie 持久化检查另行验证。
  if (restored) await signIn(page);
  const me = await (await page.request.get("/api/v1/me")).json();
  assert.equal(
    me.authenticated,
    true,
    "复制/恢复后的 Data Protection 密钥应让原登录 Cookie 继续有效",
  );

  const response = await page.goto("/");
  assert.equal(response?.status(), 200);
  assert.match(await page.locator("main").innerText(), /海边的下午/);
  const canonical = await page
    .locator('link[rel="canonical"]')
    .getAttribute("href");
  assert.equal(new URL(canonical, publicOrigin).origin, publicOrigin);
  const robots = await (await page.request.get("/robots.txt")).text();
  assert.match(robots, new RegExp(`Sitemap: ${publicOrigin}/sitemap\\.xml`));

  const titlePath = path.join(sandbox, "rehearsal-title.txt");
  if (!restored) {
    const title = `副本写入 ${Date.now().toString(36)}`;
    const bootstrap = await (await page.request.get("/api/v1/me")).json();
    const created = await page.request.post("/api/v1/admin/moments", {
      headers: { "x-csrf-token": bootstrap.csrfToken },
      data: {
        title,
        content: "只写入演练副本，不写源环境。",
        password: null,
        clearPassword: false,
        status: "published",
        allowComment: true,
        coverUrl: null,
        mood: null,
        location: null,
      },
    });
    assert.equal(created.status(), 201);
    writeFileSync(titlePath, title);
    assert.match(
      await (await page.request.get("/api/v1/moments")).text(),
      new RegExp(title),
    );
    assert.doesNotMatch(
      await (await sourcePage.request.get("/api/v1/moments")).text(),
      new RegExp(title),
    );

    const backup = await page.request.post("/api/v1/admin/backup/download", {
      headers: { "x-csrf-token": bootstrap.csrfToken },
      data: {},
    });
    assert.equal(backup.status(), 200);
    const bytes = await backup.body();
    assert.equal(bytes.subarray(0, 2).toString(), "PK");
    writeFileSync(path.join(sandbox, "rehearsal-backup.zip"), bytes);
  } else {
    const title = readFileSync(titlePath, "utf8");
    assert.match(
      await (await page.request.get("/api/v1/moments")).text(),
      new RegExp(title),
    );
    assert.doesNotMatch(
      await (await sourcePage.request.get("/api/v1/moments")).text(),
      new RegExp(title),
    );
  }

  await page.goto("/moments/seaside-afternoon");
  const image = page.locator("main img").first();
  await image.scrollIntoViewIfNeeded();
  await expectImage(image);
  console.log(
    restored
      ? "恢复后的内容、图片、公开源和登录状态均通过"
      : "数据副本、公开源、登录状态、写入隔离和完整备份均通过",
  );

  await context.close();
  await source.close();
} finally {
  await browser.close();
}

async function expectImage(locator) {
  const started = Date.now();
  while (Date.now() - started < 30_000) {
    if (
      await locator.evaluate(
        (image) => image.complete && image.naturalWidth > 0,
      )
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("演练环境中的图片没有加载出来");
}
