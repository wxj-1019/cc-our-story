import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn,
} from "./helpers";
import {
  captureWeatherScreenshot,
  expectBackdropCssAnimationsRunning,
  expectGlassCssAnimationsRunning,
  expectRainGlassMounted,
  expectRainLayerCssAdvancing,
  expectSceneCssAnimationsPaused,
  expectSceneCssAnimationsRunning,
  expectScenePhaseAdvancing,
  expectScenePhaseFrozen,
  expectWeatherFitsAndTouchable,
  installSwitchAnimationProbe,
  nextAnimationFrames,
  readRainLayerCounts,
  sceneAndCardAnimations,
  setDocumentHidden,
  stopSwitchAnimationProbe,
  switchCityButtonClick,
  weatherSceneLocator,
} from "./weather-helpers";

// 城市切换按钮按角色 + 姓名/城市匹配；可见文字是「阿明 · 晴天市」「小予 · 雪夜城」。
const BOY_BUTTON_NAME = /阿明.*晴天市/;
const GIRL_BUTTON_NAME = /小予.*雪夜城/;

function weatherCard(page: Page) {
  return page.getByRole("region", { name: "当前天气" });
}

function boyButton(page: Page) {
  return page.getByRole("button", { name: BOY_BUTTON_NAME });
}

function girlButton(page: Page) {
  return page.getByRole("button", { name: GIRL_BUTTON_NAME });
}

// 卡片里还有对方的城市按钮，所以不能直接用整张卡的文本判断当前城市；
// 位置与天气状况读 .weather-card-place 的两段文字，场景读唯一的 WeatherScene。
async function expectBoyCityWeather(page: Page) {
  const card = weatherCard(page);
  await expect(card).toHaveCount(1);
  const place = card.locator(".weather-card-place");
  await expect(place.locator(":scope > p").nth(0)).toHaveText("晴天市");
  await expect(place.locator(":scope > p").nth(1)).toHaveText("晴");
  await expect(card.locator(".weather-temperature-value")).toHaveText(
    /^22\s*°$/,
  );
  const scene = page.locator(".weather-scene");
  await expect(scene).toHaveCount(1);
  await expect(scene).toHaveAttribute("data-weather-scene", "clear");
}

async function expectGirlCityWeather(page: Page) {
  const card = weatherCard(page);
  await expect(card).toHaveCount(1);
  const place = card.locator(".weather-card-place");
  await expect(place.locator(":scope > p").nth(0)).toHaveText("雪夜城");
  await expect(place.locator(":scope > p").nth(1)).toHaveText("中雪");
  await expect(card.locator(".weather-temperature-value")).toHaveText(
    /^-2\s*°$/,
  );
  const scene = page.locator(".weather-scene");
  await expect(scene).toHaveCount(1);
  await expect(scene).toHaveAttribute("data-weather-scene", "snow");
}

async function expectSingleCardAndScene(page: Page) {
  await expect(weatherCard(page)).toHaveCount(1);
  await expect(page.locator(".weather-scene")).toHaveCount(1);
}

function watchWeatherReads(page: Page, into: string[]) {
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/v1/weather") &&
      url.pathname !== "/api/v1/weather/nearby"
    ) {
      into.push(`${request.method()} ${url.pathname}${url.search}`);
    }
  });
}

test("默认天气由 SSR 渲染双城数据，公开 HTML/RSC 不含坐标或 provider 配置", async ({
  page,
  isMobile,
  consoleErrors,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);

  await expectBoyCityWeather(page);
  const card = weatherCard(page);
  await expect(card).toContainText("更新于 07:20");
  await expect(
    card.getByRole("link", { name: "Weather data by Open-Meteo.com" }),
  ).toHaveAttribute("href", "https://open-meteo.com/");

  const boy = boyButton(page);
  const girl = girlButton(page);
  await expect(boy).toBeVisible();
  await expect(girl).toBeVisible();
  await expect(boy).toHaveText(/阿明\s*·\s*晴天市/);
  await expect(girl).toHaveText(/小予\s*·\s*雪夜城/);
  await expect(boy).toHaveAttribute("aria-pressed", "true");
  await expect(girl).toHaveAttribute("aria-pressed", "false");

  const scene = page.locator(".weather-scene");
  await expect(scene).toHaveAttribute("aria-hidden", "true");
  await expect(scene).toHaveCSS("pointer-events", "none");
  await expect(page.locator(".weather-sun-rays")).toHaveCSS(
    "animation-name",
    "weather-corona-turn",
  );
  const temperatureSize = await page
    .locator(".weather-temperature-value")
    .evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    );
  expect(temperatureSize).toBeGreaterThanOrEqual(40);

  if (isMobile) {
    for (const button of [boy, girl]) {
      const box = await button.boundingBox();
      expect(box?.width ?? 0, "手机端城市切换按钮宽度").toBeGreaterThanOrEqual(
        44,
      );
      expect(box?.height ?? 0, "手机端城市切换按钮高度").toBeGreaterThanOrEqual(
        44,
      );
    }
  }

  const html = await response!.text();
  expect(html).toContain("晴天市");
  expect(html).toContain("雪夜城");
  expect(html).not.toContain("latitude");
  expect(html).not.toContain("longitude");
  expect(html).not.toContain("ForecastBaseUrl");
  expect(html).not.toContain("6190");
  expect(consoleErrors).toEqual([]);

  // 留一份当前视口的实际渲染证据，人工复核双城按钮、卡片和环境场景。
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: test.info().outputPath("weather-home.png"),
  });
});

test("天气聚合接口匿名一次返回 boy/girl 天气，不回显坐标或 provider 地址", async ({
  page,
}) => {
  const response = await page.request.get("/api/v1/weather");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");

  const raw = await response.text();
  const body = JSON.parse(raw) as Record<string, unknown>;
  expect(body).toHaveProperty("boy");
  expect(body).toHaveProperty("girl");
  expect(body.ok).toBe(true);
  expect(body.boy).toMatchObject({
    locationLabel: "晴天市",
    temperatureC: 22,
    condition: "clear",
    conditionText: "晴",
    isDay: true,
    nearbyEnabled: true,
    ambientEnabled: true,
  });
  expect(body.girl).toMatchObject({
    locationLabel: "雪夜城",
    temperatureC: -2,
    condition: "snow",
    conditionText: "中雪",
    isDay: false,
    nearbyEnabled: true,
    ambientEnabled: true,
  });

  for (const leak of [
    "latitude",
    "longitude",
    "ForecastBaseUrl",
    "forecastBaseUrl",
    "GeocodingBaseUrl",
    "geocodingBaseUrl",
    "open-meteo.com",
    "6190",
  ]) {
    expect(raw).not.toContain(leak);
  }
});

test("匿名默认晴天市，双城来回切换不发新请求且始终只有一张卡一个场景", async ({
  page,
  consoleErrors,
}) => {
  const weatherReads: string[] = [];
  watchWeatherReads(page, weatherReads);

  await page.goto("/");
  await expectBoyCityWeather(page);
  expect(weatherReads).toEqual([]);

  await girlButton(page).click();
  await expect(girlButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(boyButton(page)).toHaveAttribute("aria-pressed", "false");
  await expectGirlCityWeather(page);
  await expect(page.locator(".weather-scene")).toHaveAttribute(
    "data-day",
    "false",
  );
  await expect(page.locator(".weather-snowflake").first()).toHaveCSS(
    "animation-name",
    "weather-snowfall",
  );
  await expectSingleCardAndScene(page);
  expect(weatherReads).toEqual([]);

  await boyButton(page).click();
  await expect(boyButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(girlButton(page)).toHaveAttribute("aria-pressed", "false");
  await expectBoyCityWeather(page);
  await expect(page.locator(".weather-scene")).toHaveAttribute(
    "data-day",
    "true",
  );
  await expectSingleCardAndScene(page);
  expect(weatherReads).toEqual([]);
  await expectNoHorizontalOverflow(page, "双城来回切换后");
  expect(consoleErrors).toEqual([]);
});

test("双城切换按钮支持键盘焦点移动、Enter/Space 切换并同步 aria-pressed", async ({
  page,
  consoleErrors,
}) => {
  const weatherReads: string[] = [];
  watchWeatherReads(page, weatherReads);

  await page.goto("/");
  await expectBoyCityWeather(page);

  await boyButton(page).focus();
  await expect(boyButton(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(girlButton(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await expectGirlCityWeather(page);
  await expect(girlButton(page)).toBeFocused();
  await expect(girlButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(boyButton(page)).toHaveAttribute("aria-pressed", "false");

  await page.keyboard.press("Shift+Tab");
  await expect(boyButton(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expectBoyCityWeather(page);
  await expect(boyButton(page)).toBeFocused();
  await expect(boyButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(girlButton(page)).toHaveAttribute("aria-pressed", "false");

  expect(weatherReads).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("登录的小予默认看到自己的雪夜天气", async ({ page, consoleErrors }) => {
  await signIn(page, "girl");
  await page.goto("/");

  await expectGirlCityWeather(page);
  await expect(page.locator(".weather-scene")).toHaveAttribute(
    "data-day",
    "false",
  );
  await expect(girlButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(boyButton(page)).toHaveAttribute("aria-pressed", "false");
  await expectSingleCardAndScene(page);
  expect(consoleErrors).toEqual([]);
});

test("附近天气只在点击后获取、精确 GPS 在浏览器内粗化，点击城市按钮可返回", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 31.230416, longitude: 121.473701 });
  const network: { url: string; body: string }[] = [];
  page.on("request", (request) => {
    network.push({ url: request.url(), body: request.postData() ?? "" });
  });
  await page.goto("/");
  await expectBoyCityWeather(page);

  await page.getByRole("button", { name: "使用附近天气" }).click();

  const card = weatherCard(page);
  await expect(card.locator(".weather-card-place")).toContainText("附近");
  await expect(card.locator(".weather-card-place")).toContainText("小雨");
  await expect(page.locator(".weather-scene")).toHaveCount(1);
  await expect(page.locator(".weather-scene")).toHaveAttribute(
    "data-weather-scene",
    "rain",
  );
  const nearby = network.filter(
    (entry) => new URL(entry.url).pathname === "/api/v1/weather/nearby",
  );
  expect(nearby).toHaveLength(1);
  expect(JSON.parse(nearby[0].body)).toEqual({
    latitude: 31.2,
    longitude: 121.5,
  });
  for (const entry of network) {
    expect(entry.url).not.toContain("31.230416");
    expect(entry.body).not.toContain("31.230416");
    expect(entry.url).not.toContain("api.open-meteo.com");
    expect(entry.url).not.toContain("geocoding-api.open-meteo.com");
  }
  await expect(page.locator(".weather-raindrop").first()).toHaveCSS(
    "animation-name",
    "weather-rainfall",
  );
  await expect(page.locator(".weather-rain-veil")).toHaveCSS(
    "animation-name",
    "weather-rain-veil-flow",
  );
  const veilOpacity = await page
    .locator(".weather-rain-veil")
    .evaluate((element) => Number(getComputedStyle(element).opacity));
  expect(veilOpacity).toBeGreaterThan(0.14);
  await expect(page.locator(".weather-ripple").first()).toHaveCSS(
    "animation-name",
    "weather-ripple-grow",
  );

  // 顺手留存雨天代表截图：复用本次 nearby 响应，不额外发起定位请求。
  await captureWeatherScreenshot(page, "weather-rain-nearby", {
    condition: "rain",
    day: true,
    force: 1,
  });

  // 从附近天气点小予按钮，直接回到小予的雪夜城，不重新拉取聚合天气。
  await girlButton(page).click();
  await expectGirlCityWeather(page);
  await expect(card.locator(".weather-card-place")).not.toContainText("附近");
  await expect(girlButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(boyButton(page)).toHaveAttribute("aria-pressed", "false");
  expect(
    network.filter(
      (entry) =>
        new URL(entry.url).pathname.startsWith("/api/v1/weather") &&
        new URL(entry.url).pathname !== "/api/v1/weather/nearby",
    ),
  ).toEqual([]);
  expect(
    network.filter(
      (entry) => new URL(entry.url).pathname === "/api/v1/weather/nearby",
    ),
  ).toHaveLength(1);
});

test("附近天气覆盖当前选中的小予，再点小予按钮回到雪夜城且不重复请求", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 31.230416, longitude: 121.473701 });
  const weatherReads: string[] = [];
  const nearbyPosts: string[] = [];
  watchWeatherReads(page, weatherReads);
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/v1/weather/nearby"
    ) {
      nearbyPosts.push(request.url());
    }
  });

  await page.goto("/");
  await girlButton(page).click();
  await expectGirlCityWeather(page);

  await page.getByRole("button", { name: "使用附近天气" }).click();
  const place = weatherCard(page).locator(".weather-card-place");
  await expect(place).toContainText("附近");
  await expect(place).toContainText("小雨");
  const scene = page.locator(".weather-scene");
  await expect(scene).toHaveCount(1);
  await expect(scene).toHaveAttribute("data-weather-scene", "rain");
  expect(nearbyPosts).toHaveLength(1);

  await girlButton(page).click();
  await expectGirlCityWeather(page);
  await expect(place).not.toContainText("附近");
  await expect(girlButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(boyButton(page)).toHaveAttribute("aria-pressed", "false");
  expect(nearbyPosts).toHaveLength(1);
  expect(weatherReads).toEqual([]);
});

test("强阵雨使用三级雨强和更明显的雨幕", async ({
  page,
  context,
  consoleErrors,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 80.0001, longitude: 80.0001 });
  await page.goto("/");
  await page.getByRole("button", { name: "使用附近天气" }).click();

  const scene = page.locator(".weather-scene");
  await expect(scene).toHaveCount(1);
  await expect(scene).toHaveAttribute("data-weather-scene", "rain");
  await expect(scene).toHaveAttribute("data-weather-force", "3");
  await expect(scene).toHaveAttribute("data-day", "true");
  await expect(scene).toHaveAttribute("data-animated", "true");
  const opacity = await page
    .locator(".weather-rain-veil")
    .evaluate((element) => Number(getComputedStyle(element).opacity));
  expect(opacity).toBeGreaterThan(0.2);

  // force=3 动态雨结构契约：scene 内 14 根快雨丝、18 滴细雨、0 处撞击；7 处地面撞击统一由 ground 层承担，玻璃层凝结 + 8 水滴。
  await expect(scene.locator(".weather-rain-streak")).toHaveCount(14);
  await expect(scene.locator(".weather-rain-impact")).toHaveCount(0);
  await expect(scene.locator(".weather-rain-impacts")).toHaveCount(0);
  await expect(scene.locator(".weather-raindrop")).toHaveCount(18);
  await expectRainGlassMounted(page, { force: 3, day: true });

  // 地面撞击层唯一且是 Backdrop 直系子节点（位于 scene 与 glass 之间），force=3 下 7 处撞击全部渲染。
  const ground = page.locator(".weather-backdrop > .weather-ground-impacts");
  await expect(ground).toHaveCount(1);
  await expect(ground).toHaveAttribute("data-animated", "true");
  await expect(ground).toHaveAttribute("data-weather-force", "3");
  await expect(ground.locator(".weather-ground-impact")).toHaveCount(7);
  await expect(ground.locator(".weather-rain-impact")).toHaveCount(7);
  await expect(ground.locator(".weather-ground-striker")).toHaveCount(7);
  await expect(ground.locator(".weather-ground-wetness")).toHaveCount(1);
  expect(
    await ground.evaluate(
      (element) =>
        element.previousElementSibling?.classList.contains("weather-scene") &&
        element.nextElementSibling?.classList.contains("weather-rain-glass"),
    ),
  ).toBe(true);
  await expect(ground.locator(".weather-ground-impact").first()).toHaveCSS(
    "animation-name",
    "weather-rain-impact-ring",
  );

  const isCoarse = await page.evaluate(
    () => matchMedia("(pointer: coarse)").matches,
  );
  const counts = await readRainLayerCounts(page);
  expect(counts.visibleStreaks).toBeGreaterThan(0);
  expect(counts.impacts).toBe(7);
  // 背板内不再有 scene 撞击，counts 统计到的全部是 ground 撞击；coarse 下 display:none 减量到 3 处。
  expect(counts.visibleImpacts).toBe(isCoarse ? 3 : 7);
  expect(counts.visibleGlassStreaks).toBeGreaterThan(0);
  expect(counts.visibleGlassDrops).toBeGreaterThan(0);
  expect(counts.particles).toBe(18);
  expect(counts.glassParticles).toBe(0);

  // 不能只有静态雨幕：雨丝、地面撞击、玻璃水滴各自都有 running CSS 动画且时钟持续推进。
  await expectSceneCssAnimationsRunning(page);
  await expectGlassCssAnimationsRunning(page);
  await expectBackdropCssAnimationsRunning(page);
  await expectRainLayerCssAdvancing(page, ".weather-rain-streak", "强阵雨雨丝");
  await expectRainLayerCssAdvancing(
    page,
    ".weather-backdrop > .weather-ground-impacts .weather-ground-impact",
    "地面撞击",
  );
  await expectRainLayerCssAdvancing(page, ".weather-rain-glass", "玻璃水滴");
  await expectNoHorizontalOverflow(page, "强阵雨动态雨");

  // 复用本次 80.0,80.0 强阵雨 nearby 结果留自然相位截图（scene+glass 一起定相），不重复点击定位触发限流。
  await captureWeatherScreenshot(page, "weather-heavy-rain-nearby", {
    condition: "rain",
    day: true,
    force: 3,
  });
  expect(consoleErrors).toEqual([]);
});

test("固定全站背景不会把滚到页脚误判为离屏，动画和节点都保持", async ({
  page,
  consoleErrors,
}) => {
  const weatherReads: string[] = [];
  watchWeatherReads(page, weatherReads);

  await page.goto("/");
  await expectBoyCityWeather(page);
  const scene = weatherSceneLocator(page);
  await expect(scene).toHaveAttribute("data-paused", "false");
  await expectSceneCssAnimationsRunning(page);
  await expectScenePhaseAdvancing(page);

  await page.locator("footer").scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-paused", "false");
  await expectSceneCssAnimationsRunning(page);
  await expectScenePhaseAdvancing(page);
  await expect(scene).toHaveCount(1);

  await weatherCard(page).scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-paused", "false");
  await expectSceneCssAnimationsRunning(page);

  expect(weatherReads).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("天气在 document.hidden 进入后台时暂停、回前台恢复播放", async ({
  page,
  consoleErrors,
}) => {
  const weatherReads: string[] = [];
  watchWeatherReads(page, weatherReads);

  await page.goto("/");
  await expectBoyCityWeather(page);
  const scene = weatherSceneLocator(page);
  await expect(scene).toHaveAttribute("data-paused", "false");
  await expectSceneCssAnimationsRunning(page);

  try {
    await setDocumentHidden(page, true);
    await expect(scene).toHaveAttribute("data-paused", "true");
    await expectSceneCssAnimationsPaused(page);
    await expectScenePhaseFrozen(page);

    // 后台切回前台后 visibilitychange 重新计算暂停态，恢复播放且不触发新鲜期内的重复拉取。
    await setDocumentHidden(page, false);
    await expect(scene).toHaveAttribute("data-paused", "false");
    await expectSceneCssAnimationsRunning(page);
    await expectScenePhaseAdvancing(page);

    // 切城到雪夜再经历一次后台/前台，确认新天气场景同样受控。
    await switchCityButtonClick(girlButton(page));
    await expectGirlCityWeather(page);
    await expect(scene).toHaveAttribute("data-paused", "false");
    await setDocumentHidden(page, true);
    await expect(scene).toHaveAttribute("data-paused", "true");
    await expectSceneCssAnimationsPaused(page);
    await setDocumentHidden(page, false);
    await expect(scene).toHaveAttribute("data-paused", "false");
    await expectSceneCssAnimationsRunning(page);
  } finally {
    await setDocumentHidden(page, false);
  }

  expect(weatherReads).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("320px 窄屏、手机横屏与定位长提示文案下不溢出且触控按钮不小于 44px", async ({
  page,
  context,
}) => {
  await context.clearPermissions();
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/");
  await expectBoyCityWeather(page);
  await expectWeatherFitsAndTouchable(page, "320px 晴天市");

  await switchCityButtonClick(girlButton(page));
  await expectGirlCityWeather(page);
  await expectWeatherFitsAndTouchable(page, "320px 雪夜城");

  // 定位被拒后的较长 role=status 文案在 320px 下也不能撑破卡片。
  await switchCityButtonClick(boyButton(page));
  await expectBoyCityWeather(page);
  await page.getByRole("button", { name: "使用附近天气" }).click();
  await expect(weatherCard(page).getByRole("status")).toContainText(
    "没有获得定位权限",
  );
  await expectWeatherFitsAndTouchable(page, "320px 定位拒绝长提示文案");

  for (const viewport of [
    { width: 568, height: 320 },
    { width: 640, height: 360 },
  ]) {
    await page.setViewportSize(viewport);
    await expectWeatherFitsAndTouchable(
      page,
      `横屏 ${viewport.width}x${viewport.height}`,
    );
  }
});

test("定位权限被拒绝时保留默认天气", async ({ page, context }) => {
  await context.clearPermissions();
  await page.goto("/");
  await page.getByRole("button", { name: "使用附近天气" }).click();

  await expect(weatherCard(page).getByRole("status")).toContainText(
    "没有获得定位权限",
  );
  await expectBoyCityWeather(page);
  await expect(boyButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(girlButton(page)).toHaveAttribute("aria-pressed", "false");
});

test("第三方故障只降级附近天气并保留默认内容，城市切换仍可用", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 66.600123, longitude: 66.600123 });
  await page.goto("/");
  await page.getByRole("button", { name: "使用附近天气" }).click();

  await expect(weatherCard(page).getByRole("status")).toContainText(
    "附近天气暂时不可用",
  );
  await expectBoyCityWeather(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await girlButton(page).click();
  await expectGirlCityWeather(page);
});

test.describe("减少动态效果", () => {
  test.use({ reducedMotion: "reduce" });

  test("天气保留文字和静态场景，切换双城也不运行循环动画", async ({
    page,
    consoleErrors,
  }) => {
    await page.goto("/");
    const scene = page.locator(".weather-scene");
    await expect(scene).toHaveCount(1);
    await expect(scene).toHaveAttribute("data-reduced-motion", "true");
    await expect(scene).toHaveAttribute("data-animated", "false");
    await expect(page.locator(".weather-particle")).toHaveCount(0);
    await expect(page.locator(".weather-static-clear-day")).toHaveCount(1);
    const animations = await scene.evaluate(
      (element) => element.getAnimations({ subtree: true }).length,
    );
    expect(animations).toBe(0);
    await expect(page.locator(".weather-scene-content")).toHaveCSS(
      "animation-name",
      "none",
    );
    await expectBoyCityWeather(page);

    await girlButton(page).click();
    await expectGirlCityWeather(page);
    await expect(scene).toHaveAttribute("data-reduced-motion", "true");
    await expect(scene).toHaveAttribute("data-animated", "false");
    await expect(page.locator(".weather-particle")).toHaveCount(0);
    await expect(page.locator(".weather-static-snow")).toHaveCount(1);
    expect(consoleErrors).toEqual([]);
  });

  test("reduce 切城立即场景与卡片 getAnimations 都为 0、稳态一帧不变并保存静态截图", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(60_000);
    const scene = weatherSceneLocator(page);
    const card = weatherCard(page);
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await expectBoyCityWeather(page);
    await expect(scene).toHaveAttribute("data-reduced-motion", "true");
    expect(await sceneAndCardAnimations(page)).toEqual({ scene: 0, card: 0 });

    await captureWeatherScreenshot(page, "weather-reduce-static-clear-light", {
      condition: "clear",
      day: true,
      theme: "light",
      reduced: true,
    });

    // 男生 -> 女生：切城瞬间到提交完成全程 0 动画。
    await installSwitchAnimationProbe(page);
    await switchCityButtonClick(girlButton(page));
    await expect
      .poll(async () => sceneAndCardAnimations(page))
      .toEqual({ scene: 0, card: 0 });
    await expectGirlCityWeather(page);
    await expect(scene).toHaveAttribute("data-reduced-motion", "true");
    await expect(scene).toHaveAttribute("data-animated", "false");
    expect(await sceneAndCardAnimations(page)).toEqual({ scene: 0, card: 0 });
    const toGirl = await stopSwitchAnimationProbe(page);
    expect(toGirl.samples).toBeGreaterThan(0);
    expect(toGirl.maxScene).toBe(0);
    expect(toGirl.maxCard).toBe(0);
    expect(toGirl.motionEvents).toBe(0);

    // 稳态一帧：跨帧前后动画数、场景 DOM 与卡片布局完全不变。
    await nextAnimationFrames(page, 2);
    const countsBefore = await sceneAndCardAnimations(page);
    const htmlBefore = await scene.evaluate((element) => element.innerHTML);
    const boxBefore = await card.boundingBox();
    await nextAnimationFrames(page, 2);
    const countsAfter = await sceneAndCardAnimations(page);
    const htmlAfter = await scene.evaluate((element) => element.innerHTML);
    const boxAfter = await card.boundingBox();
    expect(countsBefore).toEqual({ scene: 0, card: 0 });
    expect(countsAfter).toEqual({ scene: 0, card: 0 });
    expect(htmlAfter).toBe(htmlBefore);
    expect(boxAfter).toEqual(boxBefore);

    await captureWeatherScreenshot(page, "weather-reduce-static-snow-light", {
      condition: "snow",
      day: false,
      theme: "light",
      reduced: true,
    });

    // 女生 -> 男生同样立即 0 动画，不能只在某一个方向无动画。
    await installSwitchAnimationProbe(page);
    await switchCityButtonClick(boyButton(page));
    expect(await sceneAndCardAnimations(page)).toEqual({ scene: 0, card: 0 });
    await expectBoyCityWeather(page);
    const toBoy = await stopSwitchAnimationProbe(page);
    expect(toBoy.samples).toBeGreaterThan(0);
    expect(toBoy.maxScene).toBe(0);
    expect(toBoy.maxCard).toBe(0);
    expect(toBoy.motionEvents).toBe(0);

    // 深色静态雪夜也留一份代表证据。
    await switchCityButtonClick(girlButton(page));
    await expectGirlCityWeather(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expectGirlCityWeather(page);
    await captureWeatherScreenshot(page, "weather-reduce-static-snow-dark", {
      condition: "snow",
      day: false,
      theme: "dark",
      reduced: true,
    });
    expect(consoleErrors).toEqual([]);
  });
});

test("天气观景窗代表场景截图：桌面/手机晴昼与女生雪夜 light/dark", async ({
  page,
  consoleErrors,
}) => {
  test.setTimeout(60_000);
  const html = page.locator("html");
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(html).toHaveAttribute("data-theme", "light");
  await expectBoyCityWeather(page);
  await captureWeatherScreenshot(page, "weather-clear-day-light", {
    condition: "clear",
    day: true,
    theme: "light",
  });

  await switchCityButtonClick(girlButton(page));
  await expectGirlCityWeather(page);
  await expect(html).toHaveAttribute("data-theme", "light");
  await captureWeatherScreenshot(page, "weather-snow-night-girl-light", {
    condition: "snow",
    day: false,
    theme: "light",
  });

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expectGirlCityWeather(page);
  await captureWeatherScreenshot(page, "weather-snow-night-girl-dark", {
    condition: "snow",
    day: false,
    theme: "dark",
  });
  expect(consoleErrors).toEqual([]);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`${colorScheme === "light" ? "浅色" : "深色"}天气卡没有横向溢出或 axe 违规`, async ({
    page,
  }) => {
    const html = page.locator("html");
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    await expectBoyCityWeather(page);
    await expect(html).toHaveAttribute("data-theme", colorScheme);
    await expectNoHorizontalOverflow(page, "首页天气");
    await expectNoAxeViolations(page);

    await girlButton(page).click();
    await expectGirlCityWeather(page);
    await expect(html).toHaveAttribute("data-theme", colorScheme);
    await expect(page.locator(".weather-scene")).toHaveAttribute(
      "data-day",
      "false",
    );
    await expectNoHorizontalOverflow(page, "切换小予天气后");
    // 切到女生雪夜后（浅色站夜景与深色站雪景两种高难配色）再跑一轮 axe。
    await expectNoAxeViolations(page);
  });
}
