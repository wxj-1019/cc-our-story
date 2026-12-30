import type { APIRequestContext } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn,
} from "./helpers";

// 花信 `/cycles` 和后台 `/admin/cycles`。登记会往沙箱里写数据，所以跑在写沙箱里。

/** 接口新建一条已经结束的记录，返回它的编号。 */
async function createRecord(
  request: APIRequestContext,
  start: string,
  end: string,
  note = "",
): Promise<number> {
  const me = await (await request.get("/api/v1/me")).json();
  const requestKey = crypto.randomUUID();
  let response = await request.post("/api/v1/cycles/records", {
    headers: { "x-csrf-token": me.csrfToken },
    data: {
      startDate: start,
      endDate: end,
      note,
      requestKey,
      confirmSuspicious: false,
    },
  });
  if (response.status() === 409) {
    // 上一次全量运行可能已经留下同一时段；用同一个幂等键确认后继续。
    const conflict = (await response.json()) as { status?: string };
    expect(conflict.status).toBe("requiresConfirmation");
    response = await request.post("/api/v1/cycles/records", {
      headers: { "x-csrf-token": me.csrfToken },
      data: {
        startDate: start,
        endDate: end,
        note,
        requestKey,
        confirmSuspicious: true,
      },
    });
  }
  expect(response.status(), "补记一条记录应当成功").toBe(200);
  const result = (await response.json()) as {
    status: string;
    recordId: number;
  };
  expect(result.status).toBe("saved");
  return result.recordId;
}

async function cyclesApi(request: APIRequestContext) {
  const response = await request.get("/api/v1/cycles");
  expect(response.status()).toBe(200);
  return response.json() as Promise<{
    current: { isActive: boolean; activeDay: number };
    totalCount: number;
    totalPages: number;
  }>;
}

/** 进行中的记录先结束掉：上一次运行可能在这里留下一条，影响「今天开始」和补记。 */
async function endActiveIfAny(request: APIRequestContext) {
  if (!(await cyclesApi(request)).current.isActive) return;
  const me = await (await request.get("/api/v1/me")).json();
  await request.post("/api/v1/cycles/end", {
    headers: { "x-csrf-token": me.csrfToken },
    data: {},
  });
}

test.describe("花信", () => {
  // 进行中的经期记录在沙箱里只有一条：这些用例必须串行，不能几个一起写。
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ page }) => {
    await signIn(page);
    await endActiveIfAny(page.request);
  });

  test.afterEach(async ({ page }) => {
    await endActiveIfAny(page.request);
  });

  test("页面：当前状态、统计、月历、历史；补记一次后历史里多一条", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    await page.goto("/cycles");
    await expect(
      page.getByRole("heading", { level: 1, name: "花信如期" }),
    ).toBeVisible();
    // 月历格子、阶段图例、今天的补充入口都在
    await expect(page.getByRole("group", { name: "花信月历" })).toBeVisible();
    await expect(page.getByRole("button", { name: "周期说明" })).toBeVisible();
    await expect(page.getByRole("button", { name: "补记一次" })).toBeVisible();

    const note = `端到端补记 ${Date.now().toString(36)}`;
    await page.getByRole("button", { name: "补记一次" }).click();
    await page.getByLabel("开始日期").fill("2020-01-01");
    await page.getByLabel("结束日期（可留空）").fill("2020-01-05");
    await page.getByLabel("备注").fill(note);
    const savedResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/cycles/records",
    );
    await page.getByRole("button", { name: "保存这次记录" }).click();
    let saved = await savedResponse;

    // 上一次跑留下的同一时段记录会让后端先问一句：确认后继续。
    if (saved.status() === 409) {
      const confirmButton = page.getByRole("button", { name: "确认并保存" });
      await expect(confirmButton).toBeVisible();
      const confirmedResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/v1/cycles/records",
      );
      await confirmButton.click();
      saved = await confirmedResponse;
    }
    expect(saved.status()).toBe(200);

    // 历史按开始日期倒序；这条记录在哪一页会随已有数据变化，按备注找到它。
    const data = await cyclesApi(page.request);
    let card = page.locator("li", { hasText: note });
    for (let number = data.totalPages; number >= 1; number--) {
      await page.goto(`/cycles?page=${number}`);
      card = page.locator("li", { hasText: note });
      if (await card.count()) break;
    }
    await expect(card).toBeVisible();
    await expect(card.getByText("1 月 1 日 – 1 月 5 日")).toBeVisible();
    await expect(card.getByText("5 天", { exact: true })).toBeVisible();
    // 平均时长也跟着算出来了
    await expect(page.getByText("平均时长")).toBeVisible();
  });

  test("小高度横屏下补记弹窗内部滚动，保存按钮和表单仍可到达", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await page.goto("/cycles");
    await page.getByRole("button", { name: "补记一次" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const metrics = await dialog.evaluate((element) => ({
      top: element.getBoundingClientRect().top,
      bottom: element.getBoundingClientRect().bottom,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      overflowY: getComputedStyle(element).overflowY,
    }));
    expect(metrics.top).toBeGreaterThanOrEqual(0);
    expect(metrics.bottom).toBeLessThanOrEqual(375);
    expect(metrics.overflowY).toBe("auto");
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

    const start = page.getByLabel("开始日期");
    expect(
      await start.evaluate((element) => getComputedStyle(element).fontSize),
    ).toBe("16px");
    const save = page.getByRole("button", { name: "保存这次记录" });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport();
    await expectNoHorizontalOverflow(page, "横屏花信弹窗");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("今天开始、今天结束：状态在三种之间换；开始日期要确认时先问一句", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();

    await page.goto("/cycles");
    await page.getByRole("button", { name: "今天开始", exact: true }).click();
    // 今天这一天可能已经有上一次运行留下的记录：这时先问一句，确认后继续
    const confirmButton = page.getByRole("button", { name: "确认并保存" });
    const endButton = page.getByRole("button", { name: "今天结束" });
    await expect(confirmButton.or(endButton).first()).toBeVisible();
    if (await confirmButton.isVisible()) {
      await confirmButton.click();
    }
    await expect(endButton).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "经期第 1 天" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "今天结束" }).click();
    await expect(
      page.getByRole("button", { name: "今天开始", exact: true }),
    ).toBeVisible();
  });

  test("和已有记录重叠：先要求确认，确认后保存；同一个幂等键只写一次", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    const note = `重叠的那一次 ${Date.now().toString(36)}`;
    await createRecord(page.request, "2020-02-01", "2020-02-05");

    await page.goto("/cycles");
    await page.getByRole("button", { name: "补记一次" }).click();
    await page.getByLabel("开始日期").fill("2020-02-01");
    await page.getByLabel("结束日期（可留空）").fill("2020-02-03");
    await page.getByLabel("备注").fill(note);
    await page.getByRole("button", { name: "保存这次记录" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("所填日期与已有记录重叠");
    await page.getByRole("button", { name: "确认并保存" }).click();
    await expect(
      page.locator("#history").getByText(note, { exact: true }),
    ).toBeVisible();

    // 幂等：同一个 requestKey 再发一次，后端告诉已经写过了
    const me = await (await page.request.get("/api/v1/me")).json();
    const key = crypto.randomUUID();
    const body = {
      startDate: "2020-03-01",
      endDate: "2020-03-03",
      note: `幂等 ${Date.now().toString(36)}`,
      requestKey: key,
      confirmSuspicious: false,
    };
    let first = await page.request.post("/api/v1/cycles/records", {
      headers: { "x-csrf-token": me.csrfToken },
      data: body,
    });
    if (first.status() === 409) {
      const conflict = (await first.json()) as { status?: string };
      expect(conflict.status).toBe("requiresConfirmation");
      first = await page.request.post("/api/v1/cycles/records", {
        headers: { "x-csrf-token": me.csrfToken },
        data: { ...body, confirmSuspicious: true },
      });
    }
    const second = await page.request.post("/api/v1/cycles/records", {
      headers: { "x-csrf-token": me.csrfToken },
      data: body,
    });
    expect(first.status()).toBe(200);
    expect((await second.json()).status).toBe("alreadyProcessed");
  });

  test("补充这一天：只填日常就能保存；主要身体状况和其他身体状况互斥", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    await page.goto("/cycles");
    // 选中今天那一格，再点补充
    await page
      .getByRole("button", { name: /，今天，/ })
      .first()
      .click();
    await page.getByRole("button", { name: "补充这一天" }).click();

    // 先验证互斥：勾了其他，再选主要，其他被清空
    const period = page
      .getByRole("heading", { name: "经期记录" })
      .locator("xpath=ancestor::section[1]");
    await period.getByRole("checkbox").check();
    await page.getByRole("checkbox", { name: "腰酸", exact: true }).check();
    await page.getByLabel("主要身体状况").selectOption({ index: 1 });
    await expect(
      page.getByRole("checkbox", { name: "腰酸", exact: true }),
    ).not.toBeChecked();

    // 日常：选心情、写一句话，提交后那一天的补充显示出来
    const daily = page
      .getByRole("heading", { name: "日常记录" })
      .locator("xpath=ancestor::section[1]");
    await daily.getByRole("checkbox").check();
    await page.getByLabel("心情").selectOption({ index: 1 });
    const note = `今天的补充 ${Date.now().toString(36)}`;
    await page.getByLabel("想记录的话").fill(note);
    await page.getByRole("button", { name: "添加记录" }).click();
    await expect(page.getByText(note)).toBeVisible();
  });

  test("后台小结配置：保存生效，密钥不回显；没配模型时试写会说先配齐", async ({
    page,
  }) => {
    await page.goto("/admin/cycles");
    await expect(page.getByLabel("API Key")).toHaveValue("");
    await page.getByLabel("模型名称").fill("demo-model");
    await page.getByLabel("API Key").fill("e2e-secret");
    await page.getByRole("button", { name: "保存设置" }).click();
    await expect(page.getByText("花信如期设置已经保存。")).toBeVisible();
    await expect(page.getByLabel("API Key")).toHaveValue("");

    await page.getByRole("button", { name: "试写一次小结" }).click();
    await expect(
      page.locator("main section[aria-live='polite']").first(),
    ).toContainText(
      /请先完整填写服务地址、模型名称和 API Key|无法连接|失败|出错/,
    );
    // 密钥本身不出现在页面上
    expect(await page.content()).not.toContain("e2e-secret");
  });
});

test.describe("花信的深色模式和手机宽度", () => {
  test.use({ colorScheme: "dark" });

  test("前台和后台都没有横向溢出，无障碍检查没有违规项", async ({ page }) => {
    await signIn(page);
    for (const path of ["/cycles", "/admin/cycles"]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expectEveryImageLoads(page, { minimum: 0 });
      await expectNoHorizontalOverflow(page, path);
      await expectNoAxeViolations(page);
    }
  });
});
