import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
} from "./helpers";

// 个人模式下的搜索、照片墙、年度回顾、纪念日：
// 不带双人信息（心动、相恋天数），说法里不提「一起」。接口里这些数本来就是 0，页面不是把它们藏起来而已。

test.describe("发现与回看（个人模式）", () => {
  test("年度回顾：不带心动和相恋天数，说法里不提「一起」", async ({ page }) => {
    const api: {
      personalMode: boolean;
      momentCount: number;
      heartbeatCount: number;
      loveDays: number;
    } = await (await page.request.get("/api/v1/review")).json();
    expect(api.personalMode).toBe(true);
    expect(api.momentCount).toBeGreaterThan(0);
    expect(api.heartbeatCount).toBe(0);
    expect(api.loveDays).toBe(0);

    await page.goto("/review");
    await expect(
      page.getByRole("heading", { level: 1, name: /\d{4} 年度回顾/ }),
    ).toBeVisible();
    await expect(page.locator("main dl dt")).toHaveText([
      "点点滴滴",
      "照片",
      "写下",
      "留言",
    ]);
    await expect(page.getByText("这一年记下的日子")).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/一起|我们/);
  });

  test("搜索：命中不带「第几天」", async ({ page }) => {
    const api: { items: { loveDay: number }[] } = await (
      await page.request.get("/api/v1/search?q=海")
    ).json();
    expect(api.items.length).toBeGreaterThan(0);
    expect(api.items.every((item) => item.loveDay === 0)).toBe(true);

    await page.goto("/search?q=海");
    await expect(page.locator("main ol > li")).toHaveCount(api.items.length);
    await expect(page.getByText(/^第 \d+ 天$/)).toHaveCount(0);
  });

  test("照片墙和纪念日照常能看", async ({ page }) => {
    await page.goto("/album");
    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    expect(
      await page.locator(".album-grid > li").count(),
    ).toBeGreaterThanOrEqual(5);

    await page.goto("/anniversaries");
    await expect(
      page.getByRole("heading", { level: 1, name: "纪念日" }),
    ).toBeVisible();
    expect(
      await page
        .getByRole("region", { name: "时间轴" })
        .getByRole("link")
        .count(),
    ).toBeGreaterThanOrEqual(3);
    const calendar = page
      .getByRole("table")
      .or(page.getByRole("region", { name: /^\d{4} 年 \d+ 月，公历$/ }));
    await expect(calendar).toHaveAccessibleName(/\d{4} 年 \d+ 月，公历/);
  });

  test("四个页面的图片都能加载，没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    // 这几个页面里只有年度回顾没有图片，它只查溢出和无障碍
    for (const [name, path, minimum] of [
      ["搜索", "/search?q=海", 2],
      ["照片墙", "/album", 5],
      ["纪念日", "/anniversaries", 1],
    ] as const) {
      await page.goto(path);
      await expectEveryImageLoads(page, { minimum });
      await expectNoHorizontalOverflow(page, name);
      await expectNoAxeViolations(page);
    }

    await page.goto("/review");
    await expectNoHorizontalOverflow(page, "年度回顾");
    await expectNoAxeViolations(page);
  });
});
