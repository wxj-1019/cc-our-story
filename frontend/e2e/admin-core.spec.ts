import { expect, test } from "./fixtures";
import {
  createMoment,
  dismissToasts,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  removeTrackedMoments,
  signIn,
} from "./helpers";

const unique = (prefix: string) => `${prefix} ${Date.now().toString(36)}`;

test.describe("账号、留言后台和导出备份", () => {
  test.afterEach(async ({ baseURL }) => {
    await removeTrackedMoments(baseURL as string);
  });

  test("账号页不显示密码；两次新密码不一致和旧密码错误都会留下输入", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/admin/account");

    await expect(
      page.getByRole("heading", { level: 1, name: "账号" }),
    ).toBeVisible();
    const narrow = (page.viewportSize()?.width ?? 1280) < 640;
    const table = page.getByRole("table", { name: "账号列表" });
    const cards = page.getByRole("list", { name: "账号列表" });
    if (narrow) {
      await expect(cards).toBeVisible();
      await expect(table).toBeHidden();
    } else {
      await expect(table).toBeVisible();
      await expect(cards).toBeHidden();
    }
    expect(await page.content()).not.toContain("passwordHash");

    const current = page.getByLabel("当前密码");
    const next = page.getByLabel("新密码（至少 8 位）");
    const confirm = page.getByLabel("再输一次新密码");
    if (narrow) {
      for (const input of [current, next, confirm]) {
        expect(
          await input.evaluate((element) => getComputedStyle(element).fontSize),
        ).toBe("16px");
        expect((await input.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
          44,
        );
      }
    }
    await current.fill("not-the-current-password");
    await next.fill("temporary-password-1");
    await confirm.fill("temporary-password-2");
    await page.getByRole("button", { name: "修改密码" }).click();
    await expect(
      page.locator("form[data-js-only]").getByRole("alert"),
    ).toContainText("两次输入的新密码不一样");
    await expect(next).toHaveValue("temporary-password-1");

    await confirm.fill("temporary-password-1");
    await page.getByRole("button", { name: "修改密码" }).click();
    await expect(
      page.locator("form[data-js-only]").getByRole("alert"),
    ).toContainText("当前密码不对");
    await expect(current).toHaveValue("not-the-current-password");
    await expect(next).toHaveValue("temporary-password-1");

    await expectNoHorizontalOverflow(page, "账号");
    await dismissToasts(page);
    await expectNoAxeViolations(page);
  });

  test("正文宽表在手机上自己横向滚动，整页不横向溢出", async ({ page }) => {
    await signIn(page);
    const created = await createMoment(page, {
      title: unique("宽表阅读"),
      content: [
        "| 日期 | 心情 | 地点 | 天气 | 记录人 | 备注 |",
        "| --- | --- | --- | --- | --- | --- |",
        "| 2026-12-28 | 开心 | 青岛 | 晴朗 | 阿明 | 一起走了很远的路 |",
      ].join("\n"),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(created.url);

    const table = page.locator(".article-body table");
    await expect(table).toBeVisible();
    const metrics = await table.evaluate((element) => ({
      display: getComputedStyle(element).display,
      overflowX: getComputedStyle(element).overflowX,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(metrics.display).toBe("block");
    expect(metrics.overflowX).toBe("auto");
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
    expect(
      await table.evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
        return element.scrollLeft;
      }),
    ).toBeGreaterThan(0);
    await expectNoHorizontalOverflow(page, "手机上的正文宽表");
  });

  test("后台留言可以压下再放出，最后删除；邮箱和访客指纹不进入页面", async ({
    page,
  }) => {
    await signIn(page);
    const created = await createMoment(page, {
      title: unique("留言后台的记录"),
    });
    const text = `${unique("只给后台整理的一条留言")} https://story.test/${"averylongsegment/".repeat(12)}`;
    const mail = "do-not-render@example.com";
    const me = await (await page.request.get("/api/v1/me")).json();
    const posted = await page.request.post(
      `/api/v1/moments/${created.slug}/comments`,
      {
        headers: { "x-csrf-token": me.csrfToken },
        data: { replyTo: 0, author: "测试访客", mail, url: null, text },
      },
    );
    expect(posted.status()).toBe(201);

    await page.goto("/admin/comments");
    const row = page.locator("li").filter({ hasText: text });
    await expect(row).toBeVisible();
    await expect(row.getByText("已放出")).toBeVisible();
    expect(await page.content()).not.toContain(mail);
    expect(await page.content()).not.toContain("visitorHash");

    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await row
        .locator(":scope > p")
        .evaluate((element) => getComputedStyle(element).overflowWrap),
    ).toBe("anywhere");
    await expectNoHorizontalOverflow(page, "长 URL 留言后台");

    await row.getByRole("button", { name: "压下" }).click();
    await expect(row.getByText("已压下")).toBeVisible();
    await row.getByRole("button", { name: "放出" }).click();
    await expect(row.getByText("已放出")).toBeVisible();

    await row.getByRole("button", { name: "删除" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "删除" })
      .click();
    await expect(row).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "留言后台");
    await dismissToasts(page);
    await expectNoAxeViolations(page);
  });

  test("纪念日编辑遇到非法或已删除的编号返回 404", async ({ page }) => {
    await signIn(page);
    for (const id of ["abc", "0", "99999999"]) {
      const response = await page.goto(`/admin/anniversaries/edit?id=${id}`);
      expect(response?.status(), id).toBe(404);
    }

    const legacy = await page.goto("/admin/anniversaries/edit/1");
    expect(legacy?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("编辑");
  });

  test("内容导出和完整备份都下载真实 ZIP，响应不进入缓存", async ({ page }) => {
    await signIn(page);
    await page.goto("/admin/backup");
    await expect(
      page.getByRole("heading", { level: 1, name: "导出备份" }),
    ).toBeVisible();

    for (const [button, prefix] of [
      ["导出可读内容", "cc-our-story-export-"],
      ["下载完整备份", "cc-our-story-backup-"],
    ] as const) {
      const responsePromise = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().includes("/api/v1/admin/backup/"),
      );
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: button }).click();
      const response = await responsePromise;
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toContain("no-store");
      const download = await downloadPromise;
      expect(download.suggestedFilename().startsWith(prefix)).toBe(true);
      const stream = await download.createReadStream();
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.from(chunk));
      const bytes = Buffer.concat(chunks);
      expect(bytes.length).toBeGreaterThan(100);
      expect(bytes.subarray(0, 2).toString()).toBe("PK");
      await expect(page.getByText("备份已经开始下载。").last()).toBeVisible();
    }

    await expectNoHorizontalOverflow(page, "导出备份");
    await dismissToasts(page);
    await expectNoAxeViolations(page);
  });
});
