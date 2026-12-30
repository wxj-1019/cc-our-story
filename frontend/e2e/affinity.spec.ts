import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn,
} from "./helpers";

// 心有灵犀 `/affinity` 和后台 `/admin/affinity`。
// 答题会往沙箱里写数据，所以这个文件跑在写沙箱里（见 playwright.config.ts 的 writing）。

type Today = {
  dailyQuestionId: number;
  question: string;
  type: "singleChoice" | "multipleChoice" | "openEnded";
  options: string[];
  myAnswer: unknown;
  partnerAnswer: unknown;
};

type AffinityApi = {
  today: Today | null;
  totalCount: number;
};

async function affinityApi(request: APIRequestContext): Promise<AffinityApi> {
  const response = await request.get("/api/v1/affinity");
  expect(response.status()).toBe(200);
  return response.json();
}

/** 按题型把今天这道题答了。 */
async function answerToday(page: Page) {
  if ((await affinityApi(page.request)).today?.type === "openEnded") {
    await page.getByLabel("写下你的回答").fill("今天也很想你。");
  } else {
    const options = page.locator("form input[name='affinity-option']");
    await options.first().check();
    if ((await affinityApi(page.request)).today?.type === "multipleChoice") {
      await options.nth(1).check();
    }
  }
  const submitted = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/v1/affinity/answers",
  );
  await page.getByRole("button", { name: "提交我的答案" }).click();
  expect((await submitted).status()).toBe(200);
}

test.describe("心有灵犀", () => {
  // 答题和出题不能并行：新题会改变 Daily Question，导致两个人答的不是同一道。
  test.describe.configure({ mode: "serial" });

  test("今天这道题：先答的人等对方，两个人都答完一起揭晓，足迹里留下这一条", async ({
    page,
    browser,
    isMobile,
  }) => {
    const baseURL = test.info().project.use.baseURL as string;
    // 同一道题一天只能答一次，两个项目同时跑会互相抢答：流程只在桌面项目里走，
    // 手机上的排版由下面「深色模式和手机宽度」那条覆盖。
    if (isMobile) test.skip();
    await signIn(page);
    const before = await affinityApi(page.request);
    expect(before.today, "演示内容里今天应当有一道待回答的题").not.toBeNull();
    const today = before.today;
    if (!today) throw new Error("演示内容里今天应当有一道待回答的题");
    const revealedBefore = today.partnerAnswer !== null;
    const answeredByMe = today.myAnswer !== null;

    // 沙箱里的题每天只有一道：上一次运行可能已经答过，所以分三种起点。
    // 还没答过就先走一遍「先答的人等对方」，答过了就直接去看揭晓那一步。
    if (!answeredByMe) {
      await page.goto("/affinity");
      await expect(
        page.getByRole("heading", { name: today.question }),
      ).toBeVisible();
      await answerToday(page);
      await expect(page.getByText("你的答案已经提交")).toBeVisible();
      await expect(page.getByText("答案已揭晓")).toHaveCount(0);
      // 等对方的时候：没有对方的答案，也不能再答一次
      expect((await affinityApi(page.request)).today?.partnerAnswer).toBeNull();
      await expect(
        page.getByRole("button", { name: "提交我的答案" }),
      ).toHaveCount(0);
      const me = await (await page.request.get("/api/v1/me")).json();
      const duplicate = await page.request.post("/api/v1/affinity/answers", {
        headers: { "x-csrf-token": me.csrfToken },
        data: {
          dailyQuestionId: today.dailyQuestionId,
          selectedOptionIndexes: [0],
          text: null,
        },
      });
      expect(duplicate.status()).toBe(409);
    }

    const other = await browser.newContext({ baseURL });
    try {
      const partner = await other.newPage();
      await signIn(partner, "girl");
      const hers = await affinityApi(partner.request);
      expect(hers.today, `对方每日题：${JSON.stringify(hers)}`).not.toBeNull();
      // 已经答过时不需要再提交，但仍然要先进入页面，不能在空白页上等揭晓。
      await partner.goto("/affinity");
      if (hers.today?.myAnswer === null) {
        // 还没答的人那里看不到任何一方的答案
        expect(hers.today?.partnerAnswer).toBeNull();
        await answerToday(partner);
      }
      await expect(partner.getByText("答案已揭晓")).toBeVisible({
        timeout: 30_000,
      });

      // 先答的那个人刷新一下，也看到两个人的答案
      await page.goto("/affinity");
      await expect(page.getByText("答案已揭晓")).toBeVisible();
    } finally {
      await other.close();
    }

    if (!revealedBefore) {
      // 本次运行里才揭晓：答题足迹里多了一条
      expect((await affinityApi(page.request)).totalCount).toBe(
        before.totalCount + 1,
      );
      await expect(
        page.locator("[id^='affinity-history-']").first(),
      ).toBeVisible();
    }
  });

  test("后台：封存题库不带题干，创建一道题后出现在待启封里；选项不够先拦下来", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/admin/affinity");
    await expect(
      page.getByRole("heading", { name: "心有灵犀题目" }),
    ).toBeVisible();

    const response = await page.request.get("/api/v1/admin/affinity");
    expect(response.status()).toBe(200);
    const before = (await response.json()) as {
      categories: string[];
      questions: { totalCount: number; items: Record<string, unknown>[] };
    };
    // 待启封的题目只有元数据，没有题干和选项
    for (const item of before.questions.items) {
      expect(Object.keys(item)).not.toContain("question");
      expect(Object.keys(item)).not.toContain("options");
    }

    await page.getByRole("link", { name: "创建题目" }).click();
    await page
      .getByRole("textbox", { name: "题目", exact: true })
      .fill("周末的早上，你更想怎么过？");
    await page.getByLabel("分类").selectOption("回忆");
    // 只写一个选项：本地就拦下，不会发出创建请求
    await page.getByLabel("选项（每行一个）").fill("只有一项");
    await page.getByRole("button", { name: "创建并封存" }).click();
    await expect(
      page.getByText("单选题和多选题请填写 2 到 8 个不重复选项，每行一个"),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/affinity\/create$/);

    await page
      .getByLabel("选项（每行一个）")
      .fill("睡到自然醒，再一起做顿早午餐\n早点出门，去江边走一圈");
    const created = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/admin/affinity/questions",
    );
    await page.getByRole("button", { name: "创建并封存" }).click();
    const createdResponse = await created;
    expect(createdResponse.status()).toBe(201);
    const { id } = (await createdResponse.json()) as { id: number };
    await page.waitForURL(/\/admin\/affinity$/);
    await expect(page.getByText(/待启封题目 #\d+/).first()).toBeVisible();

    // 刚创建的那一道就在待启封里，分类和选项数都对，题干仍然不进列表。
    // 两个项目同时创建也不影响这条断言：按编号找，不数总数。
    const after = (await (
      await page.request.get("/api/v1/admin/affinity")
    ).json()) as {
      questions: {
        items: { id: number; category: string; optionCount: number }[];
      };
    };
    expect(after.questions.items.find((item) => item.id === id)).toMatchObject({
      category: "回忆",
      optionCount: 2,
    });
  });

  test("开放题：选项框禁用，提交后在题库里是「无需选项」", async ({ page }) => {
    await signIn(page);
    await page.goto("/admin/affinity/create");
    await page.getByRole("radio", { name: /开放题/ }).check();
    await expect(page.getByLabel("选项（每行一个）")).toBeDisabled();

    await page
      .getByRole("textbox", { name: "题目", exact: true })
      .fill("最近最想对我说的一句话是什么？");
    await page.getByRole("button", { name: "创建并封存" }).click();
    await page.waitForURL(/\/admin\/affinity$/);
    await expect(page.getByText("无需选项").first()).toBeVisible();
  });
});

test.describe("心有灵犀的深色模式和手机宽度", () => {
  test.use({ colorScheme: "dark" });

  test("前台和后台三个页面都没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    await signIn(page);
    for (const path of [
      "/affinity",
      "/admin/affinity",
      "/admin/affinity/create",
    ]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expectEveryImageLoads(page, { minimum: 0 });
      await expectNoHorizontalOverflow(page, path);
      await expectNoAxeViolations(page);
    }
  });
});
