import { expect, test } from "./fixtures";
import {
  expectEveryImageLoads,
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  publicTitle,
} from "./helpers";

const list = "/moments";
const detail = "/moments/seaside-afternoon";

test.describe("点点滴滴（个人模式）", () => {
  test("列表：没有「相恋第几天」，卡片上也没有「第几天」", async ({ page }) => {
    const response = await page.goto(list);
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    await expect(page.getByText("7 个瞬间")).toBeVisible();
    await expect(
      page.getByRole("link", { name: new RegExp(publicTitle) }),
    ).toBeVisible();

    await expect(page.getByText(/相恋第/)).toHaveCount(0);
    await expect(page.getByText(/^第 \d+ 天$/)).toHaveCount(0);

    // 接口本身就不给这个数，页面不是把它藏起来而已。
    const api = (await (await page.request.get("/api/v1/moments")).json()) as {
      loveDays: number;
      items: { loveDay: number }[];
    };
    expect(api.loveDays).toBe(0);
    expect(api.items.length).toBeGreaterThan(0);
    expect(api.items.every((item) => item.loveDay === 0)).toBe(true);
  });

  test("记录详情：没有「第几天」，其余照常", async ({ page }) => {
    const response = await page.goto(detail);
    expect(response?.status()).toBe(200);

    await expect(
      page.getByRole("heading", { level: 1, name: publicTitle }),
    ).toBeVisible();
    await expect(page.locator(".article-body")).toContainText(
      "你说海水比去年凉了",
    );
    await expect(page.getByText("开心")).toBeVisible();
    await expect(page.getByText(/^第 \d+ 天$/)).toHaveCount(0);
  });

  test("上锁的记录照样要密码", async ({ page }) => {
    const response = await page.goto("/moments/letter-to-future");
    expect(response?.status()).toBe(200);

    await expect(page.getByLabel("密码", { exact: true })).toBeVisible();
    await expect(page.locator(".article-body")).toHaveCount(0);
  });

  test("列表和详情的图片都能加载，没有横向溢出，无障碍检查没有违规项", async ({
    page,
  }) => {
    for (const [name, path, minimum] of [
      ["列表", list, 5],
      ["详情", detail, 1],
    ] as const) {
      await page.goto(path);
      await expectEveryImageLoads(page, { minimum });
      await expectNoHorizontalOverflow(page, name);
      await expectNoAxeViolations(page);
    }
  });
});
