import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
} from "./helpers";

// 纪念日 /anniversaries 和 /anniversaries/[id]。
// 月历看哪个月写在地址里：翻月、换历法、选月份都是靠地址工作的，有脚本时只换内容。

type CalendarTarget = { year: number; month: number; leap: boolean };

type AnniversaryApi = {
  today: string;
  totalCount: number;
  privateCount: number;
  timeline: { url: string }[];
  upcoming: { url: string }[];
  calendar: {
    lunar: boolean;
    year: number;
    month: number;
    monthKey: string;
    previous: CalendarTarget;
    next: CalendarTarget;
    cells: {
      solarDate: string;
      isToday: boolean;
      records: { title: string; url: string }[];
    }[];
  };
};

async function anniversaries(
  request: APIRequestContext,
  query = "",
): Promise<AnniversaryApi> {
  const path = `/api/v1/anniversaries${query ? `?${query}` : ""}`;
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.json();
}

/** 某一块里每个链接链到哪儿，按顺序。 */
const linksIn = (page: Page, name: string) =>
  page
    .getByRole("region", { name })
    .getByRole("link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));

const params = (page: Page) => new URL(page.url()).searchParams;

const solarTable = (page: Page, _year: number, _month: number) =>
  page.locator(".anniversary-agenda:visible, table:visible");

/** 按哪种历法看的那一组里，公历或者农历那个链接。 */
const calendarMode = (page: Page, name: "公历" | "农历") =>
  page
    .getByRole("group", { name: "按哪种历法看" })
    .getByRole("link", { name, exact: true });

test.describe("纪念日", () => {
  test("总览、时间轴和每年提醒的顺序都对得上接口；访客看不到私密日子的条数", async ({
    page,
    consoleErrors,
  }) => {
    const api = await anniversaries(page.request);
    expect(api.totalCount).toBeGreaterThanOrEqual(3);

    const response = await page.goto("/anniversaries");
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: "纪念日" }),
    ).toBeVisible();

    // 总览：全部回忆几条
    const overview = page.locator("main dl").first();
    await expect(
      overview.locator("dt", { hasText: "全部回忆" }).locator("+ dd"),
    ).toHaveText(String(api.totalCount));
    // 演示内容里没有私密的日子，「私密收藏」这一项也就不该出现（有几条只告诉登录成员）
    expect(api.privateCount).toBe(0);
    await expect(page.getByText("私密收藏")).toHaveCount(0);

    expect(await linksIn(page, "时间轴")).toEqual(
      api.timeline.map((item) => item.url),
    );
    expect(await linksIn(page, "每年提醒")).toEqual(
      api.upcoming.map((item) => item.url),
    );
    expect(consoleErrors).toEqual([]);
  });

  test("月历：今天的格子标出来，上一个月、下一个月、回到今天、换历法都是链接", async ({
    page,
  }) => {
    const api = await anniversaries(page.request);
    const { year, month, previous, next, cells } = api.calendar;
    await page.goto("/anniversaries");

    if (await page.locator(".anniversary-agenda").isVisible()) {
      await expect(page.locator(".anniversary-agenda")).toBeVisible();
      await expect(page.locator(".anniversary-calendar-desktop")).toBeHidden();
      await expect(page.locator(".anniversary-agenda")).toContainText(
        "当月记录",
      );
    } else {
      const table = solarTable(page, year, month);
      await expect(table.getByRole("columnheader")).toHaveCount(7);
      await expect(table.getByRole("cell")).toHaveCount(cells.length);
      await expect(table.getByRole("cell", { name: /，今天$/ })).toContainText(
        String(Number(api.today.slice(8))),
      );
    }

    await expect(page.getByRole("link", { name: "上一个月" })).toHaveAttribute(
      "href",
      `/anniversaries?year=${previous.year}&month=${previous.month}`,
    );
    await expect(page.getByRole("link", { name: "下一个月" })).toHaveAttribute(
      "href",
      `/anniversaries?year=${next.year}&month=${next.month}`,
    );
    await expect(page.getByRole("link", { name: "回到今天" })).toHaveAttribute(
      "href",
      "/anniversaries",
    );
    await expect(calendarMode(page, "农历")).toHaveAttribute(
      "href",
      "/anniversaries?calendar=lunar",
    );
    await expect(calendarMode(page, "公历")).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("换月、换历法、选月份：地址变了，月历跟着变；有纪念日的格子里是链到详情的链接", async ({
    page,
  }) => {
    const first = await anniversaries(page.request);
    const { next } = first.calendar;
    await page.goto("/anniversaries");

    // 下一个月
    await page.getByRole("link", { name: "下一个月" }).click();
    await expect(page).toHaveURL(/\/anniversaries\?/);
    expect(params(page).get("year")).toBe(String(next.year));
    expect(params(page).get("month")).toBe(String(next.month));
    await expect(solarTable(page, next.year, next.month)).toBeVisible();
    // 这是站内跳转，表单没有重新挂载：年月下拉也得跟着地址走，不然只改年份点「查看」会落回旧月份
    const yearSelect = page.getByLabel("年份", { exact: true });
    const monthSelect = page.getByLabel("月份", { exact: true });
    await expect(yearSelect).toHaveValue(String(next.year));
    await expect(monthSelect).toHaveValue(String(next.month));

    // 换成农历
    await calendarMode(page, "农历").click();
    await expect(page).toHaveURL(/calendar=lunar/);
    await expect(
      page.locator(".anniversary-agenda:visible, table:visible"),
    ).toHaveAccessibleName(/，农历$/);
    const lunarToday = await anniversaries(page.request, "calendar=lunar");
    await expect(yearSelect).toHaveValue(String(lunarToday.calendar.year));
    await expect(monthSelect).toHaveValue(lunarToday.calendar.monthKey);

    // 农历的月份下拉里，有闰月的年份带着闰月（2025 年闰六月）
    await yearSelect.selectOption("2025");
    await page.getByRole("button", { name: "查看" }).click();
    await expect(page).toHaveURL(/calendar=lunar&year=2025&month=\d+$/);
    await expect(monthSelect.locator('option[value="6-leap"]')).toHaveCount(1);

    await monthSelect.selectOption("6-leap");
    await page.getByRole("button", { name: "查看" }).click();
    await expect(page).toHaveURL(/month=6-leap$/);
    await expect(
      page.locator(".anniversary-agenda:visible, table:visible"),
    ).toHaveAccessibleName("2025 年 闰六月，农历");

    // 回到今天：历法不变，年月回到今天所在的那个月，下拉也跟着回去
    await page.getByRole("link", { name: "回到今天" }).click();
    await expect(page).toHaveURL(/\/anniversaries\?calendar=lunar$/);
    await expect(yearSelect).toHaveValue(String(lunarToday.calendar.year));
    await expect(monthSelect).toHaveValue(lunarToday.calendar.monthKey);

    // 有纪念日的月份：格子里是链到详情的链接（在一起纪念日固定在 4 月 20 日）
    const april = await anniversaries(page.request, "year=2026&month=4");
    const marked = april.calendar.cells.find((cell) => cell.records.length > 0);
    expect(marked, "2026 年 4 月应当有带纪念日的格子").toBeDefined();
    await page.goto("/anniversaries?year=2026&month=4");
    const link = solarTable(page, 2026, 4).getByRole("link", {
      name: marked?.records[0].title ?? "",
    });
    await expect(link).toHaveAttribute("href", marked?.records[0].url ?? "");
  });

  test("详情：故事、几个日子和前后篇", async ({ page }) => {
    const response = await page.goto("/anniversaries/3");
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: "第一次一起旅行" }),
    ).toBeVisible();
    await expect(page.locator(".article-body")).toContainText("两张站票");
    await expectEveryImageLoads(page, { minimum: 1 });

    const fact = (label: string) =>
      page.locator("main dl dt", { hasText: label }).locator("+ dd");
    await expect(fact("公历日期")).toHaveText("2022 年 10 月 03 日");
    await expect(fact("农历")).toHaveText("农历九月初八");

    // 时间轴按原始日期从近到远，这一篇是最新的：没有「上一个」，「下一个」是在一起纪念日
    const neighbours = page.getByRole("navigation", { name: "前后篇" });
    await expect(neighbours.getByRole("link", { name: /上一个/ })).toHaveCount(
      0,
    );
    const next = neighbours.getByRole("link", { name: /下一个/ });
    await expect(next).toContainText("在一起纪念日");
    await next.click();
    await expect(page).toHaveURL(/\/anniversaries\/1$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "在一起纪念日" }),
    ).toBeVisible();
    const middle = page.getByRole("navigation", { name: "前后篇" });
    await expect(middle.getByRole("link", { name: /上一个/ })).toHaveAttribute(
      "href",
      "/anniversaries/3",
    );
    await expect(middle.getByRole("link", { name: /下一个/ })).toHaveAttribute(
      "href",
      "/anniversaries/2",
    );
  });

  test("不存在的日子是 404；页面上每个日子的链接都打得开", async ({ page }) => {
    for (const path of [
      "/anniversaries/99",
      "/anniversaries/abc",
      "/anniversaries/0",
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
    }
    expect((await page.request.get("/api/v1/anniversaries/99")).status()).toBe(
      404,
    );

    await page.goto("/anniversaries");
    const hrefs = await page
      .locator('main a[href^="/anniversaries/"]')
      .evaluateAll((links) => [
        ...new Set(links.map((link) => link.getAttribute("href") ?? "")),
      ]);
    expect(hrefs.length, "页面上应当有日子的链接").toBeGreaterThanOrEqual(3);
    for (const href of hrefs) {
      const response = await page.request.get(href);
      expect(response.status(), href).toBe(200);
    }
  });
});

test.describe("纪念日深色模式", () => {
  test.use({ colorScheme: "dark" });

  test("整页是深色的，图片都能加载，没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    for (const [name, path] of [
      ["列表", "/anniversaries"],
      ["农历月历", "/anniversaries?calendar=lunar"],
      ["详情", "/anniversaries/3"],
    ] as const) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expectEveryImageLoads(page, { minimum: 1 });
      await expectNoHorizontalOverflow(page, `纪念日${name}页`);
      await expectNoAxeViolations(page);
    }
  });
});
