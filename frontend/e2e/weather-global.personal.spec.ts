import { expect, test } from "./fixtures";
import {
  clickRealLink,
  expectSingleGlobalScene,
  globalWeatherScene,
  mockGeolocationAndNearby,
  nearbyExitButton,
  nearbyLocateButton,
  watchWeatherTraffic,
  weatherCardRegion,
} from "./weather-global-helpers";

test("个人模式附近天气跨路由保持，非首页返回城市恢复默认雪夜", async ({
  page,
  context,
  consoleErrors,
}) => {
  test.setTimeout(90_000);
  const traffic = watchWeatherTraffic(page);
  await mockGeolocationAndNearby(page, context);

  await page.goto("/");
  const card = weatherCardRegion(page);
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  const place = card.locator(".weather-card-place");
  await expect(place.locator(":scope > p").nth(0)).toHaveText("雪夜城");
  await expect(place.locator(":scope > p").nth(1)).toHaveText("中雪");
  await expect(card.locator(".weather-temperature-value")).toHaveText(
    /^-2\s*°$/,
  );
  await expect(page.locator(".weather-city-option")).toHaveCount(0);
  const scene = await expectSingleGlobalScene(page);
  await expect(scene).toHaveAttribute("data-weather-scene", "snow");
  await expect(scene).toHaveAttribute("data-day", "false");

  await nearbyLocateButton(page).click();
  await expect(nearbyExitButton(page)).toBeVisible();
  await expect(globalWeatherScene(page)).toHaveAttribute(
    "data-weather-scene",
    "rain",
  );

  await clickRealLink(page, "/moments");
  await expect(
    page.getByRole("heading", { level: 1, name: "点点滴滴" }),
  ).toBeVisible();
  await expect(nearbyExitButton(page)).toBeVisible();
  await expect(globalWeatherScene(page)).toHaveAttribute(
    "data-weather-scene",
    "rain",
  );

  // 个人模式没有双城切换器，也能在非首页退出附近天气。
  await nearbyExitButton(page).click();
  await expect(nearbyExitButton(page)).toBeHidden();
  await expect(globalWeatherScene(page)).toHaveAttribute(
    "data-weather-scene",
    "snow",
  );
  expect(traffic.defaultReads).toEqual([]);
  expect(traffic.nearbyRequests).toHaveLength(1);
  expect(consoleErrors).toEqual([]);
});
