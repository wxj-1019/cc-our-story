import { expect, test } from "./fixtures";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn,
} from "./helpers";

// 个人模式的站点保留塔罗占卜（只隐藏情侣阵「心与君」），后台的解读配置也在。
test.describe("塔罗占卜（个人模式）", () => {
  test("页面和后台都开着，牌阵里没有「心与君」", async ({ page, isMobile }) => {
    await signIn(page);

    for (const path of ["/tarot", "/admin/tarot"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
    }

    await page.goto("/tarot");
    await expect(
      page.getByRole("heading", { level: 1, name: "塔罗占卜" }),
    ).toBeVisible();
    const spreads = page.getByRole("group", { name: "牌阵" });
    await expect(spreads).toBeVisible();
    await expect(spreads.getByRole("radio")).toHaveCount(2);
    await expect(spreads.getByRole("radio", { name: /一牌/ })).toBeAttached();
    await expect(
      spreads.getByRole("radio", { name: /时间之流/ }),
    ).toBeAttached();
    await expect(spreads.getByRole("radio", { name: /心与君/ })).toHaveCount(0);
    if (!isMobile) {
      await expect(
        page.getByRole("navigation", { name: "站内导航" }).getByRole("link", {
          name: "塔罗占卜",
        }),
      ).toHaveAttribute("href", "/tarot");
    }
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);

    const data = (await (await page.request.get("/api/v1/tarot")).json()) as {
      spreads: { key: string }[];
    };
    expect(data.spreads.map((spread) => spread.key)).toEqual([
      "single",
      "timeline",
    ]);
  });
});
