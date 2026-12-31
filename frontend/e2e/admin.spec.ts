import path from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  accounts,
  createMoment,
  dismissToasts,
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  expectWallKeepsRatios,
  measureWall,
  publicTitle,
  removeTrackedMoments,
  signIn,
  trackMoment,
} from "./helpers";

const listPath = "/admin/moments";
const editPath = "/admin/moments/edit";
const draftTitle = "跨年夜的烟花";

// 上传用站点自己的图标：一张真实的 PNG，不用另外造图片。
const icon = path.join(
  __dirname,
  "..",
  "..",
  "src",
  "OurStory.Web",
  "wwwroot",
  "assets",
  "icons",
  "icon-192.png",
);

/** 每个用例自己的标题，免得并行跑的时候撞名。 */
const unique = (prefix: string) => `${prefix} ${Date.now().toString(36)}`;

const listHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "点点滴滴" });

const rowOf = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ hasText: title });

async function openEditor(page: Page, id: number) {
  await page.goto(`${editPath}/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "编辑这篇记录",
  );
  // 等脚本接上（标题栏的「查看」和保存按钮都在同一个组件里，出现就说明接上了）。
  await expect(
    page.getByRole("button", { name: "保存", exact: true }),
  ).toBeEnabled();
}

/** 高并发时 controlled textarea 的单次 fill 可能和旧状态交错；按真实逐字输入验证替换结果。 */
async function replaceBody(page: Page, value: string) {
  const body = page.getByLabel("正文", { exact: true });
  await body.fill("");
  // 受控编辑器的 React 提交可能晚于 DOM fill；等旧正文真正清空再输入，避免新内容接到旧文后面。
  await expect(body).toHaveValue("");
  await body.pressSequentially(value);
  await expect(body).toHaveValue(value);
}

test.describe("后台记录", () => {
  // 这些用例都会往沙箱里写记录，跑完各自清掉自己建的那几篇（见 helpers.ts 里的 removeTrackedMoments）。
  test.afterEach(async ({ baseURL }) => {
    await removeTrackedMoments(baseURL as string);
  });

  test("没登录直接打开后台：先去登录，登录后回到原来那一页", async ({
    page,
  }) => {
    await page.goto(listPath);
    await page.waitForURL(/\/login\?returnUrl=/);
    expect(new URL(page.url()).searchParams.get("returnUrl")).toBe(listPath);

    await page.getByLabel("登录名").fill(accounts.boy.userName);
    await page.getByLabel("密码", { exact: true }).fill(accounts.boy.password);
    await page.getByRole("button", { name: "进入后台" }).click();
    await page.waitForURL(listPath);

    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByText(/一共 \d+ 条记录/)).toBeVisible();
  });

  test("新建页没登录也是先去登录，回来还停在新建页", async ({ page }) => {
    await page.goto("/admin/moments/edit");

    await page.waitForURL(/\/login\?returnUrl=/);
    const returnUrl = new URL(page.url()).searchParams.get("returnUrl") ?? "";
    expect(returnUrl.startsWith("/")).toBe(true);
    expect(returnUrl).toBe(`${editPath}`);
  });

  test("前台列表上的「记录这一刻」来到新后台的「写一篇」", async ({ page }) => {
    await signIn(page);
    await page.goto("/moments");

    await page.getByRole("link", { name: "记录这一刻" }).click();
    await page.waitForURL(editPath);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "写一篇新的",
    );
    await expect(
      page.getByRole("button", { name: "保存", exact: true }),
    ).toBeEnabled();
  });

  test("列表：草稿标出来且不给「查看」，已发布的能看、能编辑、能删", async ({
    page,
    consoleErrors,
  }) => {
    await signIn(page);
    await page.goto(listPath);

    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByRole("link", { name: "写一篇" })).toHaveAttribute(
      "href",
      editPath,
    );

    const draft = rowOf(page, draftTitle);
    await expect(draft).toContainText("草稿");
    await expect(draft.getByRole("link", { name: "查看" })).toHaveCount(0);
    await expect(draft.getByRole("link", { name: "编辑" })).toBeVisible();

    const published = rowOf(page, publicTitle);
    await expect(published).toContainText("已发布");
    const view = published.getByRole("link", { name: "查看" });
    await expect(view).toHaveAttribute("href", "/moments/seaside-afternoon");
    await expect(view).toHaveAttribute("target", "_blank");
    await expect(published.getByRole("link", { name: "编辑" })).toHaveAttribute(
      "href",
      /^\/admin\/moments\/edit\/\d+$/,
    );
    await expect(
      published.getByRole("button", { name: `删除 ${publicTitle}` }),
    ).toBeVisible();

    // 上锁的那一篇在列表里标出来。
    const locked = rowOf(page, "写给未来的一封信");
    await expect(locked).toContainText("上锁");

    await expectNoHorizontalOverflow(page, "后台列表");
    await expectNoAxeViolations(page);
    expect(consoleErrors).toEqual([]);
  });

  test("新建：正文、上传图片、预览、上锁发布；访客要输密码才能看", async ({
    page,
    browser,
    consoleErrors,
  }) => {
    const baseURL = test.info().project.use.baseURL as string;
    const title = unique("雪后的早晨");
    const body = "一夜大雪，院子里的树都白了头。";
    const password = "e2e-lock-7788";
    await signIn(page);
    await page.goto(editPath);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "写一篇新的",
    );

    await page.getByLabel("标题", { exact: true }).fill(title);
    const content = page.getByLabel("正文", { exact: true });
    await content.fill(body);

    // 上传：正文的拖放区里那个文件框。
    const uploaded = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/admin/media",
    );
    await page.locator('input[aria-label="file upload"]').setInputFiles(icon);
    expect((await uploaded).status()).toBe(200);
    await expect(
      page.getByRole("status").filter({ hasText: "图片" }),
    ).toHaveText("图片已插入正文。");
    // toHaveValue 是精确比较：正文应当正好是「那段话 + 空一行 + 图片」。
    const written = await content.inputValue();
    const prefix = `${body}\n\n![图片](`;
    expect(
      written.startsWith(prefix) && written.endsWith(")"),
      `正文应当是那段话加上一张图，实际是：${written}`,
    ).toBe(true);
    const imageUrl = written.slice(prefix.length, -1);
    expect(imageUrl).toMatch(/^\/uploads\/\S+$/);

    // 预览第一次失败时原地重试；成功后由服务端渲染，图片换成带尺寸的版本。
    let rejectPreview = true;
    await page.route("**/api/v1/admin/markdown/preview", async (route) => {
      if (!rejectPreview) {
        await route.fallback();
        return;
      }
      rejectPreview = false;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, message: "暂时无法预览。" }),
      });
    });
    await page.getByRole("tab", { name: "预览" }).click();
    const panel = page.getByRole("tabpanel", { name: "预览" });
    await expect(panel.getByRole("alert")).toContainText(
      "预览暂时生成不了，请稍后重试。",
    );
    await panel.getByRole("button", { name: "重试" }).click();
    await expect(panel.locator("p").first()).toHaveText(body);
    await expect(panel.locator("img")).toHaveCount(1);
    await expect(panel.locator("img")).not.toHaveAttribute(
      "src",
      imageUrl as string,
    );
    await page.unroute("**/api/v1/admin/markdown/preview");
    await page.getByRole("tab", { name: "编辑" }).click();

    await page.getByLabel(/^心情/).fill("安静");
    await page.getByLabel(/^地点/).fill("家");
    await page.getByLabel("发生日期").fill("2026-12-25T08:30");
    await page.getByLabel("访问密码", { exact: true }).fill(password);

    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/admin/moments",
    );
    await page.getByRole("button", { name: "发布", exact: true }).click();
    const savedResponse = await saved;
    expect(savedResponse.status()).toBe(201);
    const created = (await savedResponse.json()) as {
      id: number;
      slug: string;
      url: string;
    };
    trackMoment(created.id);

    await page.waitForURL(listPath);
    await expect(page.getByText("已发布。")).toBeVisible();
    const row = rowOf(page, title);
    await expect(row).toContainText("上锁");
    await expect(row).toContainText("已发布");
    await expect(row.getByRole("link", { name: "查看" })).toHaveAttribute(
      "href",
      created.url,
    );

    // 没登录、也没解锁过的访客：看不到正文和图。
    const visitor = await browser.newContext({ baseURL });
    try {
      const guest = await visitor.newPage();
      const response = await guest.goto(created.url);
      expect(response?.status()).toBe(200);
      await expect(guest.getByLabel("密码", { exact: true })).toBeVisible();
      await expect(guest.locator(".article-body")).toHaveCount(0);
      const html = await (await visitor.request.get(created.url)).text();
      expect(html).not.toContain(body);

      // 输对了密码：正文和图都出来。
      await guest.getByLabel("密码", { exact: true }).fill(password);
      await guest.getByRole("button", { name: "解锁" }).click();
      await expect(guest.locator(".article-body")).toContainText(body);
      await expect(guest.locator(".article-body img")).toHaveCount(1);
      await expectEveryImageLoads(guest, { scope: ".article-body img" });
      // 密码本身不出现在页面上。
      expect(await guest.content()).not.toContain(password);
    } finally {
      await visitor.close();
    }

    // 新建成功后浏览器里不留草稿（下次新建不该冒出「恢复」）。
    expect(
      await page.evaluate(() => localStorage.getItem("cc-moment-draft:new")),
    ).toBeNull();
    expect(
      consoleErrors.filter((error) => error.includes("status of 503")),
    ).toHaveLength(1);
    expect(
      consoleErrors.filter((error) => !error.includes("status of 503")),
    ).toEqual([]);
  });

  test("编辑：改标题、去掉密码、存成草稿前台看不到，再发布又能看到", async ({
    page,
    browser,
  }) => {
    const baseURL = test.info().project.use.baseURL as string;
    const original = unique("要改的那一篇");
    await signIn(page);
    const created = await createMoment(page, {
      title: original,
      content: "改之前的正文。",
      password: "e2e-lock-old",
    });
    await openEditor(page, created.id);

    // 已上锁的：不画密码框，只说「已设置」。
    await expect(page.getByText("已设置访问密码")).toBeVisible();
    await expect(page.getByLabel("访问密码", { exact: true })).toHaveCount(0);

    const renamed = `${original}（改）`;
    await page.getByLabel("标题", { exact: true }).fill(renamed);
    await page.getByLabel("正文", { exact: true }).fill("改之后的正文。");
    await page.getByRole("button", { name: "去掉密码" }).click();
    await expect(page.getByText("保存后这篇记录就不再上锁。")).toBeVisible();
    // 单选框本身是视觉隐藏的（读屏用），人点的是它外面那张卡片。
    await page.getByText("只有后台能看到", { exact: true }).click();
    await expect(page.getByRole("radio", { name: /^存为草稿/ })).toBeChecked();

    await page.getByRole("button", { name: "存为草稿", exact: true }).click();
    await page.waitForURL(listPath);
    const row = rowOf(page, renamed);
    await expect(row).toContainText("草稿");
    await expect(row.getByText("上锁")).toHaveCount(0);

    // 草稿对访客不存在。
    const visitor = await browser.newContext({ baseURL });
    try {
      expect((await visitor.request.get(created.url)).status()).toBe(404);
    } finally {
      await visitor.close();
    }

    // 再发布：访客不用密码就能看。
    await row.getByRole("link", { name: "编辑" }).click();
    await openEditor(page, created.id);
    await expect(page.getByLabel("标题", { exact: true })).toHaveValue(renamed);
    await expect(page.getByRole("radio", { name: /^存为草稿/ })).toBeChecked();
    await page.getByText("前台马上能看到", { exact: true }).click();
    await expect(page.getByRole("radio", { name: /^发布/ })).toBeChecked();
    await page.getByRole("button", { name: "保存并发布" }).click();
    await page.waitForURL(listPath);
    await expect(rowOf(page, renamed)).toContainText("已发布");

    const reader = await browser.newContext({ baseURL });
    try {
      const guest = await reader.newPage();
      await guest.goto(created.url);
      await expect(guest.locator(".article-body")).toContainText(
        "改之后的正文。",
      );
      await expect(guest.getByLabel("密码", { exact: true })).toHaveCount(0);
    } finally {
      await reader.close();
    }
  });

  test("删除：先问一句，确认后列表里没了，前台也打不开", async ({ page }) => {
    const title = unique("要删的那一篇");
    await signIn(page);
    const created = await createMoment(page, { title });
    await page.goto(listPath);

    const row = rowOf(page, title);
    await row.getByRole("button", { name: `删除 ${title}` }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName("删除这篇记录？");
    await expect(dialog).toContainText("留言会一并删除");
    // 点了取消：什么都没发生。
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(rowOf(page, title)).toBeVisible();
    expect((await page.request.get(created.url)).status()).toBe(200);

    await rowOf(page, title)
      .getByRole("button", { name: `删除 ${title}` })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "删除", exact: true })
      .click();
    await expect(page.getByText("这条记录已经删掉了。")).toBeVisible();
    await expect(rowOf(page, title)).toHaveCount(0);
    expect((await page.request.get(created.url)).status()).toBe(404);
    await page.goto(`${editPath}/${created.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "这里什么都没有",
    );
  });

  test("离开保护：有改动点了别的链接先问；继续编辑改动还在；刷新也会问", async ({
    page,
  }) => {
    const title = unique("写了没保存的");
    await signIn(page);
    const created = await createMoment(page, { title });
    await openEditor(page, created.id);

    // 没改动：点「全部记录」不问。
    await page.getByRole("link", { name: "全部记录" }).click();
    await page.waitForURL(listPath);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await openEditor(page, created.id);
    const titleInput = page.getByLabel("标题", { exact: true });
    await titleInput.fill(`${title} 改`);
    await page.getByRole("link", { name: "全部记录" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName("更改尚未保存");
    await expect(dialog).toContainText("不会存成记录");
    expect(new URL(page.url()).pathname).toBe(`${editPath}/${created.id}`);

    await dialog.getByRole("button", { name: "继续编辑" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(titleInput).toHaveValue(`${title} 改`);

    // 关标签页或刷新时浏览器会问：这里在页面里派发同一个事件，看它有没有被拦下。
    // （真去触发一次浏览器对话框的测法不稳：刷新刚发起又被打消的那一瞬间读不到稳定的状态。）
    const guardsUnload = () =>
      page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
    expect(await guardsUnload()).toBe(true);

    // 选「离开」：才真的回去。
    await page.getByRole("link", { name: "全部记录" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "不保存并离开" })
      .click();
    await page.waitForURL(listPath);
  });

  test("草稿找回：没保存就走了，回来提示并恢复；密码不在草稿里", async ({
    page,
  }) => {
    const title = unique("回来接着写");
    await signIn(page);
    const created = await createMoment(page, { title });
    await openEditor(page, created.id);

    const body = "写到一半有事走开了，回来还想接着写。";
    await replaceBody(page, body);
    await page
      .getByLabel("访问密码", { exact: true })
      .fill("不该被存下来的密码-31");
    await expect
      .poll(
        () =>
          page.evaluate(
            (key) => localStorage.getItem(key),
            `cc-moment-draft:${created.id}`,
          ),
        { message: "停手一会儿后草稿该存进浏览器" },
      )
      .toContain(body);

    const stored = await page.evaluate(
      (key) => localStorage.getItem(key) ?? "",
      `cc-moment-draft:${created.id}`,
    );
    expect(stored).not.toContain("不该被存下来的密码");

    // 走的时候浏览器问一句，选离开。
    let asked = "";
    page.once("dialog", (prompt) => {
      asked = prompt.type();
      void prompt.accept();
    });
    await page.goto(listPath);
    // 浏览器确实问过（没问的话上面这个处理器根本不会被调用）。
    expect(asked).toBe("beforeunload");

    await openEditor(page, created.id);
    const banner = page.getByRole("status").filter({ hasText: "没保存的内容" });
    await expect(banner).toBeVisible();
    // 回来时正文还是服务端那一份，要点「恢复」才换。
    await expect(page.getByLabel("正文", { exact: true })).toHaveValue(
      "给端到端测试用的一篇。",
    );

    await page.getByRole("button", { name: "恢复" }).click();
    await expect(banner).toHaveCount(0);
    await expect(page.getByLabel("正文", { exact: true })).toHaveValue(body);
    // 密码框是空的：草稿里从来没存过它。
    await expect(page.getByLabel("访问密码", { exact: true })).toHaveValue("");

    // 「不要了」之后不再提示。
    await replaceBody(page, "又改了一点");
    await page.getByRole("button", { name: "保存并发布" }).click();
    await page.waitForURL(listPath);
    expect(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        `cc-moment-draft:${created.id}`,
      ),
    ).toBeNull();
  });

  test("后端按栏目拒绝：提示放在那一栏，内容不丢，改了再存就过", async ({
    page,
  }) => {
    const title = unique("被拒绝的标题");
    await signIn(page);
    const created = await createMoment(page, { title });
    await openEditor(page, created.id);

    await page.getByLabel("标题", { exact: true }).fill(`${title} 改`);
    await page.getByLabel("正文", { exact: true }).fill("这一版要留下来。");

    let rejectOnce = true;
    await page.route("**/api/v1/admin/moments/*", async (route) => {
      if (!rejectOnce || route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      rejectOnce = false;
      await route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          ok: false,
          message: "还有几项没填好。",
          errors: { title: "这个标题已经用过了。" },
        }),
      });
    });

    await page.getByRole("button", { name: "保存并发布" }).click();

    const titleInput = page.getByLabel("标题", { exact: true });
    await expect(page.getByText("这个标题已经用过了。")).toBeVisible();
    await expect(titleInput).toHaveAttribute("aria-invalid", "true");
    await expect(titleInput).toBeFocused();
    await expect(page.getByLabel("正文", { exact: true })).toHaveValue(
      "这一版要留下来。",
    );
    // 各栏都说了，顶部不再重复念一句。
    await expect(page.locator("form [role='alert']")).toHaveCount(0);

    await titleInput.fill(`${title} 改好了`);
    await expect(page.getByText("这个标题已经用过了。")).toHaveCount(0);
    await page.getByRole("button", { name: "保存并发布" }).click();
    await page.waitForURL(listPath);
    await expect(rowOf(page, `${title} 改好了`)).toBeVisible();
  });

  test("登录过期后保存：说一声并给重新登录的入口，内容都还在", async ({
    page,
  }) => {
    const title = unique("登录过期时写的");
    await signIn(page);
    const created = await createMoment(page, { title });
    await openEditor(page, created.id);

    await replaceBody(page, "登录过期前写下的内容。");
    await page.context().clearCookies();
    await page.getByRole("button", { name: "保存并发布" }).click();

    const alert = page.locator("form [role='alert']");
    await expect(alert).toContainText("请先登录后台。");
    await expect(alert.getByRole("link", { name: "重新登录" })).toHaveAttribute(
      "href",
      `/login?returnUrl=${encodeURIComponent(`${editPath}/${created.id}`)}`,
    );
    await expect(page.getByLabel("正文", { exact: true })).toHaveValue(
      "登录过期前写下的内容。",
    );
    await expect(
      page.getByRole("button", { name: "保存并发布" }),
    ).toBeEnabled();
  });

  test("新建时不填标题就保存：本地拦下，不发请求", async ({ page }) => {
    await signIn(page);
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") {
        writes.push(new URL(request.url()).pathname);
      }
    });
    await page.goto(editPath);

    await page.getByLabel("正文", { exact: true }).fill("只有正文没有标题。");
    await page.getByRole("button", { name: "发布", exact: true }).click();

    const title = page.getByLabel("标题", { exact: true });
    await expect(page.getByText("标题不能为空。")).toBeVisible();
    await expect(title).toBeFocused();
    await expect(page.locator("form [role='alert']")).toHaveText(
      "还有几项没填好。",
    );
    expect(writes).toEqual([]);
    await expect(page.getByLabel("正文", { exact: true })).toHaveValue(
      "只有正文没有标题。",
    );
  });

  test("地址乱写：编号不是数字是 404，页码不对当第 1 页", async ({ page }) => {
    await signIn(page);

    await page.goto(`${editPath}/not-a-number`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "这里什么都没有",
    );
    await page.getByRole("link", { name: "回到总览" }).click();
    await page.waitForURL("/admin");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("总览");

    await page.goto(`${listPath}?page=abc`);
    await expect(listHeading(page)).toBeVisible();
    await expect(rowOf(page, publicTitle)).toBeVisible();
  });

  test("窄屏：列表和编辑页都没有横向溢出，保存按钮够大好点", async ({
    page,
  }) => {
    test.skip(
      !test.info().project.name.includes("mobile"),
      "只在触屏那一套里跑",
    );
    const title = unique("窄屏下编辑");
    await signIn(page);
    const created = await createMoment(page, { title });
    await page.goto(listPath);
    await expect(listHeading(page)).toBeVisible();
    await expectNoHorizontalOverflow(page, "窄屏后台列表");

    // 列表里每一行的操作，在触屏上都不小于 44px。（先量列表：下面一打开编辑页，页面上就没有列表了。）
    const row = rowOf(page, publicTitle);
    for (const name of ["查看", "编辑"]) {
      const box = await row.getByRole("link", { name }).boundingBox();
      expect(box?.height ?? 0, `「${name}」的高度`).toBeGreaterThanOrEqual(44);
    }
    expect(
      (
        await row
          .getByRole("button", { name: `删除 ${publicTitle}` })
          .boundingBox()
      )?.height ?? 0,
    ).toBeGreaterThanOrEqual(44);

    await openEditor(page, created.id);
    await expectNoHorizontalOverflow(page, "窄屏编辑页");
    const box = await page
      .getByRole("button", { name: "保存", exact: true })
      .boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

    // 编辑页：页签、选图片、标题框。
    for (const name of ["编辑", "预览"]) {
      const box = await page.getByRole("tab", { name }).boundingBox();
      expect(box?.height ?? 0, `页签「${name}」的高度`).toBeGreaterThanOrEqual(
        44,
      );
    }
    expect(
      (await page.getByRole("button", { name: "选择图片" }).boundingBox())
        ?.height ?? 0,
    ).toBeGreaterThanOrEqual(44);
    expect(
      (await page.getByLabel("标题", { exact: true }).boundingBox())?.height ??
        0,
    ).toBeGreaterThanOrEqual(44);

    // 页签栏横在正文框上面，正文框占满整行（曾经因为一条样式变体没定义，页签跑到了正文左边）。
    const tabBox = await page.getByRole("tab", { name: "编辑" }).boundingBox();
    const textBox = await page.locator("#moment-content").boundingBox();
    expect(
      tabBox && textBox && tabBox.y < textBox.y,
      "页签应当在正文上方",
    ).toBe(true);

    // 侧栏在窄屏收进抽屉，顶栏上有个打开它的按钮。
    await expectNoAxeViolations(page);
  });

  test("保存还没回来又接着写：不跳走，刚写的还在、算未保存，再存一次才存进去", async ({
    page,
  }) => {
    const title = unique("保存时接着写");
    await signIn(page);
    const created = await createMoment(page, { title });
    await openEditor(page, created.id);

    // 让这一次保存慢一点。
    let slow = true;
    await page.route(`**/api/v1/admin/moments/${created.id}`, async (route) => {
      if (slow) {
        slow = false;
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      await route.continue();
    });

    const content = page.getByLabel("正文", { exact: true });
    await content.fill("保存前写好的正文。");
    await page.getByRole("button", { name: "保存并发布" }).click();
    await page.getByRole("button", { name: "正在保存…" }).first().waitFor();
    // 保存还在路上，接着写。
    await content.fill("保存的时候又写的一句。");

    // 保存回来了：人没停手，所以不跳走。
    await page.getByRole("button", { name: "保存并发布" }).waitFor();
    expect(new URL(page.url()).pathname).toBe(`${editPath}/${created.id}`);
    await expect(
      page.getByText("保存的时候你又改了几处，还没存，记得再存一次。"),
    ).toBeVisible();
    // 这一页在服务端换了新的样子，输入框里的内容没受影响。
    await expect(page).toHaveURL(new RegExp(`${editPath}/${created.id}$`));
    await expect(content).toHaveValue("保存的时候又写的一句。");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "编辑这篇记录",
    );

    // 刚写的还没进记录。
    const before = await (await page.request.get(created.url)).text();
    expect(before).toContain("保存前写好的正文。");
    expect(before).not.toContain("保存的时候又写的一句。");

    // 再存一次才存进去。
    await page.getByRole("button", { name: "保存并发布" }).click();
    await page.waitForURL(listPath);
    const after = await (await page.request.get(created.url)).text();
    expect(after).toContain("保存的时候又写的一句。");
  });

  test("新建时保存还没回来又接着写：转到刚建的那一篇，刚写的原样带过去", async ({
    page,
  }) => {
    const title = unique("新建时接着写");
    await signIn(page);
    await page.goto(editPath);
    await page.getByLabel("标题", { exact: true }).fill(title);

    let slow = true;
    await page.route("**/api/v1/admin/moments", async (route) => {
      if (slow && route.request().method() === "POST") {
        slow = false;
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      await route.continue();
    });

    const content = page.getByLabel("正文", { exact: true });
    await content.fill("保存前写好的正文。");
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.getByRole("button", { name: "正在保存…" }).first().waitFor();
    await content.fill("保存的时候又写的一句。");

    // 到了刚建的那一篇的编辑页，刚写的内容已经在表单里，不用再点「恢复」。
    await page.waitForURL(/\/admin\/moments\/edit\/\d+$/);
    const id = Number(new URL(page.url()).pathname.split("/").pop());
    trackMoment(id);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "编辑这篇记录",
    );
    await expect(content).toHaveValue("保存的时候又写的一句。");
    // 是自己刚写的内容，不用再问「要不要恢复」。
    await expect(
      page.getByRole("status").filter({ hasText: "没保存的内容" }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        "cc-moment-draft:new",
      ),
    ).toBeNull();

    // 这一页现在就是在编辑那一篇：再按保存是改它，不会再建一篇。
    await page.getByRole("button", { name: "保存并发布" }).click();
    await page.waitForURL(listPath);
    await expect(rowOf(page, title)).toHaveCount(1);
    const { url } = (await (
      await page.request.get(`/api/v1/admin/moments/${id}`)
    ).json()) as { url: string };
    const saved = await (await page.request.get(url)).text();
    expect(saved).toContain("保存的时候又写的一句。");
  });

  test("按浏览器的后退：拦不住，但刚写的留在了草稿里，回来能恢复", async ({
    page,
  }) => {
    const title = unique("按后退之前写的");
    await signIn(page);
    const created = await createMoment(page, { title });
    await page.goto(listPath);
    // 从列表点进去（站内跳转），这样后退才是拦不住的那一种导航。
    await rowOf(page, title).getByRole("link", { name: "编辑" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "编辑这篇记录",
    );
    await expect(
      page.getByRole("button", { name: "保存", exact: true }),
    ).toBeEnabled();
    // 万一浏览器还是问了一句，替人选「离开」。
    page.on("dialog", (prompt) => void prompt.accept());

    await page
      .getByLabel("正文", { exact: true })
      .fill("按后退之前写下的正文。");
    await page.goBack();
    await page.waitForURL(listPath);

    // 停手的 600 毫秒还没到就走了：靠页面卸载那一刻的保存。
    const stored = await page.evaluate(
      (key) => localStorage.getItem(key),
      `cc-moment-draft:${created.id}`,
    );
    expect(stored).toContain("按后退之前写下的正文。");

    // 回来：提示并恢复。
    await openEditor(page, created.id);
    await page.getByRole("button", { name: "恢复" }).click();
    await expect(page.getByLabel("正文", { exact: true })).toHaveValue(
      "按后退之前写下的正文。",
    );
  });
});

/** 在页面里用画布画一张双色渐变的 PNG，不用另外带图片文件。 */
async function drawPng(page: Page, width: number, height: number, hue: number) {
  const base64 = await page.evaluate(
    async ({ width, height, hue }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("这个浏览器画不了画布");
      const gradient = context.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, `hsl(${hue} 70% 62%)`);
      gradient.addColorStop(1, `hsl(${(hue + 130) % 360} 55% 34%)`);
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((value) => resolve(value ?? new Blob()), "image/png"),
      );
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    },
    { width, height, hue },
  );
  return Buffer.from(base64, "base64");
}

test.describe("照片墙上的新照片", () => {
  test.afterEach(async ({ baseURL }) => {
    await removeTrackedMoments(baseURL as string);
  });

  test("各种长宽比的照片各按自己的比例排在墙上，互不重叠；超过一页时翻页带着筛选条件", async ({
    page,
  }) => {
    // 26 次上传、三次整页加载：机器忙的时候会超过默认的 30 秒
    test.setTimeout(120_000);
    await signIn(page);
    const me: { csrfToken: string } = await (
      await page.request.get("/api/v1/me")
    ).json();

    // 26 张图（照片墙一页 24 张）：竖的、方的、宽的、常见的 4:3 和 2:3，
    // 还有特别长和特别窄的两种，排的时候要夹回 0.6 到 2.2 之间
    const shapes: [number, number][] = [
      [300, 500],
      [500, 500],
      [900, 450],
      [640, 480],
      [800, 1200],
      [1600, 800],
      [1600, 160],
      [160, 1600],
      [1000, 1000],
      [1200, 900],
      // 长宽比刚好比「占 46 行」窄一点点：取整后要多占一行，是各种比例里格子高宽比差得最多的一种
      [1739, 800],
    ];
    const urls: string[] = [];
    for (const [index, shape] of (
      Array.from(
        { length: 26 },
        (_, order) => shapes[order % shapes.length],
      ) as [number, number][]
    ).entries()) {
      const buffer = await drawPng(page, shape[0], shape[1], index * 37);
      const response = await page.request.post("/api/v1/admin/media", {
        headers: { "x-csrf-token": me.csrfToken },
        multipart: {
          file: {
            name: `wall-${index}.png`,
            mimeType: "image/png",
            buffer,
          },
        },
      });
      expect(response.status(), `上传第 ${index + 1} 张`).toBe(200);
      const uploaded: { url: string } = await response.json();
      urls.push(uploaded.url);
    }

    // 一篇记录：第一张做封面，其余 25 张在正文里。心情是这个用例独有的，筛选时只筛得出它。
    const mood = unique("墙上的心情");
    const created = await createMoment(page, {
      title: unique("照片墙上的各种形状"),
      content: urls
        .slice(1)
        .map((url) => `![墙上的一张](${url})`)
        .join("\n\n"),
      coverUrl: urls[0],
      mood,
    });

    await page.goto(`/album?mood=${encodeURIComponent(mood)}`);
    await expect(page.getByText("这个筛选下有 26 张")).toBeVisible();

    const pagination = page.getByRole("navigation", { name: "翻页" });
    const next = pagination.getByRole("link", { name: "下一页" });
    // 心情里的空格在地址里写成加号（URLSearchParams 的写法）
    await expect(next).toHaveAttribute(
      "href",
      `/album?${new URLSearchParams({ mood, page: "2" })}`,
    );

    const first = await measureWall(page);
    expect(first).toHaveLength(24);
    expectWallKeepsRatios(first);

    await next.click();
    await expect(page).toHaveURL(/&page=2$/);
    await expect(page.getByLabel("心情", { exact: true })).toHaveValue(mood);
    const second = await measureWall(page);
    expect(second).toHaveLength(2);
    expectWallKeepsRatios(second);

    // 两页合起来正好是这一篇记录的 26 张照片
    expect(
      [...first, ...second].map(
        (tile) => new URL(tile.href ?? "", "https://story.test").pathname,
      ),
    ).toEqual(Array.from({ length: 26 }, () => created.url));

    // 第二页的照片进入故事再回来，筛选、页码和具体照片焦点都不能丢。
    const photo = page.locator(".album-grid > li > a").first();
    const photoId = await photo.getAttribute("id");
    await photo.click();
    const viewer = page.getByRole("dialog", { name: "查看图片" });
    await expect(viewer).toBeVisible();
    await viewer.locator(`a.album-story-link[href*="${photoId}"]`).click();
    await page.waitForURL(/\/moments\//);
    const backToWall = page.getByRole("link", { name: "返回照片墙" });
    await expect(backToWall).toHaveAttribute(
      "href",
      `/album?${new URLSearchParams({ mood, page: "2" })}#${photoId}`,
    );
    await backToWall.click();
    await page.waitForURL(/\/album\?.*page=2#album-photo-/);
    await expect(page.getByLabel("心情", { exact: true })).toHaveValue(mood);
    await expect(photo).toBeFocused();

    await pagination.getByRole("link", { name: "上一页" }).click();
    // 回到第 1 页：地址里就不用带页码了，筛选条件还在
    await expect(page).toHaveURL(`/album?${new URLSearchParams({ mood })}`);
    await expect(page.getByLabel("心情", { exact: true })).toHaveValue(mood);
    expect(await measureWall(page)).toHaveLength(24);
  });
});

type OnThisDayItem = { title: string; yearsAgo: number; url: string };

/**
 * 更早几年里的同一天。「今天」按站点时区算，所以日期取接口给的；
 * 2 月 29 日在去年不存在的话再往前找闰年。
 */
function sameDayInEarlierYear(today: string): {
  date: string;
  yearsAgo: number;
} {
  const [year, month, day] = today.split("-").map(Number);
  for (const yearsAgo of [1, 2, 3, 4]) {
    const date = `${year - yearsAgo}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const parsed = new Date(`${date}T00:00:00Z`);
    if (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().startsWith(date)
    ) {
      return { date, yearsAgo };
    }
  }
  throw new Error(`算不出 ${today} 在更早几年里的同一天`);
}

test.describe("那年今日", () => {
  test.afterEach(async ({ baseURL }) => {
    await removeTrackedMoments(baseURL as string);
  });

  test("上锁的记录不进访客的那年今日；登录成员和输对密码解锁过的访客看得到", async ({
    page,
    browser,
  }) => {
    const baseURL = test.info().project.use.baseURL as string;
    const me: { today: string } = await (
      await page.request.get("/api/v1/me")
    ).json();
    const earlier = sameDayInEarlierYear(me.today);
    const title = unique("那年今日的上锁记录");
    const body = "这段正文只给输对密码的人看，不该出现在访客的那年今日里。";
    const password = "e2e-lock-on-this-day";

    await signIn(page);
    const created = await createMoment(page, {
      title,
      content: body,
      password,
      momentDate: `${earlier.date}T09:00`,
    });

    const onThisDay = async (request: APIRequestContext) => {
      const response = await request.get("/api/v1/home");
      expect(response.status()).toBe(200);
      return ((await response.json()) as { onThisDay: OnThisDayItem[] })
        .onThisDay;
    };
    const titles = (items: OnThisDayItem[]) => items.map((item) => item.title);

    // 登录成员：那年今日里有它，是几年前的那一天，链到这一篇
    expect(
      (await onThisDay(page.request)).find((item) => item.title === title),
      "登录成员的那年今日里应当有这一篇",
    ).toMatchObject({ yearsAgo: earlier.yearsAgo, url: created.url });

    // 没登录、也没解锁过的访客：接口、页面、数据流里都没有这一篇
    const visitor = await browser.newContext({ baseURL });
    try {
      const guestItems = await onThisDay(visitor.request);
      // 正向对照：访客的那年今日不是空的（演示内容里有去年的今天和前年的今天）
      expect(guestItems.length).toBeGreaterThan(0);
      expect(titles(guestItems)).not.toContain(title);
      for (const [name, text] of [
        ["首页 HTML", await (await visitor.request.get("/")).text()],
        [
          "首页数据流",
          await (
            await visitor.request.get("/", { headers: { RSC: "1" } })
          ).text(),
        ],
      ] as [string, string][]) {
        expect(text, `${name} 里不该有上锁记录的正文`).not.toContain(body);
        expect(text, `${name} 里不该链到上锁的记录`).not.toContain(created.url);
      }

      // 输对了密码：那年今日里就有了
      const csrf = (await (await visitor.request.get("/api/v1/me")).json()) as {
        csrfToken: string;
      };
      const unlocked = await visitor.request.post(
        `/api/v1/moments/${created.slug}/unlock`,
        {
          headers: { "x-csrf-token": csrf.csrfToken },
          data: { protectPassword: password },
        },
      );
      expect(unlocked.status()).toBe(200);
      expect(titles(await onThisDay(visitor.request))).toContain(title);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("阶段 6.4 纪念日后台", () => {
  test("公历纪念日从添加、编辑、访客查看到确认删除", async ({
    page,
    browser,
    consoleErrors,
  }) => {
    test.setTimeout(180_000);
    const baseURL = test.info().project.use.baseURL as string;
    const title = unique("6.4 公历纪念日");
    const renamed = `${title}（已编辑）`;
    const note = "这是阶段 6.4 新建纪念日的故事。";
    const editedNote = "这是阶段 6.4 编辑后、应该公开可见的新故事。";

    await signIn(page);
    const me = (await (await page.request.get("/api/v1/me")).json()) as {
      today: string;
    };
    await page.goto("/admin/anniversaries");
    await page.getByRole("link", { name: "写一个日子" }).click();
    await expect(page).toHaveURL("/admin/anniversaries/edit");
    await expect(
      page.getByRole("heading", { level: 1, name: "写一个日子" }),
    ).toBeVisible();

    await page.getByLabel("名称", { exact: true }).fill(title);
    await page
      .getByRole("textbox", { name: "这一天的故事", exact: true })
      .fill(note);
    await page.getByRole("radio", { name: "公历", exact: true }).check();
    await page.getByLabel("日期", { exact: true }).fill(me.today);
    await page.getByLabel("私密（只给两个人看）", { exact: true }).uncheck();
    await page.getByRole("button", { name: "创建这个日子" }).click();

    await page.waitForURL("/admin/anniversaries");
    await expect(page.getByText("纪念日已创建。")).toBeVisible();
    const row = page.getByRole("listitem").filter({
      has: page.getByRole("link", { name: title, exact: true }),
    });
    await expect(row).toBeVisible();
    await expect(row.locator("time")).toHaveAttribute("datetime", me.today);
    await expect(row).toContainText("公历");
    await expect(row.getByText("私密", { exact: true })).toHaveCount(0);
    const detailPath =
      (await row
        .getByRole("link", { name: "查看", exact: true })
        .getAttribute("href")) ?? "";
    expect(detailPath).toMatch(/^\/anniversaries\/\d+$/);
    await expectNoHorizontalOverflow(page, "阶段 6.4 纪念日列表");
    await expect(page).toHaveTitle(/纪念日管理/);
    await expectNoAxeViolations(page);

    const visitor = await browser.newContext({ baseURL });
    try {
      const guest = await visitor.newPage();
      await guest.goto("/anniversaries");
      await expect(
        guest.getByRole("link", { name: title, exact: true }).first(),
      ).toBeVisible();
      await guest.goto(detailPath);
      await expect(
        guest.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      await expect(guest.locator(".article-body")).toContainText(note);
      await expect(
        guest.locator("article header").getByText("私密", { exact: true }),
      ).toHaveCount(0);
      await expectNoHorizontalOverflow(guest, "阶段 6.4 纪念日访客详情");

      await row.getByRole("link", { name: "编辑", exact: true }).click();
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: `编辑「${title}」`,
        }),
      ).toBeVisible();
      await expect(page.getByLabel("名称", { exact: true })).toHaveValue(title);
      await expect(
        page.getByRole("radio", { name: "公历", exact: true }),
      ).toBeChecked();
      await expect(page.getByLabel("日期", { exact: true })).toHaveValue(
        me.today,
      );
      await expect(
        page.getByLabel("私密（只给两个人看）", { exact: true }),
      ).not.toBeChecked();
      await page.getByLabel("名称", { exact: true }).fill(renamed);
      await page
        .getByRole("textbox", { name: "这一天的故事", exact: true })
        .fill(editedNote);
      await page.getByRole("button", { name: "保存这个日子" }).click();

      await page.waitForURL("/admin/anniversaries");
      await expect(page.getByText("纪念日已更新。")).toBeVisible();
      const editedRow = page.getByRole("listitem").filter({
        has: page.getByRole("link", { name: renamed, exact: true }),
      });
      await expect(editedRow).toBeVisible();
      await expect(
        page.getByRole("link", { name: title, exact: true }),
      ).toHaveCount(0);

      await guest.goto(detailPath);
      await expect(
        guest.getByRole("heading", { level: 1, name: renamed }),
      ).toBeVisible();
      await expect(guest.locator(".article-body")).toContainText(editedNote);
      await expect(
        guest.getByRole("heading", { name: title, exact: true }),
      ).toHaveCount(0);

      await editedRow
        .getByRole("button", { name: "删除", exact: true })
        .click();
      const dialog = page.getByRole("dialog", { name: "删除纪念日" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("删除后无法恢复");
      await expect(dialog).toContainText(renamed);
      await expectNoHorizontalOverflow(page, "阶段 6.4 删除纪念日确认框");
      await dialog.getByRole("button", { name: "删除", exact: true }).click();

      await expect(page.getByText("这个纪念日已经删掉了。")).toBeVisible();
      await expect(editedRow).toHaveCount(0);
      expect((await guest.request.get(detailPath)).status()).toBe(404);
      await guest.goto("/anniversaries");
      await expect(
        guest.getByRole("link", { name: renamed, exact: true }),
      ).toHaveCount(0);
      expect(consoleErrors).toEqual([]);
    } finally {
      await visitor.close();
    }
  });
});

test.describe("阶段 6.4 氛围组后台", () => {
  test("测试角色保留不回显的 Key，编辑非密字段后确认删除", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    const name = unique("6.4 测试朋友");
    const apiKey = `sk-stage-6-4-test-only-${Date.now().toString(36)}`;
    const prompt = "只用于阶段 6.4 的测试人设，不会参与留言。";
    const model = "stage-6-4-test-model";
    const editedModel = "stage-6-4-edited-model";
    const savedLabel = "API Key（已存一份，留空表示不变）";

    await signIn(page);
    await page.goto("/admin/atmosphere");
    await page.getByRole("link", { name: "添加角色" }).click();
    await expect(page).toHaveURL("/admin/atmosphere/edit");
    await expect(
      page.getByRole("heading", { level: 1, name: "添加角色" }),
    ).toBeVisible();

    await page.getByLabel("名字", { exact: true }).fill(name);
    await page
      .getByLabel("人设（写给模型看的角色说明）", { exact: true })
      .fill(prompt);
    // 保持角色停用，也不点「试写一次」，整个流程不会发起模型调用。
    await page.getByLabel("启用这个角色", { exact: true }).uncheck();
    await page
      .getByLabel("服务地址", { exact: true })
      .fill("https://example.invalid");
    await page.getByLabel("模型名称", { exact: true }).fill(model);
    await page.getByLabel("API Key", { exact: true }).fill(apiKey);
    const createdResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/admin/atmosphere/members",
    );
    await page.getByRole("button", { name: "添加角色", exact: true }).click();
    const created = await createdResponse;
    expect(created.ok()).toBe(true);
    const saved = (await created.json()) as { id: string };
    await page.waitForURL(
      `/admin/atmosphere/edit?id=${encodeURIComponent(saved.id)}`,
    );

    await expect(
      page.getByRole("heading", { level: 1, name: `编辑「${name}」` }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", {
        name: "人设（写给模型看的角色说明）",
        exact: true,
      }),
    ).toHaveValue(prompt);
    await expect(page.getByText("角色已经添加。")).toBeVisible();

    // 回到清单再从清单进入编辑页，检查已有角色的 Key 不会被服务端回显。
    await page.goto("/admin/atmosphere");
    const card = page.getByRole("listitem").filter({
      has: page.getByRole("heading", { level: 3, name, exact: true }),
    });
    await expect(card).toBeVisible();
    await expect(card).toContainText(model);
    await expect(card).toContainText("已停用");
    await expect(card).toContainText("已存 API Key");
    expect(await page.content()).not.toContain(apiKey);
    await expectNoHorizontalOverflow(page, "阶段 6.4 氛围组列表");
    await expectNoAxeViolations(page);

    await card.getByRole("link", { name: "编辑", exact: true }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: `编辑「${name}」` }),
    ).toBeVisible();
    const keyInput = page.getByLabel(savedLabel, { exact: true });
    await expect(keyInput).toHaveValue("");
    expect(await page.content()).not.toContain(apiKey);
    await page.getByLabel("模型名称", { exact: true }).fill(editedModel);
    await expect(keyInput).toHaveValue("");
    const updatedResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/admin/atmosphere/members",
    );
    await page.getByRole("button", { name: "保存角色", exact: true }).click();
    expect((await updatedResponse).ok()).toBe(true);
    await expect(
      page.getByRole("button", { name: "保存角色", exact: true }),
    ).toBeEnabled();
    await expect(page.getByText("角色已经保存。")).toBeVisible();

    await page.goto("/admin/atmosphere");
    await expect(card).toContainText(editedModel);
    await expect(card).not.toContainText(model);
    await expect(card).toContainText("已存 API Key");
    expect(await page.content()).not.toContain(apiKey);

    // 再进编辑页：Key 仍是只写不读，空白保存后也没有把旧 Key 清掉。
    await card.getByRole("link", { name: "编辑", exact: true }).click();
    await expect(page.getByLabel(savedLabel, { exact: true })).toHaveValue("");
    expect(await page.content()).not.toContain(apiKey);
    await page.goto("/admin/atmosphere");

    await card.getByRole("button", { name: "删除", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "删除角色" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`确定删除「${name}」`);
    await dialog.getByRole("button", { name: "删除", exact: true }).click();
    await expect(card).toHaveCount(0);
    expect(await page.content()).not.toContain(apiKey);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("阶段 6.4 图片后台", () => {
  test("上传现有 PNG、窄屏检查后确认删除且原地址失效", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await signIn(page);
    await page.goto("/admin/media");
    await expect(
      page.getByRole("heading", { level: 1, name: "图片库" }),
    ).toBeVisible();

    const { readFile } = await import("node:fs/promises");
    const uploadName = `stage-6-4-${Date.now().toString(36)}.png`;
    const uploadedResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/admin/media",
    );
    // 新前台的图片库选完文件就逐张上传，不需要再点一个提交按钮。
    await page.getByLabel("选几张图传上去", { exact: true }).setInputFiles({
      name: uploadName,
      mimeType: "image/png",
      buffer: await readFile(icon),
    });
    const response = await uploadedResponse;
    expect(response.ok()).toBe(true);
    const uploaded = (await response.json()) as {
      ok: boolean;
      url?: string;
    };
    expect(uploaded.ok).toBe(true);
    const uploadedUrl = uploaded.url ?? "";
    expect(uploadedUrl).toMatch(/^\/uploads\/.+\.png$/);
    const storedName = uploadedUrl.split("/").pop() ?? "";

    const card = page.getByRole("listitem").filter({
      has: page.getByRole("img", { name: storedName, exact: true }),
    });
    await expect(card).toBeVisible();
    await expect(card.getByRole("link", { name: "原图" })).toHaveAttribute(
      "href",
      uploadedUrl,
    );
    await card.scrollIntoViewIfNeeded();
    await expect
      .poll(
        () =>
          card
            .locator("img")
            .evaluate((image) => (image as HTMLImageElement).naturalWidth),
        // 整页几十张图同时生成派生图时，5 秒的默认等待会把正常请求掐掉。
        { timeout: 30_000 },
      )
      .toBeGreaterThan(0);

    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    const copy = card.getByRole("button", { name: "复制地址" });
    await copy.click();
    await expect(card.getByText("地址已复制。")).toBeVisible();
    await expect(copy).toBeFocused();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      uploadedUrl,
    );

    // 桌面项目里也检查一次窄屏布局；定位不依赖侧栏是否展开。
    await page.setViewportSize({ width: 390, height: 844 });
    // 上传提示可能已经自动消失；有就关掉，再检查稳定的图片库本身。
    await dismissToasts(page);
    await expectNoHorizontalOverflow(page, "阶段 6.4 窄屏图片库");
    await expectNoAxeViolations(page);
    await page.setViewportSize({ width: 320, height: 568 });
    await expectNoHorizontalOverflow(page, "阶段 6.4 超窄屏图片库");
    await expect(card.getByRole("button", { name: "复制地址" })).toBeVisible();

    await card.getByRole("button", { name: "删除", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "删除图片" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("删除后无法恢复");
    await expectNoHorizontalOverflow(page, "阶段 6.4 删除图片确认框");
    await dialog.getByRole("button", { name: "删除", exact: true }).click();

    await expect(
      page.getByText("图片已删除，相关缓存也已清理。"),
    ).toBeVisible();
    await expect(card).toHaveCount(0);
    expect((await page.request.get(uploadedUrl)).status()).toBe(404);
    expect(consoleErrors).toEqual([]);
  });
});
