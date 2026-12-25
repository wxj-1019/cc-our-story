import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  createMoment,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  removeTrackedMoments,
  signIn,
} from "./helpers";

// 演示内容里谁都能看、也开着留言的一篇。
const openPath = "/moments/seaside-afternoon";

const unique = (prefix: string) => `${prefix} ${Date.now().toString(36)}`;

const commentBox = (page: Page) => page.locator("#comment-text");
const form = (page: Page) =>
  page.locator("form[data-js-only]").filter({ hasText: "留下这句话" });

/** 用访客的身份直接走接口留一条言（要先从 /api/v1/me 拿防伪令牌）。 */
async function commentByApi(
  page: Page,
  slug: string,
  comment: { text: string; author?: string; mail?: string; replyTo?: number },
) {
  const me = await (await page.request.get("/api/v1/me")).json();
  const response = await page.request.post(`/api/v1/moments/${slug}/comments`, {
    headers: { "x-csrf-token": me.csrfToken },
    data: {
      replyTo: comment.replyTo ?? 0,
      author: comment.author ?? "路过的鸟",
      mail: comment.mail ?? "bird@example.com",
      url: null,
      text: comment.text,
    },
  });
  expect(response.status(), "接口留言应当成功").toBe(201);
  return (await response.json()) as { id: number; url: string };
}

test.describe("留言", () => {
  // 有一条用例会新建一篇记录，跑完清掉（见 helpers.ts 里的 removeTrackedMoments）。
  test.afterEach(async ({ baseURL }) => {
    await removeTrackedMoments(baseURL as string);
  });

  test("访客留言：发表后出现在列表里，刷新还在；没有控制台报错", async ({
    page,
    consoleErrors,
  }) => {
    const text = unique("第一次在这里留言，");
    await page.goto(openPath);

    await page.locator("#comment-author").fill("路过的猫");
    await page.locator("#comment-mail").fill("cat@example.com");
    await commentBox(page).fill(text);
    const posted = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/comments"),
    );
    await form(page).getByRole("button", { name: "留下这句话" }).click();
    expect((await posted).status()).toBe(201);

    await expect(page.getByText("留言已发表")).toBeVisible();
    const item = page.locator("li", { hasText: text });
    await expect(item).toContainText("路过的猫");
    // 发表完焦点落在那条新留言上，输入框清空。
    await expect(item).toBeFocused();
    await expect(commentBox(page)).toHaveValue("");

    await page.reload();
    await expect(page.locator("li", { hasText: text })).toContainText(
      "路过的猫",
    );
    // 邮箱不公开。
    expect(await page.content()).not.toContain("cat@example.com");

    await expectNoAxeViolations(page);
    expect(consoleErrors).toEqual([]);
  });

  test("什么都没写就发表：本地拦下，不发请求", async ({ page }) => {
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") {
        writes.push(new URL(request.url()).pathname);
      }
    });
    await page.goto(openPath);
    // 正文显示出来以后页面会报一次「看过了」；那是读的时候的事，不算留言的写请求。
    await expect
      .poll(() => writes.some((path) => path.endsWith("/view")))
      .toBe(true);
    writes.length = 0;

    await form(page).getByRole("button", { name: "留下这句话" }).click();

    const alert = page.locator("#comment-failure");
    await expect(alert).toContainText("留言内容不能为空。");
    await expect(commentBox(page)).toBeFocused();
    // 等脚本该发的请求都发完再确认没有发过写请求。
    await page.waitForTimeout(800);
    expect(writes).toEqual([]);
  });

  test("后端出错：提示一声，内容还在，再发一次就成", async ({ page }) => {
    const text = unique("发第二次才发出去的，");
    await page.goto(openPath);
    await page.locator("#comment-author").fill("路过的猫");
    await commentBox(page).fill(text);

    let failOnce = true;
    await page.route("**/comments", async (route) => {
      if (!failOnce || route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      failOnce = false;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          ok: false,
          message: "服务暂时没有响应，请稍后重试。",
        }),
      });
    });

    await form(page).getByRole("button", { name: "留下这句话" }).click();

    const alert = page.locator("#comment-failure");
    await expect(alert).toContainText("服务暂时没有响应，请稍后重试。");
    await expect(alert).toContainText("内容还在");
    await expect(commentBox(page)).toHaveValue(text);
    await expect(page.locator("li", { hasText: text })).toHaveCount(0);

    await form(page).getByRole("button", { name: "留下这句话" }).click();
    await expect(page.locator("li", { hasText: text })).toContainText(
      "路过的猫",
    );
    await expect(alert).toHaveCount(0);
  });

  test("回复某一条：带着回复对象，发表后挂在那一条下面", async ({ page }) => {
    const parentText = unique("被回复的那一条，");
    const parent = await commentByApi(page, "seaside-afternoon", {
      text: parentText,
    });
    await page.goto(openPath);

    const parentItem = page.locator(`#comment-${parent.id}`);
    await parentItem.getByRole("link", { name: "回复 路过的鸟" }).click();
    // 不离开页面，输入框写着回复谁。
    expect(new URL(page.url()).pathname).toBe(openPath);
    await expect(page.locator("#respond")).toContainText("回复 @路过的鸟");
    await expect(commentBox(page)).toBeFocused();

    const replyText = unique("这是回给楼上的一句话，");
    await page.locator("#comment-author").fill("回话的人");
    await commentBox(page).fill(replyText);
    await form(page).getByRole("button", { name: "留下这句话" }).click();

    // 回复嵌在原评论里面，所以按文字找会连原评论一起找到；最里面那条才是回复本身。
    const reply = page.locator("li", { hasText: replyText }).last();
    await expect(reply).toContainText("回话的人");
    // 挂在原评论里面，不是另起一条。
    await expect(
      parentItem.locator("li", { hasText: replyText }),
    ).toBeVisible();
    await expect(page.locator("#respond")).not.toContainText("回复 @");
  });

  test("「取消回复」：回到普通留言，链接里带着回复对象时也进入回复状态", async ({
    page,
  }) => {
    const parent = await commentByApi(page, "seaside-afternoon", {
      text: unique("拿来做回复对象的，"),
    });
    await page.goto(`${openPath}?replyTo=${parent.id}#respond`);

    await expect(page.locator("#respond")).toContainText("回复 @路过的鸟");
    await page.getByRole("button", { name: "取消回复" }).click();
    await expect(page.locator("#respond")).not.toContainText("回复 @");

    // 回复一条不存在的留言：地址里的参数被忽略，不进入回复状态。
    await page.goto(`${openPath}?replyTo=99999999#respond`);
    await expect(page.locator("#respond")).toBeVisible();
    await expect(page.locator("#respond")).not.toContainText("回复 @");
  });

  test("写到一半走开：回来内容还在，能接着写；发表后就清掉", async ({
    page,
  }) => {
    const text = unique("写了没发的，");
    await page.goto(openPath);
    await commentBox(page).fill(text);

    await page.goto("/moments");
    await page.goto(openPath);
    await expect(commentBox(page)).toHaveValue(text);
    await expect(page.getByText("已找回上次没发出去的内容。")).toBeVisible();

    await page.getByRole("button", { name: "清空" }).click();
    await expect(commentBox(page)).toHaveValue("");
    await page.goto("/moments");
    await page.goto(openPath);
    await expect(commentBox(page)).toHaveValue("");
  });

  test("登录后的成员留言：显示身份，不用填称呼", async ({ page }) => {
    const text = unique("登录后留的，");
    await signIn(page);
    await page.goto(openPath);

    await expect(page.locator("#respond")).toContainText("的身份留言");
    await expect(page.locator("#comment-author")).toHaveCount(0);
    await commentBox(page).fill(text);
    await form(page).getByRole("button", { name: "留下这句话" }).click();

    const item = page.locator("li", { hasText: text });
    await expect(item).toBeVisible();
    // 署名是成员自己的名字。
    await expect(item.locator("cite").first()).toHaveText("阿明");
    // 「作者」的意思是「这篇记录是他写的、他本人来回」；这一篇不是他写的，所以不标。
    await expect(item).not.toContainText("作者");
  });

  test("作者本人在自己的记录下回复：标出「作者」", async ({ page }) => {
    const text = unique("作者本人回的，");
    await signIn(page);
    const created = await createMoment(page, {
      title: unique("阿明写的一篇"),
      content: "这一篇是阿明写的。",
    });
    await page.goto(created.url);

    await commentBox(page).fill(text);
    await form(page).getByRole("button", { name: "留下这句话" }).click();

    const item = page.locator("li", { hasText: text });
    await expect(item).toContainText("阿明");
    await expect(item).toContainText("作者");
  });

  test("没有脚本时不显示表单，只有一句提示", async ({ browser }) => {
    const baseURL = test.info().project.use.baseURL as string;
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
    });
    try {
      const page = await context.newPage();
      await page.goto(openPath);
      // 文字选择器会跳过 <noscript> 里的内容，得从元素上读。
      const hint = page.locator("main noscript p");
      await expect(hint).toBeAttached();
      expect(await hint.textContent()).toContain("写留言需要启用 JavaScript。");
      await expect(form(page)).toBeHidden();
      // 已经有的留言照样读得到。
      await expect(page.locator("#respond")).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("窄屏：留言区没有横向溢出，发表按钮够大好点", async ({ page }) => {
    test.skip(
      !test.info().project.name.includes("mobile"),
      "只在触屏那一套里跑",
    );
    await page.goto(openPath);
    await expectNoHorizontalOverflow(page, "窄屏留言区");
    const box = await form(page)
      .getByRole("button", { name: "留下这句话" })
      .boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
});
