import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const save = process.argv.includes("--save");
const baseURL = "http://127.0.0.1:3103";
const accounts = JSON.parse(
  readFileSync(new URL("../accounts.json", import.meta.url), "utf8"),
);
const file = new URL("../../.e2e/rehearsal-cookies.json", import.meta.url);
const browser = await chromium.launch({ channel: "msedge" });
try {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  if (save) {
    const me = await (await page.request.get("/api/v1/me")).json();
    const login = await page.request.post("/api/v1/auth/login", {
      headers: { "x-csrf-token": me.csrfToken },
      data: { ...accounts.boy, rememberMe: false, returnUrl: "/" },
    });
    assert.equal(login.status(), 200);
    writeFileSync(file, JSON.stringify(await context.cookies()));
    console.log("已保存恢复环境登录 Cookie");
  } else {
    await context.addCookies(JSON.parse(readFileSync(file, "utf8")));
    const me = await (await page.request.get("/api/v1/me")).json();
    assert.equal(
      me.authenticated,
      true,
      "恢复环境重启后，保存的登录 Cookie 仍应有效",
    );
    console.log("恢复环境重启后的登录 Cookie 验证通过");
  }
  await context.close();
} finally {
  await browser.close();
}
