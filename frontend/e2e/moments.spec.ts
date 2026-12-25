import { expect, test } from "./fixtures";
import {
  accounts,
  draftBody,
  draftSlug,
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  expectNoPrivateText,
  flatten,
  lockedLetter,
  lockedPassword,
  lockedSlug,
  lockedTitle,
  privateTexts,
  publicTitle,
} from "./helpers";

const list = "/moments";
// 谁都能看的一篇，正文里有一张配图。
const openPath = "/moments/seaside-afternoon";
const lockedPath = `/moments/${lockedSlug}`;
const draftPath = `/moments/${draftSlug}`;

/** 页面上发往后端的写请求（不含取防伪令牌的那一次）。 */
function trackWrites(page: import("@playwright/test").Page) {
  const writes: { path: string; status: number | null }[] = [];
  page.on("response", (response) => {
    const request = response.request();
    if (request.method() === "POST") {
      writes.push({
        path: new URL(request.url()).pathname,
        status: response.status(),
      });
    }
  });
  return writes;
}

const card = (page: import("@playwright/test").Page, title: string) =>
  page.getByRole("link", { name: new RegExp(title) });

test.describe("点点滴滴列表", () => {
  test("匿名访客看到按年份排的时间轴和统计，没有控制台报错", async ({
    page,
    consoleErrors,
  }) => {
    const response = await page.goto(list);
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    await expect(page.getByText("7 个瞬间")).toBeVisible();
    await expect(page.getByText(/相恋第 \d+ 天/)).toBeVisible();

    // 演示数据的日子按「今天」往前推算，日期、第几天、年份分组都会随日子变：从接口读出来再和页面对。
    const moments = JSON.parse(
      await (await page.request.get("/api/v1/moments")).text(),
    ) as { items: { slug: string; momentDate: string; loveDay: number }[] };
    const open = moments.items.find(
      (item) => item.slug === "seaside-afternoon",
    );
    if (!open) throw new Error("演示内容里应当有海边的下午");

    // 记录从新到旧，按年份分组；演示内容跨了三年。
    await expect(page.locator("main h2")).toHaveText([
      ...new Set(moments.items.map((item) => item.momentDate.slice(0, 4))),
    ]);

    const seaside = card(page, publicTitle);
    await expect(seaside).toHaveAttribute("href", openPath);
    await expect(seaside).toContainText(
      open.momentDate.slice(0, 10).replaceAll("-", "."),
    );
    await expect(seaside).toContainText("开心");
    await expect(seaside).toContainText("青岛");
    await expect(seaside).toContainText(`第 ${open.loveDay} 天`);
    await expect(seaside).toContainText("由 小予 记录");
    await expect(seaside).toContainText("查看这段回忆");

    // 上锁的那一篇标出锁定状态，让人知道要密码；草稿对访客不存在。
    const locked = card(page, lockedTitle);
    await expect(locked).toContainText("已上锁");
    await expect(locked).toContainText("输入密码打开");
    await expect(card(page, "跨年夜的烟花")).toHaveCount(0);

    // 没登录就没有写入口，也没有翻页器（演示内容只有一页）。
    await expect(page.getByRole("link", { name: "记录这一刻" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "翻页" })).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  test("页码不是正常的正整数时当第 1 页；翻过了最后一页有说明和回去的链接", async ({
    page,
  }) => {
    await page.goto(`${list}?page=abc`);
    await expect(card(page, publicTitle)).toBeVisible();

    await page.goto(`${list}?page=99`);
    await expect(
      page.getByRole("heading", { level: 2, name: "这一页还没有记录" }),
    ).toBeVisible();
    const back = page.getByRole("link", { name: "回到第一页" });
    await expect(back).toHaveAttribute("href", list);
    await back.click();
    await expect(page).toHaveURL(new RegExp(`${list}$`));
    await expect(card(page, publicTitle)).toBeVisible();
  });

  test("时间轴上的每一张卡片都能打开", async ({ page }) => {
    await page.goto(list);
    const hrefs = await page
      .locator("main ol a[href^='/moments/']")
      .evaluateAll((links) => [
        ...new Set(links.map((link) => link.getAttribute("href") ?? "")),
      ]);
    expect(hrefs.length, "列表里应当有记录").toBeGreaterThanOrEqual(5);

    for (const href of hrefs) {
      const response = await page.request.get(href);
      expect(response.status(), href).toBe(200);
      expect(response.headers()["content-type"], href).toContain("text/html");
    }
  });

  test("访客拿到的页面、数据流和接口里都没有上锁和草稿的正文", async ({
    page,
  }) => {
    await page.goto(lockedPath);
    await page.locator("footer").waitFor();

    // 带 RSC 头的请求会被重定向到带缓存标记的地址，跟随过去拿到的就是数据流。
    for (const [name, path, control] of [
      ["列表 HTML", list, publicTitle],
      ["列表数据流", list, publicTitle],
      ["上锁记录 HTML", lockedPath, lockedTitle],
      ["上锁记录数据流", lockedPath, lockedTitle],
    ] as const) {
      const response = await page.request.get(
        path,
        name.includes("数据流") ? { headers: { RSC: "1" } } : {},
      );
      await expectNoPrivateText(name, await response.text(), control);
    }

    // 接口里的中文可能被转成 \uXXXX，所以按解析后的字符串值查，不按原始文本查。
    for (const [path, control] of [
      ["/api/v1/moments", publicTitle],
      [`/api/v1/moments/${lockedSlug}`, lockedTitle],
    ] as const) {
      const strings = flatten(await (await page.request.get(path)).json());
      expect(
        strings.some((value) => value.includes(control)),
        `${path} 里应当有公开内容`,
      ).toBe(true);
      for (const text of privateTexts) {
        expect(
          strings.filter((value) => value.includes(text)),
          `${path} 里不该有「${text}」`,
        ).toEqual([]);
      }
    }

    const body = JSON.parse(
      await (await page.request.get("/api/v1/moments")).text(),
    ) as {
      items: {
        slug: string;
        isLocked: boolean;
        excerpt: string;
        cover: string;
      }[];
    };
    const locked = body.items.find((item) => item.slug === lockedSlug);
    expect(locked).toMatchObject({
      isLocked: true,
      excerpt: "这段回忆已上锁，输入密码后才能查看",
      cover: "",
    });
    expect(body.items.map((item) => item.slug)).not.toContain(draftSlug);
  });

  test("图片都能加载，没有横向溢出，无障碍检查没有违规项", async ({ page }) => {
    await page.goto(list);
    await expectEveryImageLoads(page, { minimum: 5 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectNoHorizontalOverflow(page, "列表页");
    await expectNoAxeViolations(page);
  });
});

test.describe("记录详情", () => {
  test("公开记录：标题、日期、标签、正文、前后篇；正文显示后记一次浏览", async ({
    page,
    consoleErrors,
  }) => {
    const writes = trackWrites(page);
    const response = await page.goto(openPath);
    expect(response?.status()).toBe(200);

    const title = page.getByRole("heading", { level: 1, name: publicTitle });
    await expect(title).toBeVisible();
    await expect(page.locator("main time").first()).toHaveAttribute(
      "datetime",
      /^\d{4}-\d{2}-\d{2}T/,
    );
    await expect(page.getByText("开心")).toBeVisible();
    await expect(page.getByText("青岛")).toBeVisible();
    await expect(page.getByText(/由 小予 记录/)).toBeVisible();
    await expect(page.getByText("暂无留言")).toBeVisible();

    const body = page.locator(".article-body");
    await expect(body).toContainText("你说海水比去年凉了");
    await expect(body.locator("figure, [data-lightbox]")).toHaveCount(1);

    const nav = page.getByRole("navigation", { name: "更早和更新的记录" });
    const previous = nav.getByRole("link", { name: /更早的一篇/ });
    await expect(previous).toHaveAttribute("href", "/moments/weekend-kitchen");
    await expect(previous).toHaveAttribute("rel", "prev");
    await expect(nav.getByText("已经是最新的记录了")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "返回点点滴滴" }),
    ).toHaveAttribute("href", list);

    // 浏览次数不靠「页面被取了几次」来记：正文显示出来后由页面明确报一次。
    // 这是一次全新的浏览器会话，所以它同时说明了第一次来的访客能通过防伪校验。
    await expect
      .poll(() => writes.map((write) => `${write.path} ${write.status}`), {
        message: "正文显示后应当向后端报一次浏览，并且成功",
      })
      .toEqual([`/api/v1${openPath}/view 200`]);

    // 整页里只有这一篇的内容，没有别的记录的正文。
    const html = await (await page.request.get(openPath)).text();
    await expectNoPrivateText("详情 HTML", html, publicTitle);
    expect(consoleErrors).toEqual([]);
  });

  test("点开正文配图：查看器打开，Esc 关闭后焦点回到那张图", async ({
    page,
  }) => {
    await page.goto(openPath);
    const trigger = page.locator(".article-body [data-lightbox]").first();
    await trigger.scrollIntoViewIfNeeded();
    // 看着就是能点开放大的。
    await expect(trigger).toHaveCSS("cursor", "zoom-in");

    await trigger.click();

    const dialog = page.getByRole("dialog", { name: "查看图片" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "关闭" })).toBeVisible();
    // 查看器里放的是原图，不是页面上那张压缩过的。
    await expect(dialog.locator("img").first()).toHaveAttribute(
      "src",
      /\/uploads\//,
    );
    // 打开期间页面不滚动。
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).overflow))
      .toBe("hidden");

    await page.keyboard.press("Escape");

    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).overflow))
      .toBe("visible");
  });

  test("访客打开上锁的记录：只有标题和密码表单，没有正文，也不记浏览", async ({
    page,
  }) => {
    const writes = trackWrites(page);
    const response = await page.goto(lockedPath);
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: lockedTitle }),
    ).toBeVisible();
    await expect(page.getByText("已上锁")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "这是一段上了锁的回忆" }),
    ).toBeVisible();
    await expect(page.getByLabel("密码", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "解锁" })).toBeVisible();

    await expect(page.locator(".article-body")).toHaveCount(0);
    await expect(page.getByText(lockedLetter)).toHaveCount(0);
    await page.locator("footer").waitFor();
    expect(writes, "上锁的记录不该报浏览").toEqual([]);
  });

  test("输入密码：错了提示并回到输入框，对了正文出现、焦点落在标题上", async ({
    page,
  }) => {
    await page.goto(lockedPath);
    const password = page.getByLabel("密码", { exact: true });

    await password.fill("wrong-password");
    await page.getByRole("button", { name: "解锁" }).click();
    await expect(page.locator("#unlock-failure")).toHaveText(
      "密码不正确，请检查后重新输入。",
    );
    await expect(password).toBeFocused();
    await expect(password).toHaveValue("wrong-password");
    await expect(page.getByRole("button", { name: "解锁" })).toBeEnabled();

    await password.fill(lockedPassword);
    await page.getByRole("button", { name: "解锁" }).click();

    const body = page.locator(".article-body");
    await expect(body).toContainText(lockedLetter);
    await expect(page.getByText("已解锁")).toBeVisible();
    await expect(page.getByLabel("密码", { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 1, name: lockedTitle }),
    ).toBeFocused();
    await page.locator("footer").waitFor();

    // 解锁后这篇就算「看过了」。
    await expect(page.locator(".article-body")).toBeVisible();
  });

  test("解锁状态只记在解锁的那个浏览器里", async ({ browser, page }) => {
    const baseURL = test.info().project.use.baseURL as string;

    await page.goto(lockedPath);
    await page.getByLabel("密码", { exact: true }).fill(lockedPassword);
    await page.getByRole("button", { name: "解锁" }).click();
    await expect(page.locator(".article-body")).toContainText(lockedLetter);

    // 刷新之后不用再输。
    await page.reload();
    await expect(page.locator(".article-body")).toContainText(lockedLetter);

    // 另一个浏览器会话（同一个人换了个窗口，或者换了个人）看到的还是锁着的。
    const other = await browser.newContext({ baseURL });
    try {
      const guest = await other.newPage();
      await guest.goto(lockedPath);
      await expect(guest.getByLabel("密码", { exact: true })).toBeVisible();
      await expect(guest.locator(".article-body")).toHaveCount(0);
      const html = await (await other.request.get(lockedPath)).text();
      await expectNoPrivateText("另一个会话拿到的 HTML", html, lockedTitle);
    } finally {
      await other.close();
    }
  });

  test("草稿和不存在的记录直接访问都是 404", async ({ page }) => {
    for (const path of [draftPath, "/moments/no-such-moment"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
      await expect(page.getByText("这里什么都没有")).toBeVisible();
    }
  });

  test("成员登录后：草稿也在列表里，上锁的不用密码，并且能去写新的", async ({
    page,
  }) => {
    await page.goto(`/login?returnUrl=${encodeURIComponent(list)}`);
    await page.getByLabel("登录名").fill(accounts.boy.userName);
    await page.getByLabel("口令", { exact: true }).fill(accounts.boy.password);
    await page.getByRole("button", { name: "进入后台" }).click();
    await page.waitForURL(list);

    // 7 篇已发布的加 1 篇草稿。
    await expect(page.getByText("8 个瞬间")).toBeVisible();
    await expect(card(page, "跨年夜的烟花")).toHaveAttribute("href", draftPath);
    const write = page.getByRole("link", { name: "记录这一刻" });
    await expect(write).toHaveAttribute("href", "/admin/moments/edit");

    await page.goto(lockedPath);
    await expect(page.locator(".article-body")).toContainText(lockedLetter);
    await expect(page.getByLabel("密码", { exact: true })).toHaveCount(0);

    await page.goto(draftPath);
    await expect(page.locator(".article-body")).toContainText(draftBody);
  });

  test("图片都能加载，没有横向溢出，无障碍检查没有违规项", async ({ page }) => {
    for (const [name, path] of [
      ["公开记录", openPath],
      ["上锁记录", lockedPath],
    ] as const) {
      await page.goto(path);
      await expectEveryImageLoads(page, {
        minimum: name === "公开记录" ? 1 : 0,
      });
      await expectNoHorizontalOverflow(page, name);
      await expectNoAxeViolations(page);
    }
  });
});

test.describe("点点滴滴深色模式", () => {
  test.use({ colorScheme: "dark" });

  test("列表、公开记录、上锁记录都是深色，没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    for (const [name, path] of [
      ["列表", list],
      ["公开记录", openPath],
      ["上锁记录", lockedPath],
    ] as const) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expectNoHorizontalOverflow(page, `${name}（深色）`);
      await expectNoAxeViolations(page);
    }
  });
});
