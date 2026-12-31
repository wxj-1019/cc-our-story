import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  expectNoPrivateText,
  signIn,
} from "./helpers";

// 年度回顾 /review 和 /review/[year]。演示数据的日子按「今天」往前推算，数字都从接口读。

/** 千位加逗号，和页面上用的是同一种写法。 */
const format = (value: number) => value.toLocaleString("en-US");

type ReviewApi = {
  year: number;
  years: number[];
  momentCount: number;
  imageCount: number;
  wordCount: number;
  commentCount: number;
  heartbeatCount: number;
  loveDays: number;
  tarotCount: number;
  months: { month: number; count: number }[];
  topMoods: { mood: string; count: number }[];
  mostViewed: { title: string; url: string } | null;
};

async function review(
  request: APIRequestContext,
  query = "",
): Promise<ReviewApi> {
  const path = `/api/v1/review${query ? `?${query}` : ""}`;
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.json();
}

const statCards = (page: Page) => page.locator("main dl > div");

/** 年度回顾页面上该有的几项数字：标签、单位、数值。 */
function expectedStats(source: ReviewApi): [string, string, number][] {
  const lines: [string, string, number][] = [
    ["点点滴滴", "篇", source.momentCount],
    ["照片", "张", source.imageCount],
    ["写下", "字", source.wordCount],
    ["留言", "条", source.commentCount],
    ["心动", "次", source.heartbeatCount],
  ];
  if (source.loveDays > 0) {
    lines.push(["到年底在一起", "天", source.loveDays]);
  }
  // 抽牌只给登录的成员看，这一年没抽过就不占一格。
  if (source.tarotCount > 0) {
    lines.push(["抽牌", "次", source.tarotCount]);
  }
  return lines;
}

/**
 * 把这张数字卡拉到眼前，记下接下来这段时间里它显示过哪些值（去重，按先后）。
 * 数字是滚到眼前才开始数的，所以开头记到的还是最终值，接着从头数上去。
 */
function sampleWhileScrolling(card: Locator) {
  return card.evaluate(
    (element) =>
      new Promise<string[]>((resolve) => {
        element.scrollIntoView({ block: "center" });
        const seen: string[] = [];
        const started = performance.now();
        const tick = () => {
          const shown = element.querySelector("[aria-hidden='true']");
          const text = shown?.textContent ?? "";
          if (seen.at(-1) !== text) seen.push(text);
          if (performance.now() - started < 1800) requestAnimationFrame(tick);
          else resolve(seen);
        };
        requestAnimationFrame(tick);
      }),
  );
}

/**
 * 月份柱状图下面那一行标签，哪些文字出了问题：比自己的格子宽，或者伸出了卡片的内容区。在页面里跑。
 * 量的是文字本身（Range 的矩形），不是格子的盒子：标签不折行，文字比格子宽时盒子并不会变。
 */
function monthLabelProblems(chart: HTMLElement) {
  const section = chart.closest("section");
  if (!section) return ["找不到柱状图所在的卡片"];
  const style = getComputedStyle(section);
  const box = section.getBoundingClientRect();
  const left = box.left + parseFloat(style.paddingLeft);
  const right = box.right - parseFloat(style.paddingRight);
  const labels = chart.nextElementSibling?.children ?? [];
  const problems: string[] = [];
  for (const label of labels) {
    const range = document.createRange();
    range.selectNodeContents(label);
    const text = range.getBoundingClientRect();
    const cell = label.getBoundingClientRect();
    const name = label.textContent ?? "";
    if (text.width > cell.width + 0.5) problems.push(`「${name}」比它的格子宽`);
    if (text.left < left - 0.5 || text.right > right + 0.5) {
      problems.push(`「${name}」伸出了卡片`);
    }
  }
  return problems;
}

/** 等脚本接上（Next 的路由播报器是客户端渲染出来的，它出现就说明水合完了）。 */
const hydrated = (page: Page) =>
  page.locator("next-route-announcer").waitFor({ state: "attached" });

test.describe("年度回顾", () => {
  test("几项数字、两张图和年份切换都对得上接口", async ({
    page,
    consoleErrors,
  }) => {
    // 先走一次真实详情页，确保精选记录存在；不能因新沙箱浏览量为 0 而跳过布局断言。
    const viewDone = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        /\/api\/v1\/moments\/[^/]+\/view$/.test(response.url()),
    );
    await page.goto("/moments/seaside-afternoon");
    expect((await viewDone).ok()).toBe(true);

    const api = await review(page.request);
    expect(api.momentCount).toBeGreaterThan(0);

    await page.goto("/review");
    await expect(
      page.getByRole("heading", { level: 1, name: `${api.year} 年度回顾` }),
    ).toBeVisible();
    await expect(page.getByText("这一年一起走过的日子")).toBeVisible();

    if (!api.mostViewed) {
      throw new Error("前置浏览未生成精选记录，不能跳过布局断言");
    }
    const story = page.getByRole("region", {
      name: "这一年最常被翻开的一条",
    });
    await expect(
      story.getByRole("link", { name: api.mostViewed.title }),
    ).toHaveAttribute("href", api.mostViewed.url);
    const storyBox = await story.boundingBox();
    const statsBox = await page.locator("main dl").boundingBox();
    const chartBox = await page
      .getByRole("region", { name: "哪个月写得最勤" })
      .boundingBox();
    expect(storyBox && statsBox && chartBox).not.toBeNull();
    // 数字总览在前；精选记录与图表位于其下方，宽屏时同处两列网格。
    expect(statsBox?.y ?? 0).toBeLessThan(storyBox?.y ?? 0);
    expect(statsBox?.y ?? 0).toBeLessThan(chartBox?.y ?? 0);

    // 每张数字卡：标签、单位、读屏听到的最终值；看得见的那一份数完也停在同一个数
    const stats = expectedStats(api);
    await expect(statCards(page)).toHaveCount(stats.length);
    for (const [index, [label, unit, value]] of stats.entries()) {
      const card = statCards(page).nth(index);
      await expect(card.locator("dt")).toHaveText(label);
      await expect(card.locator(".sr-only")).toHaveText(format(value));
      await expect(card.locator("dd > span + span")).toHaveText(unit);
      await expect(card.locator("[aria-hidden='true']")).toHaveText(
        format(value),
        { timeout: 5000 },
      );
    }

    // 月份柱状图对读屏是一张图，说明把十二个月都念完；下面的标签放得下
    const chart = page.locator('main [role="img"]');
    const label = (await chart.getAttribute("aria-label")) ?? "";
    for (const { month, count } of api.months) {
      expect(label).toContain(`${month} 月 ${count} 篇`);
    }
    expect(await chart.evaluate(monthLabelProblems)).toEqual([]);

    const max = Math.max(...api.months.map(({ count }) => count));
    const busiest = (await page.getByText(/^写得最勤的是/).textContent()) ?? "";
    expect(busiest).toContain(`，${max} 篇`);
    for (const { month } of api.months.filter(({ count }) => count === max)) {
      expect(busiest).toContain(`${month} 月`);
    }

    // 心情：出现最多的几种，各几篇
    const moods = page.getByRole("region", { name: "这一年的心情" });
    await expect(moods.getByRole("listitem")).toHaveCount(api.topMoods.length);
    for (const { mood, count } of api.topMoods) {
      await expect(
        moods.getByRole("listitem").filter({ hasText: mood }),
      ).toContainText(`${count} 篇`);
    }

    // 年份切换：当前这一年标出来，其余的链到各自的页面
    const years = page.getByRole("navigation", { name: "切换年份" });
    await expect(
      years.getByText(String(api.year), { exact: true }),
    ).toHaveAttribute("aria-current", "page");
    for (const year of api.years.filter((item) => item !== api.year)) {
      await expect(
        years.getByRole("link", { name: String(year) }),
      ).toHaveAttribute("href", `/review/${year}`);
    }
    expect(consoleErrors).toEqual([]);
  });

  test("年份乱写、还没到来的年份：回到默认那一年；没有记录的年份有说明和入口", async ({
    page,
  }) => {
    const api = await review(page.request);

    // 三位的、不是数字的、还没到来的、四个零
    for (const bad of ["999", "abcd", "2999", "0000"]) {
      const response = await page.goto(`/review/${bad}`);
      expect(response?.status(), bad).toBe(200);
      await expect(page, bad).toHaveURL(/\/review$/);
    }
    await expect(
      page.getByRole("heading", { level: 1, name: `${api.year} 年度回顾` }),
    ).toBeVisible();

    // 比最早有记录的年份再早一年：没有记录，但这个年份是认的
    const empty = Math.min(...api.years) - 1;
    await page.goto(`/review/${empty}`);
    await expect(
      page.getByRole("heading", { level: 2, name: `${empty} 年还没有记录` }),
    ).toBeVisible();
    await expect(page.locator("main dl")).toHaveCount(0);
    const back = page.getByRole("link", { name: "看最近的一年" });
    await expect(back).toHaveAttribute("href", "/review");
    await back.click();
    await expect(page).toHaveURL(/\/review$/);
    await expect(
      page.getByRole("heading", { level: 1, name: `${api.year} 年度回顾` }),
    ).toBeVisible();

    // 接口本身对这样的年份回 404
    for (const year of ["2999", "abcd"]) {
      const response = await page.request.get(`/api/v1/review?year=${year}`);
      expect(response.status(), year).toBe(404);
      const json: { ok: boolean } = await response.json();
      expect(json.ok, year).toBe(false);
    }
  });

  test("访客的数字里不算上锁和草稿的记录；登录的成员多出它们", async ({
    page,
  }) => {
    // 演示数据的日子按「今天」往前推算，上锁那篇和草稿落在哪一年会变：所以不挑年份，每一年都按同一套办法对。
    // 先按访客的身份取：能看到的列表（上锁的那篇标了出来，草稿根本不在）和每一年的回顾。
    const list: {
      hasNext: boolean;
      items: { momentDate: string; isLocked: boolean }[];
    } = await (await page.request.get("/api/v1/moments")).json();
    expect(list.hasNext).toBe(false);
    const guestDefault = await review(page.request);
    expect(guestDefault.years.length).toBeGreaterThan(0);
    const guestReviews = new Map<number, ReviewApi>();
    for (const year of guestDefault.years) {
      const guest = await review(page.request, `year=${year}`);
      guestReviews.set(year, guest);
      const visible = list.items.filter((item) =>
        item.momentDate.startsWith(String(year)),
      );
      const locked = visible.filter((item) => item.isLocked).length;
      expect(guest.momentCount, `${year} 年访客的篇数`).toBe(
        visible.length - locked,
      );
    }

    for (const [name, path] of [
      ["回顾页 HTML", "/review"],
      ["回顾页数据流", "/review"],
    ] as const) {
      const response = await page.request.get(
        path,
        name.includes("数据流") ? { headers: { RSC: "1" } } : {},
      );
      await expectNoPrivateText(name, await response.text(), "年度回顾");
    }

    // 再按登录成员的身份：看得到的全部记录（含草稿），和每一年的回顾。
    // 每一年多出来的篇数正好是那一年里访客读不到的那几篇（上锁的加上草稿）。
    await signIn(page);
    const admin: {
      items: {
        momentDate: string;
        status: string;
        isProtected: boolean;
      }[];
    } = await (await page.request.get("/api/v1/admin/moments")).json();
    const hiddenIn = (year: number) =>
      admin.items.filter(
        (item) =>
          item.momentDate.startsWith(String(year)) &&
          (item.status === "draft" || item.isProtected),
      ).length;

    for (const [year, guest] of guestReviews) {
      const member = await review(page.request, `year=${year}`);
      expect(member.momentCount, `${year} 年成员的篇数`).toBe(
        guest.momentCount + hiddenIn(year),
      );
    }
    // 默认那一年（最近有记录的一年）里，成员确实比访客多算了
    expect(hiddenIn(guestDefault.year)).toBeGreaterThan(0);
    expect((await review(page.request)).wordCount).toBeGreaterThan(
      guestDefault.wordCount,
    );
  });

  test("数字是滚到眼前时从头数上去的", async ({ page }) => {
    // 窗口开得又宽又矮：数字卡一开始在视口下面，滚过去才开始数
    await page.setViewportSize({ width: 1280, height: 300 });
    const api = await review(page.request);
    expect(api.loveDays, "挑一个够大的数，数的过程才看得见").toBeGreaterThan(
      100,
    );

    await page.goto("/review");
    // 等脚本接上了再滚：数字是水合以后才开始数的，滚早了采样窗口会被水合的时间吃掉
    await hydrated(page);

    const seen = await sampleWhileScrolling(
      statCards(page).filter({ hasText: "到年底在一起" }),
    );
    const final = format(api.loveDays);
    expect(seen.at(-1)).toBe(final);
    expect(
      seen.some((value) => value !== "" && value !== final),
      `数的过程中应当出现别的值，实际看到的是 ${seen.join(" → ")}`,
    ).toBe(true);
  });

  test("系统要求减少动态效果时，数字直接是最终值", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    // 同样把窗口开得又宽又矮，保证数字卡一开始不在视口里
    await page.setViewportSize({ width: 1280, height: 300 });
    const api = await review(page.request);
    await page.goto("/review");
    await hydrated(page);

    const seen = await sampleWhileScrolling(
      statCards(page).filter({ hasText: "到年底在一起" }),
    );
    expect(seen).toEqual([format(api.loveDays)]);
  });

  test("打印或存 PDF：页头、年份切换和按钮不印，数字和两张图各成一块、没有被分页切开", async ({
    page,
  }) => {
    test.skip(
      test.info().project.name !== "desktop-chromium",
      "按 A4 纸的宽度排，手机项目不重复",
    );

    // A4 纸在 96dpi 下是 794×1123；page.pdf 默认就是它、不留边
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.emulateMedia({ media: "print", colorScheme: "light" });
    await page.goto("/review");

    await expect(
      page.getByRole("link", { name: "首页", exact: true }),
    ).toBeHidden();
    await expect(
      page.getByRole("navigation", { name: "切换年份" }),
    ).toBeHidden();
    await expect(
      page.getByRole("button", { name: "打印 / 保存 PDF" }),
    ).toBeHidden();
    await expect(statCards(page).first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "哪个月写得最勤" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "这一年的心情" }),
    ).toBeVisible();
    // 月份标签在纸这么宽的卡片里也放得下
    expect(
      await page.locator('main [role="img"]').evaluate(monthLabelProblems),
    ).toEqual([]);
    // 浏览器默认不印背景色（要人自己勾「背景图形」）：柱子声明了「颜色原样印」，不勾也印得出来
    const bars = await page
      .locator('main [role="img"] > div > div')
      .evaluateAll((elements) =>
        elements.map((element) => {
          const style = getComputedStyle(element);
          return {
            adjust: style.printColorAdjust,
            background: style.backgroundColor,
          };
        }),
      );
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) {
      expect(bar.adjust).toBe("exact");
    }

    // emulateMedia(print) 的屏幕坐标不等于真实分页结果；分页由 break-inside 控制，下面的 page.pdf 再验证实际输出。
    const blocks = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main dl > div, main section")]
        .filter((element) => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            rect.width > 0 &&
            rect.height > 0
          );
        })
        .map((element) => ({
          what: (element.querySelector("h2, dt")?.textContent ?? "")
            .trim()
            .slice(0, 20),
          breakInside: getComputedStyle(element).breakInside,
        })),
    );
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.filter((block) => block.breakInside !== "avoid")).toEqual([]);

    // 真的能出一份 PDF：不勾「背景图形」（浏览器默认），演示内容不超过两页
    const pdf = await page.pdf({ format: "A4", printBackground: false });
    const pages = (
      pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []
    ).length;
    expect(pages).toBeGreaterThanOrEqual(1);
    expect(pages).toBeLessThanOrEqual(2);
  });
});

test.describe("年度回顾深色模式", () => {
  test.use({ colorScheme: "dark" });

  test("整页是深色的，数字停在该停的数上，没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/review");

    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const api = await review(page.request);
    for (const [index, [, , value]] of expectedStats(api).entries()) {
      await expect(
        statCards(page).nth(index).locator("[aria-hidden='true']"),
      ).toHaveText(format(value));
    }
    await expectNoHorizontalOverflow(page, "年度回顾");
    await expectNoAxeViolations(page);
  });
});
