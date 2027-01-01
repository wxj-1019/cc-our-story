import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn,
} from "./helpers";

// 塔罗占卜 `/tarot` 和一次占卜的详情页。抽牌会往沙箱里写记录，所以跑在写沙箱里。

/**
 * 点牌堆里的第 index 张。扇形里的牌是斜的、互相压着（中间的压在两边的上面）：
 * 左半边的牌只露出左边一条、右半边的露出右边一条，而且外框的边不等于牌的边，
 * 所以从露出来的那侧往里找一个真正落在这张牌上的点再点。
 */
async function pickCard(page: import("@playwright/test").Page, index: number) {
  const card = page.getByRole("group", { name: /牌堆/ }).getByRole("button", {
    name: `第 ${index + 1} 张`,
    exact: true,
  });
  await expect(card, `第 ${index + 1} 张牌应当在页面上`).toBeVisible();
  // 手机上牌堆横向滚动：先把这张滚到眼前（居中，别被粘性页头或底栏盖住）。
  // 全站 html 是 smooth 滚动，这里要瞬时到位，不然量坐标时牌还在半路。
  await card.evaluate((element) =>
    element.scrollIntoView({
      block: "center",
      inline: "center",
      behavior: "instant",
    }),
  );
  const point = await card.evaluate((element, fromLeft) => {
    const rect = element.getBoundingClientRect();
    const y = rect.top + rect.height / 2;
    for (let inset = 2; inset < rect.width / 2; inset += 4) {
      const x = fromLeft ? rect.left + inset : rect.right - inset;
      const hit = document.elementFromPoint(x, y);
      if (hit && element.contains(hit)) return { x, y };
    }
    return null;
  }, index < 11);
  expect(point, `第 ${index + 1} 张牌应当有露出来可以点的位置`).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
}

test.describe("塔罗占卜", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test("页面：牌桌、统计口径、历史；没有横向溢出、没有 axe 违规", async ({
    page,
    isMobile,
    consoleErrors,
  }) => {
    const response = await page.goto("/tarot");
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: "塔罗占卜" }),
    ).toBeVisible();
    await expect(page.getByRole("form", { name: "抽牌" })).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "静心提问" }),
    ).toBeVisible();
    await expect(page.getByRole("list", { name: "占卜进度" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "开始洗牌", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "我们抽过的牌" }),
    ).toBeVisible();
    // 宽屏的顶栏导航里有入口（手机上导航在抽屉里，由 shell.spec 覆盖）
    if (!isMobile) {
      await expect(
        page.getByRole("navigation", { name: "站内导航" }).getByRole("link", {
          name: "塔罗占卜",
        }),
      ).toHaveAttribute("href", "/tarot");
    }
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
    expect(consoleErrors).toEqual([]);
  });

  test("星轨首屏：动画推进、锚点落位与离屏暂停", async ({ page }) => {
    await page.goto("/tarot");
    const hero = page.locator("[data-slot='tarot-hero']");
    await expect(hero).toHaveAttribute("data-animated", "true");
    await expect(hero.locator(".tarot-card[data-flipped]")).toHaveCount(3);
    await expect
      .poll(() =>
        hero.evaluate(
          (element) =>
            element
              .getAnimations({ subtree: true })
              .filter((animation) => Number(animation.currentTime ?? 0) > 0)
              .length,
        ),
      )
      .toBeGreaterThan(0);

    const atmosphere = page.locator("[data-slot='tarot-ask-atmosphere']");
    await expect(atmosphere).toHaveAttribute("data-animated", "true");
    await expect(atmosphere.locator("[data-zodiac-tick]")).toHaveCount(12);
    expect(
      await atmosphere
        .locator("[class*='zodiacDial']")
        .evaluate((element) => getComputedStyle(element).animationName),
    ).toContain("tarot-zodiac-turn");

    await page.getByRole("link", { name: "开始占卜" }).click();
    await expect(page).toHaveURL(/#tarot-ritual$/);
    await expect
      .poll(() =>
        page
          .locator("#tarot-ritual")
          .evaluate((element) =>
            Math.round(element.getBoundingClientRect().top),
          ),
      )
      .toBeGreaterThanOrEqual(80);

    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    await expect(hero).toHaveAttribute("data-paused", "true");
    const loops = await hero.evaluate((element) =>
      element
        .getAnimations({ subtree: true })
        .filter(
          (animation) =>
            animation.effect instanceof KeyframeEffect &&
            animation.effect.getTiming().iterations === Infinity,
        )
        .map((animation) => animation.playState),
    );
    expect(loops.length).toBeGreaterThan(0);
    expect(loops.every((state) => state === "paused")).toBe(true);
    await expect(atmosphere).toHaveAttribute("data-paused", "true");
    const ritualLoops = await atmosphere.evaluate((element) =>
      element
        .getAnimations({ subtree: true })
        .filter(
          (animation) =>
            animation.effect instanceof KeyframeEffect &&
            animation.effect.getTiming().iterations === Infinity,
        )
        .map((animation) => animation.playState),
    );
    expect(ritualLoops.length).toBeGreaterThan(0);
    expect(ritualLoops.every((state) => state === "paused")).toBe(true);
    await expect(hero.locator(".tarot-card[data-flipped]")).toHaveCount(3);
  });

  test("抽一次三张牌：洗牌、点牌、翻牌，结果和历史里都有这一次", async ({
    page,
  }) => {
    await page.goto("/tarot");
    const question = `端到端占卜 ${Date.now().toString(36)}`;

    await page.getByRole("textbox", { name: /想问什么/ }).fill(question);
    await page.getByRole("radio", { name: /时间之流/ }).check({ force: true });
    const shuffled = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        new URL(r.url()).pathname === "/api/v1/tarot/shuffles",
    );
    await page.getByRole("button", { name: "开始洗牌", exact: true }).click();
    expect((await shuffled).status()).toBe(200);

    const fan = page.getByRole("group", { name: /牌堆，共 22 张/ });
    await expect(fan).toBeVisible();
    await expect(fan.getByRole("button")).toHaveCount(22);
    expect(
      await page
        .locator("[data-slot='tarot-deal-card']")
        .first()
        .evaluate((element) => getComputedStyle(element).animationName),
    ).toContain("tarot-deal-in");
    // 没点满之前翻牌是灰的
    await expect(
      page.getByRole("button", { name: "翻牌", exact: true }),
    ).toBeDisabled();

    await pickCard(page, 2);
    await expect(
      fan.getByRole("button", { name: "第 3 张，已选" }),
    ).toBeDisabled();
    await pickCard(page, 10);
    await pickCard(page, 19);
    await expect(page.getByText("已选满 3 张，可以翻牌了。")).toHaveCount(1);

    const drawn = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        new URL(r.url()).pathname === "/api/v1/tarot/readings",
    );
    await page.getByRole("button", { name: "翻牌", exact: true }).click();
    const saved = await drawn;
    expect(saved.status(), "翻牌应当保存这次占卜").toBe(201);
    const savedBody = (await saved.json()) as { id: number };
    expect(savedBody.id).toBeGreaterThan(0);

    // 结果：问题、三个位置、翻开的三张牌（其中可能有逆位）、小结、再占一次
    const result = page.locator("[data-slot='tarot-reading']").first();
    await expect(result).toContainText(question);
    await expect(result.locator(".tarot-card[data-flipped]")).toHaveCount(3);
    await expect(result.locator(".tarot-card-caption")).toHaveCount(3);
    expect(
      await result
        .locator("[data-slot='tarot-reveal-card']")
        .first()
        .evaluate(
          (element) => getComputedStyle(element, "::before").animationName,
        ),
    ).toContain("tarot-reveal-aura");
    await expectEveryImageLoads(page, {
      scope: "[data-slot='tarot-reading'] .tarot-face-art",
      minimum: 3,
    });
    await expect(result.locator(".tarot-card-caption")).toContainText([
      /正位|逆位/,
      /正位|逆位/,
      /正位|逆位/,
    ]);
    // 位置名出现两处（牌面上的标签和牌意的标题），这里看牌意那一份
    await expect(
      result.locator(".tarot-lines").getByText("过去", { exact: true }),
    ).toBeVisible();
    await expect(
      result.locator(".tarot-lines").getByText("现在", { exact: true }),
    ).toBeVisible();
    await expect(
      result.locator(".tarot-lines").getByText("未来", { exact: true }),
    ).toBeVisible();
    await expect(result).toContainText("牌面只是一面镜子");
    await expect(page.getByRole("button", { name: "再占一次" })).toBeVisible();

    // 页面刷新后历史里多了这一次，点进去是详情页
    const history = page.getByRole("region", { name: "我们抽过的牌" });
    await expect(
      history.getByRole("link", { name: new RegExp(question) }),
    ).toHaveAttribute("href", `/tarot/readings/${savedBody.id}`);
    await page.goto(`/tarot/readings/${savedBody.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "时间之流" }),
    ).toBeVisible();
    await expect(page.getByText(question)).toBeVisible();
    await expect(page.locator(".tarot-card[data-flipped]")).toHaveCount(3);
    await expect(
      page.getByRole("link", { name: "回到塔罗占卜" }),
    ).toHaveAttribute("href", "/tarot");
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);

    // 接口口径：历史总数 ≥ 1，今天的次数 ≥ 1
    const data = (await (await page.request.get("/api/v1/tarot")).json()) as {
      totalCount: number;
      todayReadings: number;
    };
    expect(data.totalCount).toBeGreaterThanOrEqual(1);
    expect(data.todayReadings).toBeGreaterThanOrEqual(1);
  });

  test("帮我选：随机补满牌位，翻牌照样出结果；手机上牌堆横向滚动不撑破页面", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/tarot");
    await page.getByRole("button", { name: "开始洗牌", exact: true }).click();
    const fan = page.getByRole("group", { name: /牌堆/ });
    await expect(fan).toBeVisible();

    await pickCard(page, 2);
    await expect(
      fan.getByRole("button", { name: "第 3 张，已选" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "撤回上一张" }).click();
    await expect(
      fan.getByRole("button", { name: "第 3 张", exact: true }),
    ).toBeEnabled();

    if (isMobile) {
      // 牌堆在自己的滚动条里横向滚动，页面本身不横向滚动（翻牌后牌堆就卸载了，所以趁现在量）
      const scroller = page.locator(".tarot-fan-scroller");
      const metrics = await scroller.evaluate((node) => ({
        scroll: node.scrollWidth,
        client: node.clientWidth,
      }));
      expect(metrics.scroll).toBeGreaterThan(metrics.client);
      await expectNoHorizontalOverflow(page);
    } else {
      // 平板和 200% 缩放附近的宽度仍保留自己的横滚，不把牌堆硬裁掉。
      for (const width of [768, 1024]) {
        await page.setViewportSize({ width, height: 1000 });
        const scroller = page.locator(".tarot-fan-scroller");
        await expect(scroller).toHaveCSS("overflow-x", "auto");
        await expectNoHorizontalOverflow(page);
      }
    }

    await expect(
      page.getByRole("button", { name: "翻牌", exact: true }),
    ).toBeDisabled();

    await page.getByRole("button", { name: "帮我选" }).click();
    await expect(
      page.getByRole("button", { name: "翻牌", exact: true }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "翻牌", exact: true }).click();

    const result = page.locator("[data-slot='tarot-reading']").first();
    await expect(result.locator(".tarot-card[data-flipped]")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "再占一次" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("减少动态与键盘：方向键选牌、即时翻开，结果仍可读", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/tarot");
    const hero = page.locator("[data-slot='tarot-hero']");
    await expect(hero).toHaveAttribute("data-animated", "false");
    await expect
      .poll(() =>
        hero.evaluate(
          (element) => element.getAnimations({ subtree: true }).length,
        ),
      )
      .toBe(0);
    const atmosphere = page.locator("[data-slot='tarot-ask-atmosphere']");
    await expect(atmosphere).toHaveAttribute("data-animated", "false");
    await expect
      .poll(() =>
        atmosphere.evaluate(
          (element) => element.getAnimations({ subtree: true }).length,
        ),
      )
      .toBe(0);
    await page.getByRole("button", { name: "开始洗牌", exact: true }).click();

    const fan = page.getByRole("group", { name: /牌堆/ });
    const first = fan.getByRole("button", { name: "第 1 张", exact: true });
    await expect(first).toBeFocused();
    await first.press("ArrowRight");
    const second = fan.getByRole("button", { name: "第 2 张", exact: true });
    await expect(second).toBeFocused();
    await second.press("Enter");
    await expect(
      fan.getByRole("button", { name: "第 2 张，已选", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "翻牌", exact: true }).click();
    const result = page.locator("[data-slot='tarot-reading']").first();
    const cards = result.locator(".tarot-card[data-flipped]");
    await expect(cards).toHaveCount(1);
    const durations = await cards
      .locator(".tarot-card-inner")
      .evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).transitionDuration),
      );
    for (const duration of durations) {
      expect(Number.parseFloat(duration)).toBeLessThanOrEqual(0.01);
    }
    await expectNoAxeViolations(page);
  });
});
