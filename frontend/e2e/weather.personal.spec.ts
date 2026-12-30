import { expect, test } from "./fixtures";
import { expectNoAxeViolations, expectNoHorizontalOverflow } from "./helpers";
import { captureWeatherScreenshot } from "./weather-helpers";

test("个人模式只显示自己的雪夜天气，无城市切换按钮，不依赖情侣组件", async ({
  page,
  consoleErrors,
}) => {
  await page.goto("/");
  const card = page.getByRole("region", { name: "当前天气" });
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  await expect(
    card.locator(".weather-card-place").locator(":scope > p").nth(0),
  ).toHaveText("雪夜城");
  await expect(
    card.locator(".weather-card-place").locator(":scope > p").nth(1),
  ).toHaveText("中雪");

  const scene = page.locator(".weather-scene");
  await expect(scene).toHaveCount(1);
  await expect(scene).toHaveAttribute("data-weather-scene", "snow");
  await expect(scene).toHaveAttribute("data-day", "false");

  // 个人模式只用 DefaultCity（雪夜城），不出现双人城市切换按钮。
  await expect(
    card.getByRole("button", { name: /晴天市|雪夜城|阿明|小予/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /阿明.*晴天市/, includeHidden: true }),
  ).toBeHidden();
  await expect(
    page.getByRole("button", { name: /小予.*雪夜城/, includeHidden: true }),
  ).toBeHidden();

  await expect(page.getByText("两个人的小宇宙")).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "个人模式首页天气");
  expect(consoleErrors).toEqual([]);
});

test("个人模式天气接口同样遵守聚合契约并复用 DefaultCity", async ({ page }) => {
  const response = await page.request.get("/api/v1/weather");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");

  const raw = await response.text();
  const body = JSON.parse(raw) as {
    ok?: boolean;
    boy?: {
      locationLabel?: string;
      condition?: string;
      conditionText?: string;
    } | null;
    girl?: {
      locationLabel?: string;
      condition?: string;
      conditionText?: string;
    } | null;
  };
  expect(body.ok).toBe(true);
  expect(body).toHaveProperty("boy");
  expect(body).toHaveProperty("girl");
  expect(body.boy === null || typeof body.boy === "object").toBe(true);
  expect(body.girl === null || typeof body.girl === "object").toBe(true);

  const slots = [body.boy, body.girl].filter(
    (item): item is NonNullable<typeof item> => item != null,
  );
  expect(slots.length).toBeGreaterThan(0);
  expect(
    slots.some(
      (item) =>
        item.locationLabel === "雪夜城" &&
        item.condition === "snow" &&
        item.conditionText === "中雪",
    ),
  ).toBe(true);

  for (const leak of ["latitude", "longitude", "ForecastBaseUrl", "6190"]) {
    expect(raw).not.toContain(leak);
  }
});

test("个人模式雪夜在实际浅/深 data-theme 下无溢出或 axe 违规并保存深色雪夜截图", async ({
  page,
  consoleErrors,
}) => {
  const html = page.locator("html");
  const scene = page.locator(".weather-scene");

  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(scene).toHaveCount(1);
  await expect(scene).toHaveAttribute("data-weather-scene", "snow");
  await expect(scene).toHaveAttribute("data-day", "false");
  await expectNoHorizontalOverflow(page, "个人模式浅色雪夜");
  await expectNoAxeViolations(page);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(scene).toHaveAttribute("data-weather-scene", "snow");
  await expect(scene).toHaveAttribute("data-day", "false");
  await expectNoHorizontalOverflow(page, "个人模式深色雪夜");
  await expectNoAxeViolations(page);

  await captureWeatherScreenshot(page, "weather-snow-night-dark", {
    condition: "snow",
    day: false,
    theme: "dark",
  });
  expect(consoleErrors).toEqual([]);
});
