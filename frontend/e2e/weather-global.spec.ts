import type { ElementHandle, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  signIn as loginAs,
} from "./helpers";
import {
  captureWeatherScreenshot,
  expectBackdropCssAnimationsPaused,
  expectBackdropCssAnimationsRunning,
  expectBackdropPhaseAdvancing,
  expectCardRainCssAnimationsPaused,
  expectCardRainCssAnimationsRunning,
  expectRainGlassMounted,
  expectRainLayerCssAdvancing,
  expectSceneCssAnimationsPaused,
  expectSceneCssAnimationsRunning,
  readCardRainStrikerImpactClocks,
  setDocumentHidden,
  switchCityButtonClick,
} from "./weather-helpers";
import {
  NEARBY_COARSE_GRID,
  NEARBY_HEAVY_RAIN_DAY_OVERRIDES,
  NEARBY_HEAVY_RAIN_NIGHT_OVERRIDES,
  NEARBY_LIGHT_RAIN_DAY_OVERRIDES,
  NEARBY_THUNDERSTORM_NIGHT_OVERRIDES,
  boyCityButton,
  captureGlobalWeatherScreenshot,
  clickRealLink,
  expectBackdropFitsAndNotBlocking,
  expectCssClocksContinuous,
  expectGlassExpando,
  expectHomeBoyWeather,
  expectHomeGirlWeather,
  expectNearbyExitWellPlaced,
  expectSceneContainerExpando,
  expectSceneExpando,
  expectSingleGlobalScene,
  girlCityButton,
  globalRainGlass,
  globalWeatherScene,
  installLongIntervalSpy,
  mockGeolocationAndNearby,
  mobileCoreNav,
  nearbyExitButton,
  nearbyExitControls,
  nearbyLocateButton,
  readGlassCssClocks,
  readGlassData,
  readLongIntervalSpy,
  readSceneCssClocks,
  readSceneData,
  tagGlassExpando,
  tagSceneExpando,
  watchWeatherTraffic,
  weatherBackdrop,
  weatherCardRegion,
} from "./weather-global-helpers";

// 全站天气浏览器验收：只在 couple 沙箱运行（文件名不匹配 personal.spec.ts / writing 规则）。
// 全部软导航都通过真实 <Link>（a[href]）点击完成，场景节点经 evaluate 写入 expando token 验证不被重挂。

const GIRL_SNOW_DATA = {
  "data-weather-scene": "snow",
  "data-day": "false",
};

async function expectSceneStillGirlSnow(page: Page) {
  const scene = await expectSingleGlobalScene(page);
  await expect(scene).toHaveAttribute(
    "data-weather-scene",
    GIRL_SNOW_DATA["data-weather-scene"],
  );
  await expect(scene).toHaveAttribute("data-day", GIRL_SNOW_DATA["data-day"]);
  return scene;
}

test.describe("全站天气：软导航保持状态、场景节点与相位", () => {
  test("首页切到女生雪夜，真实 Link 去 /moments 再 /album 再返回：城市、温度地点、场景 data、expando 与动画相位保持", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await expectHomeBoyWeather(page);
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "default",
    );

    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);
    const scene = globalWeatherScene(page);
    await expect(scene).toHaveAttribute("data-paused", "false");
    await expect(scene).toHaveAttribute("data-animated", "true");

    // 写 expando token 到外层场景与内层帧：任何软导航若换节点或重挂 WeatherScene，token 都会消失。
    const token = "global-girl-snow-across-routes";
    await tagSceneExpando(page, token);
    const dataBefore = await readSceneData(page);
    let previousClocks = await readSceneCssClocks(page);
    expect(previousClocks.length).toBeGreaterThan(0);

    // 首页 -> /moments（真实 Link）
    await clickRealLink(page, "/moments");
    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    await expectSceneExpando(page, token);
    await expect.poll(() => readSceneData(page)).toEqual(dataBefore);
    await expect(scene).toHaveAttribute("data-paused", "false");
    let currentClocks = await readSceneCssClocks(page);
    expectCssClocksContinuous(previousClocks, currentClocks);
    previousClocks = currentClocks;

    // /moments -> /album（直接真实 Link）
    await clickRealLink(page, "/album");
    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    await expectSceneExpando(page, token);
    await expect.poll(() => readSceneData(page)).toEqual(dataBefore);
    await expect(scene).toHaveAttribute("data-paused", "false");
    currentClocks = await readSceneCssClocks(page);
    expectCssClocksContinuous(previousClocks, currentClocks);
    previousClocks = currentClocks;

    // /album -> /（真实 Link 返回首页）
    await clickRealLink(page, "/");
    await expectHomeGirlWeather(page);
    await expectSceneExpando(page, token);
    await expect.poll(() => readSceneData(page)).toEqual(dataBefore);
    await expect(scene).toHaveAttribute("data-paused", "false");
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    currentClocks = await readSceneCssClocks(page);
    expectCssClocksContinuous(previousClocks, currentClocks);
    expect(consoleErrors).toEqual([]);
  });

  test("多条软导航与前进后退无额外 default 天气请求，轮询定时器不叠加、不重复创建", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await installLongIntervalSpy(page);
    const traffic = watchWeatherTraffic(page);

    await page.goto("/");
    await expectHomeBoyWeather(page);
    expect(
      traffic.defaultReads,
      "SSR 已提供双城聚合数据，浏览器首屏无需重拉",
    ).toEqual([]);

    // 客户端双城来回切换只消费内存 pair，不发 default 请求。
    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);
    await switchCityButtonClick(boyCityButton(page));
    await expectHomeBoyWeather(page);
    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);
    expect(traffic.defaultReads).toEqual([]);

    // 第一次离开首页到 /moments，在这里测基线定时器（避开首页 LoveTimer 等短周期定时器的挂载/卸载）。
    await clickRealLink(page, "/moments");
    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    const token = "requests-and-timers-stay-single";
    await tagSceneExpando(page, token);

    const baseline = await readLongIntervalSpy(page);
    expect(
      baseline.activeCount,
      "WeatherProvider 应恰好持有一个长周期刷新定时器（15min）",
    ).toBe(1);

    // 非首页之间连续真实 Link 软导航：不能新建（哪怕建了又清）也不能叠加 15min 轮询间隔。
    for (const [path, heading] of [
      ["/album", "照片墙"],
      ["/review", /\d{4} 年度回顾/],
      ["/moments", "点点滴滴"],
    ] as const) {
      await clickRealLink(page, path);
      await expect(
        page.getByRole("heading", { level: 1, name: heading }),
      ).toBeVisible();
      await expectSceneExpando(page, token);
      await expect(globalWeatherScene(page)).toHaveAttribute(
        "data-weather-scene",
        "snow",
      );
      expect(
        await readLongIntervalSpy(page),
        `软导航到 ${path} 后定时器`,
      ).toEqual(baseline);
      expect(traffic.defaultReads).toEqual([]);
      expect(traffic.nearbyRequests).toEqual([]);
    }

    // 浏览器后退 / 前进（popstate 软导航）同样保留状态与场景节点、不拉 default。
    await page.goBack();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/review");
    await expectSceneExpando(page, token);
    await expectSingleGlobalScene(page);
    expect(await readLongIntervalSpy(page)).toEqual(baseline);

    await page.goForward();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/moments");
    await expectSceneExpando(page, token);
    expect(await readLongIntervalSpy(page)).toEqual(baseline);
    expect(traffic.defaultReads).toEqual([]);

    // 回到首页确认 girl 槽位跨上述导航与前进后退后仍然保持。
    await clickRealLink(page, "/");
    await expectHomeGirlWeather(page);
    await expectSceneExpando(page, token);

    // 短等待证明没有延迟叠加出来的额外请求，不做分钟级无意义等待。
    await page.waitForTimeout(1_200);
    expect(traffic.defaultReads).toEqual([]);
    expect(traffic.nearbyRequests).toEqual([]);
    expect(traffic.leakedThirdPartyOrPrecise).toEqual([]);
    expect(await readLongIntervalSpy(page)).toEqual(baseline);
    expect(consoleErrors).toEqual([]);
  });

  test("mock 定位与 nearby 路线后跨路由保持 nearby，点击非首页的全站返回城市恢复选中默认城市", async ({
    page,
    context,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    const traffic = watchWeatherTraffic(page);
    const { nearbyBodies } = await mockGeolocationAndNearby(page, context);

    await page.goto("/");
    await expectHomeBoyWeather(page);
    // 先选中女生城市作为“选中的默认城市槽位”，验证退出附近后回到小予雪夜而不是写死的男生城。
    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);

    await nearbyLocateButton(page).click();
    await expect(nearbyExitButton(page)).toBeVisible();
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
    const card = weatherCardRegion(page);
    await expect(card.locator(".weather-card-place")).toContainText("附近");
    await expect(card.locator(".weather-card-place")).toContainText("小雨");
    await expect(globalWeatherScene(page)).toHaveAttribute(
      "data-weather-scene",
      "rain",
    );

    expect(nearbyBodies, "定位只应向 nearby 路由发一次请求").toHaveLength(1);
    expect(JSON.parse(nearbyBodies[0])).toEqual(NEARBY_COARSE_GRID);
    expect(traffic.nearbyRequests).toHaveLength(1);
    expect(traffic.nearbyRequests[0].method).toBe("POST");
    expect(traffic.defaultReads).toEqual([]);
    expect(traffic.leakedThirdPartyOrPrecise).toEqual([]);

    const token = "nearby-source-persists";
    await tagSceneExpando(page, token);

    // nearby 状态下经真实 Link 连续经过 /moments 与 /album：不显示双城按钮的页面也保持 nearby 与全站返回入口。
    for (const [path, heading] of [
      ["/moments", "点点滴滴"],
      ["/album", "照片墙"],
    ] as const) {
      await clickRealLink(page, path);
      await expect(
        page.getByRole("heading", { level: 1, name: heading }),
      ).toBeVisible();
      await expectSceneExpando(page, token);
      await expect(weatherBackdrop(page)).toHaveAttribute(
        "data-weather-source",
        "nearby",
      );
      await expect(globalWeatherScene(page)).toHaveAttribute(
        "data-weather-scene",
        "rain",
      );
      await expect(nearbyExitButton(page)).toBeVisible();
      await expect(nearbyExitButton(page)).toHaveCount(1);
      expect(traffic.nearbyRequests).toHaveLength(1);
      expect(traffic.defaultReads).toEqual([]);
    }

    // 在 /album（非首页）直接点击全站「返回城市」：恢复选中的女生默认城市，不发新请求。
    await nearbyExitButton(page).click();
    await expect(nearbyExitButton(page)).toBeHidden();
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    await expect(globalWeatherScene(page)).toHaveAttribute(
      "data-weather-scene",
      "snow",
    );
    await expect(globalWeatherScene(page)).toHaveAttribute("data-day", "false");
    // 外层场景容器未换节点（内层帧因条件 key 变化正常换帧，不要求内层 token）。
    await expectSceneContainerExpando(page, token);
    expect(traffic.nearbyRequests).toHaveLength(1);
    expect(traffic.defaultReads).toEqual([]);

    // 回到首页：语义城市、温度地点、aria-pressed 与场景一致。
    await clickRealLink(page, "/");
    await expectHomeGirlWeather(page);
    await expectSceneContainerExpando(page, token);
    await expect(nearbyExitButton(page)).toBeHidden();
    expect(traffic.nearbyRequests).toHaveLength(1);
    expect(traffic.defaultReads).toEqual([]);
    expect(traffic.leakedThirdPartyOrPrecise).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("雨天 nearby 跨真实 Link 去 /moments、/album 保持唯一 scene/glass、expando 与动画时钟，返回默认城市后 glass 消失", async ({
    page,
    context,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    const traffic = watchWeatherTraffic(page);
    const { nearbyBodies } = await mockGeolocationAndNearby(
      page,
      context,
      NEARBY_HEAVY_RAIN_DAY_OVERRIDES,
    );

    await page.goto("/");
    await expectHomeBoyWeather(page);
    // 先选中女生雪夜作为默认城市槽位，验证退出附近后恢复雪夜且 glass 消失。
    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);

    await nearbyLocateButton(page).click();
    await expect(nearbyExitButton(page)).toBeVisible();
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
    const scene = await expectSingleGlobalScene(page);
    await expect(scene).toHaveAttribute("data-weather-scene", "rain");
    await expectRainGlassMounted(page, { force: 3, day: true });
    const groundImpacts = page.locator(".weather-ground-impacts");
    await expect(groundImpacts).toHaveCount(1);
    await expect(groundImpacts).toBeVisible();
    await expect(groundImpacts.locator(".weather-ground-impact")).toHaveCount(
      7,
    );
    await expect(groundImpacts.locator(".weather-ground-striker")).toHaveCount(
      7,
    );
    const weatherCardRainShell = weatherCardRegion(page).locator(
      ".weather-card-rain-shell",
    );
    const weatherCardRain = weatherCardRainShell.locator(".weather-card-rain");
    await expect(weatherCardRainShell).toHaveCount(1);
    await expect(weatherCardRainShell).toHaveAttribute("data-animated", "true");
    await expect(weatherCardRain).toBeVisible();
    await expect(
      weatherCardRain.locator(".weather-card-rain-impact"),
    ).toHaveCount(6);
    await expect(
      weatherCardRain.locator(".weather-card-rain-striker"),
    ).toHaveCount(6);
    await expect(
      weatherCardRain.locator(".weather-card-rain-runoff"),
    ).toHaveCount(2);
    // 壳按 IO 离屏暂停：先保证被测的天气卡壳本身在视口内，再断言其真实 running 与 currentTime 推进。
    await weatherCardRainShell.scrollIntoViewIfNeeded();
    await expect(weatherCardRainShell).toHaveAttribute("data-paused", "false");
    await expectCardRainCssAnimationsRunning(page, weatherCardRainShell);
    await expectRainLayerCssAdvancing(
      page,
      ".weather-card .weather-card-rain-shell .weather-card-rain-impact",
      "天气卡顶缘撞击",
    );
    await expectRainLayerCssAdvancing(
      page,
      ".weather-ground-impacts",
      "非卡片地面撞击",
    );
    expect(nearbyBodies).toHaveLength(1);
    expect(JSON.parse(nearbyBodies[0])).toEqual(NEARBY_COARSE_GRID);

    const sceneToken = "rain-scene-across-routes";
    const glassToken = "rain-glass-across-routes";
    await tagSceneExpando(page, sceneToken);
    await tagGlassExpando(page, glassToken);
    await expectSceneCssAnimationsRunning(page);

    const sceneDataBefore = await readSceneData(page);
    const glassDataBefore = await readGlassData(page);
    let previousSceneClocks = await readSceneCssClocks(page);
    let previousGlassClocks = await readGlassCssClocks(page);
    expect(previousGlassClocks.length).toBeGreaterThan(0);

    const expectRainGlassKept = async () => {
      await expectSingleGlobalScene(page);
      await expect(page.locator(".weather-rain-glass")).toHaveCount(1);
      await expect(globalRainGlass(page)).toHaveCount(1);
      await expect(groundImpacts).toBeVisible();
      await expectSceneExpando(page, sceneToken);
      await expectGlassExpando(page, glassToken);
      await expect.poll(() => readSceneData(page)).toEqual(sceneDataBefore);
      await expect.poll(() => readGlassData(page)).toEqual(glassDataBefore);
      await expect(globalRainGlass(page)).toHaveAttribute(
        "data-paused",
        "false",
      );

      const nextSceneClocks = await readSceneCssClocks(page);
      const nextGlassClocks = await readGlassCssClocks(page);
      expectCssClocksContinuous(previousSceneClocks, nextSceneClocks);
      expectCssClocksContinuous(previousGlassClocks, nextGlassClocks);
      previousSceneClocks = nextSceneClocks;
      previousGlassClocks = nextGlassClocks;
    };

    await clickRealLink(page, "/moments");
    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    await expectRainGlassKept();
    const momentCard = page
      .locator("main a:has(> .weather-card-rain-shell)")
      .first();
    await expect(momentCard).toBeVisible();
    const momentCardShell = momentCard.locator(
      ":scope > .weather-card-rain-shell",
    );
    const momentCardRain = momentCardShell.locator(".weather-card-rain");
    await expect(momentCardShell).toHaveCount(1);
    await expect(momentCardRain).toBeVisible();
    await expect(
      momentCardRain.locator(".weather-card-rain-impact"),
    ).toHaveCount(6);
    await expect(
      momentCardRain.locator(".weather-card-rain-striker"),
    ).toHaveCount(6);
    await momentCardShell.scrollIntoViewIfNeeded();
    await expect(momentCardShell).toHaveAttribute("data-paused", "false");
    await expectCardRainCssAnimationsRunning(page, momentCardShell);
    try {
      await setDocumentHidden(page, true);
      await expectCardRainCssAnimationsPaused(page, momentCardShell);
      await expectBackdropCssAnimationsPaused(page);
    } finally {
      await setDocumentHidden(page, false);
    }
    await expect(momentCardShell).toHaveAttribute("data-paused", "false");
    await expectCardRainCssAnimationsRunning(page, momentCardShell);
    await expectBackdropCssAnimationsRunning(page);

    await clickRealLink(page, "/album");
    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    await expectRainGlassKept();

    // 在非首页直接点击全站返回城市：恢复选中的女生雪夜默认城市，glass 立即卸载。
    await nearbyExitButton(page).click();
    await expect(nearbyExitButton(page)).toBeHidden();
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    await expect(globalWeatherScene(page)).toHaveAttribute(
      "data-weather-scene",
      "snow",
    );
    await expect(page.locator(".weather-rain-glass")).toHaveCount(0);
    await expect(groundImpacts).toHaveCount(0);
    await expect(page.locator(".weather-card-rain:visible")).toHaveCount(0);
    await expectSceneContainerExpando(page, sceneToken);

    // 默认晴天（clear）同样不挂载 glass。
    await clickRealLink(page, "/");
    await expectHomeGirlWeather(page);
    await switchCityButtonClick(boyCityButton(page));
    await expectHomeBoyWeather(page);
    await expect(page.locator(".weather-rain-glass")).toHaveCount(0);

    expect(traffic.nearbyRequests).toHaveLength(1);
    expect(traffic.defaultReads).toEqual([]);
    expect(traffic.leakedThirdPartyOrPrecise).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("全站天气：打印媒体与减少动态效果", () => {
  test("附近模式下 /review 在 print 媒体隐藏 .weather-backdrop 与 controls、保留正文，恢复 screen 后重现", async ({
    page,
    context,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await mockGeolocationAndNearby(page, context);
    await page.goto("/");
    await expectHomeBoyWeather(page);

    await nearbyLocateButton(page).click();
    await expect(nearbyExitButton(page)).toBeVisible();

    await clickRealLink(page, "/review");
    const heading = page.getByRole("heading", {
      level: 1,
      name: /\d{4} 年度回顾/,
    });
    await expect(heading).toBeVisible();
    await expect(nearbyExitControls(page)).toBeVisible();

    // screen 下背板与附近控制层都在场（且数量确定），保证后面的 print 断言不是对空元素真空通过。
    await expect(weatherBackdrop(page)).toHaveCount(1);
    await expect(weatherBackdrop(page)).toBeVisible();
    await expect(globalWeatherScene(page)).toHaveCount(1);
    await expect(globalWeatherScene(page)).toBeVisible();
    await expect(nearbyExitControls(page)).toHaveCount(1);
    await expect(nearbyExitButton(page)).toHaveCount(1);
    await expect(nearbyExitButton(page)).toBeVisible();

    await page.emulateMedia({ media: "print" });
    await expect(weatherBackdrop(page)).toBeHidden();
    await expect(globalWeatherScene(page)).toBeHidden();
    await expect(nearbyExitControls(page)).toBeHidden();
    await expect(nearbyExitButton(page)).toBeHidden();
    // /review 页本身不渲染首页天气卡、切城轨道、附近定位按钮或卡片雨壳：显式断言 count 0，不用 toBeHidden 真空兜底。
    for (const selector of [
      ".weather-city-switch",
      ".weather-nearby",
      ".weather-card",
      ".weather-card-rain-shell",
    ]) {
      await expect(page.locator(selector)).toHaveCount(0);
    }
    // 年度回顾正文与统计表在打印下照常可读。
    await expect(heading).toBeVisible();
    await expect(page.locator("main dl").first()).toBeVisible();

    await page.emulateMedia({ media: "screen" });
    await expect(weatherBackdrop(page)).toBeVisible();
    await expect(globalWeatherScene(page)).toBeVisible();
    await expect(nearbyExitControls(page)).toBeVisible();
    await expect(nearbyExitButton(page)).toBeVisible();
    await expect(globalWeatherScene(page)).toHaveAttribute(
      "data-weather-scene",
      "rain",
    );
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
    await expectSingleGlobalScene(page);
    await expectNoHorizontalOverflow(page, "恢复 screen 后的 /review");
    expect(consoleErrors).toEqual([]);
  });

  test("首页雨天 screen 下切城/附近按钮/卡片雨壳可见，print 隐藏并保留 .weather-card 天气正文，恢复 screen 重现", async ({
    page,
    context,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await mockGeolocationAndNearby(
      page,
      context,
      NEARBY_HEAVY_RAIN_DAY_OVERRIDES,
    );
    await page.goto("/");
    await expectHomeBoyWeather(page);

    await nearbyLocateButton(page).click();
    await expect(nearbyExitButton(page)).toBeVisible();
    await expect(globalWeatherScene(page)).toHaveAttribute(
      "data-weather-scene",
      "rain",
    );

    const citySwitch = page.locator(".weather-city-switch");
    const nearbyButton = page.locator("button.weather-nearby");
    const weatherCard = weatherCardRegion(page);
    const cardRainShell = weatherCard.locator(".weather-card-rain-shell");
    const allCardRainShells = page.locator(".weather-card-rain-shell");

    // screen 基准：切城容器与两个按钮、附近按钮、卡片雨壳与天气卡都真实存在且可见（count > 0）。
    await expect(citySwitch).toHaveCount(1);
    await expect(citySwitch).toBeVisible();
    await expect(boyCityButton(page)).toBeVisible();
    await expect(girlCityButton(page)).toBeVisible();
    await expect(nearbyButton).toHaveCount(1);
    await expect(nearbyButton).toBeVisible();
    await expect(weatherCard).toHaveCount(1);
    await expect(weatherCard).toBeVisible();
    await expect(cardRainShell).toHaveCount(1);
    await cardRainShell.scrollIntoViewIfNeeded();
    await expect(cardRainShell).toBeVisible();
    const totalShellCount = await allCardRainShells.count();
    expect(totalShellCount).toBeGreaterThanOrEqual(1);

    await page.emulateMedia({ media: "print" });

    // 节点数量不变，仍由 CSS print 规则隐藏（非 React 卸载），toBeHidden 非真空断言。
    await expect(citySwitch).toHaveCount(1);
    await expect(citySwitch).toBeHidden();
    await expect(nearbyButton).toHaveCount(1);
    await expect(nearbyButton).toBeHidden();
    await expect(cardRainShell).toHaveCount(1);
    await expect(cardRainShell).toBeHidden();
    await expect(allCardRainShells).toHaveCount(totalShellCount);
    for (const shell of await allCardRainShells.all()) {
      await expect(shell).toBeHidden();
    }
    await expect(weatherBackdrop(page)).toBeHidden();
    await expect(nearbyExitButton(page)).toBeHidden();

    // .weather-card 天气信息正文在 print 下保持可见可读。
    await expect(weatherCard).toBeVisible();
    await expect(weatherCard.locator(".weather-card-place")).toBeVisible();
    await expect(weatherCard.locator(".weather-card-place")).toContainText(
      "附近",
    );
    await expect(weatherCard.locator(".weather-card-place")).toContainText(
      "强阵雨",
    );
    await expect(
      weatherCard.locator(".weather-temperature-value"),
    ).toBeVisible();
    await expect(weatherCard.locator(".weather-temperature-value")).toHaveText(
      /^17\s*°$/,
    );
    await expect(weatherCard.locator(".weather-card-details")).toBeVisible();
    await expect(weatherCard.locator(".weather-card-details")).toContainText(
      "湿度",
    );

    await page.emulateMedia({ media: "screen" });
    await expect(citySwitch).toBeVisible();
    await expect(boyCityButton(page)).toBeVisible();
    await expect(girlCityButton(page)).toBeVisible();
    await expect(nearbyButton).toHaveCount(1);
    await expect(nearbyButton).toBeVisible();
    await expect(weatherCard).toBeVisible();
    await expect(cardRainShell).toHaveCount(1);
    await expect(cardRainShell).toBeVisible();
    await expect(nearbyExitButton(page)).toBeVisible();
    await expect(weatherBackdrop(page)).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test.describe("减少动态效果", () => {
    test.use({ reducedMotion: "reduce" });

    test("reduce 下切城与跨路由软导航始终静态无动画，且保持同一静态场景节点", async ({
      page,
      consoleErrors,
    }) => {
      test.setTimeout(90_000);
      await page.goto("/");
      const scene = await expectSingleGlobalScene(page);
      await expect(scene).toHaveAttribute("data-reduced-motion", "true");
      await expect(scene).toHaveAttribute("data-animated", "false");
      await expect(scene.locator(".weather-particle")).toHaveCount(0);
      await expect(scene.locator(".weather-static-clear-day")).toHaveCount(1);
      await expect
        .poll(() =>
          scene.evaluate(
            (element) => element.getAnimations({ subtree: true }).length,
          ),
        )
        .toBe(0);
      await expectHomeBoyWeather(page);

      await switchCityButtonClick(girlCityButton(page));
      await expectHomeGirlWeather(page);
      await expect(scene).toHaveAttribute("data-reduced-motion", "true");
      await expect(scene).toHaveAttribute("data-animated", "false");
      await expect(scene.locator(".weather-static-snow")).toHaveCount(1);

      const token = "reduce-static-scene-node";
      await tagSceneExpando(page, token);

      const expectStaticSnowRoute = async () => {
        await expectSingleGlobalScene(page);
        await expectSceneExpando(page, token);
        await expect(globalWeatherScene(page)).toHaveAttribute(
          "data-weather-scene",
          "snow",
        );
        await expect(globalWeatherScene(page)).toHaveAttribute(
          "data-day",
          "false",
        );
        await expect(globalWeatherScene(page)).toHaveAttribute(
          "data-reduced-motion",
          "true",
        );
        await expect(globalWeatherScene(page)).toHaveAttribute(
          "data-animated",
          "false",
        );
        await expect(
          globalWeatherScene(page).locator(".weather-particle"),
        ).toHaveCount(0);
        await expect
          .poll(() =>
            globalWeatherScene(page).evaluate(
              (element) => element.getAnimations({ subtree: true }).length,
            ),
          )
          .toBe(0);
      };

      await clickRealLink(page, "/moments");
      await expect(
        page.getByRole("heading", { level: 1, name: "点点滴滴" }),
      ).toBeVisible();
      await expectStaticSnowRoute();

      await clickRealLink(page, "/album");
      await expect(
        page.getByRole("heading", { level: 1, name: "照片墙" }),
      ).toBeVisible();
      await expectStaticSnowRoute();

      await clickRealLink(page, "/");
      await expectHomeGirlWeather(page);
      await expectStaticSnowRoute();
      expect(consoleErrors).toEqual([]);
    });

    test("reduce 雨天 nearby 不挂载 glass，backdrop getAnimations 为 0 并保存 weather-rain-reduce-static", async ({
      page,
      context,
      consoleErrors,
    }) => {
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: "light" });
      await mockGeolocationAndNearby(
        page,
        context,
        NEARBY_HEAVY_RAIN_DAY_OVERRIDES,
      );
      await page.goto("/");
      await expectHomeBoyWeather(page);

      await nearbyLocateButton(page).click();
      await expect(nearbyExitButton(page)).toBeVisible();
      await expect(weatherBackdrop(page)).toHaveAttribute(
        "data-weather-source",
        "nearby",
      );
      const scene = await expectSingleGlobalScene(page);
      await expect(scene).toHaveAttribute("data-weather-scene", "rain");
      await expect(scene).toHaveAttribute("data-weather-force", "3");
      await expect(scene).toHaveAttribute("data-reduced-motion", "true");
      await expect(scene).toHaveAttribute("data-animated", "false");
      await expect(page.locator(".weather-rain-glass")).toHaveCount(0);
      await expect(page.locator(".weather-ground-impacts")).toHaveCount(0);
      await expect(page.locator(".weather-card-rain:visible")).toHaveCount(0);
      await expect(scene.locator(".weather-particle")).toHaveCount(0);
      await expect
        .poll(() =>
          weatherBackdrop(page).evaluate(
            (element) => element.getAnimations({ subtree: true }).length,
          ),
        )
        .toBe(0);

      await captureWeatherScreenshot(page, "weather-rain-reduce-static", {
        condition: "rain",
        day: true,
        force: 3,
        theme: "light",
        reduced: true,
      });

      await clickRealLink(page, "/moments");
      await expect(
        page.getByRole("heading", { level: 1, name: "点点滴滴" }),
      ).toBeVisible();
      await expectSingleGlobalScene(page);
      await expect(page.locator(".weather-rain-glass")).toHaveCount(0);
      await expect
        .poll(() =>
          weatherBackdrop(page).evaluate(
            (element) => element.getAnimations({ subtree: true }).length,
          ),
        )
        .toBe(0);
      expect(consoleErrors).toEqual([]);
    });
  });
});

test.describe("全站天气：专注界面暂停", () => {
  test("窄屏导航抽屉打开时全屏天气动画暂停，关闭后从原场景恢复", async ({
    page,
    consoleErrors,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expectSingleGlobalScene(page);
    await expectSceneCssAnimationsRunning(page);

    await page.getByRole("button", { name: "打开导航菜单" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectSceneCssAnimationsPaused(page);

    await page.getByRole("button", { name: "关闭导航菜单" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expectSceneCssAnimationsRunning(page);
    await expectSingleGlobalScene(page);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("全站天气：视口溢出、点击穿透与附近返回按钮触控布局", () => {
  test("桌面 1440：首页、/moments、/album 无横向溢出且全局场景不遮挡真实点击", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    await expectBackdropFitsAndNotBlocking(page, "桌面 1440 首页");
    // 真实点击首页城市切换按钮，证明背板在视觉底层不吞点击。
    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);

    await clickRealLink(page, "/moments");
    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    await expectBackdropFitsAndNotBlocking(page, "桌面 1440 /moments");
    const firstMomentLink = page.locator("main a[href^='/moments/']").first();
    await expect(firstMomentLink).toBeVisible();
    // trial click 走完整 actionability 与命中目标检测但不触发跳转。
    await firstMomentLink.click({ trial: true });

    await clickRealLink(page, "/album");
    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    await expectBackdropFitsAndNotBlocking(page, "桌面 1440 /album");
    const firstTile = page.locator(".album-grid > li a").first();
    await expect(firstTile).toBeVisible();
    await firstTile.click({ trial: true });

    await clickRealLink(page, "/");
    await expectHomeGirlWeather(page);
    await expectBackdropFitsAndNotBlocking(page, "桌面 1440 返回首页");
    expect(consoleErrors).toEqual([]);
  });

  test("手机 390x844：首页、/moments、/album 不溢出且场景不挡点击；附近返回按钮 >=44px 且不撞移动底栏", async ({
    page,
    context,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await mockGeolocationAndNearby(page, context);

    await page.goto("/");
    await expectHomeBoyWeather(page);
    await expect(mobileCoreNav(page)).toBeVisible();
    await expectBackdropFitsAndNotBlocking(page, "手机 390x844 首页");

    await nearbyLocateButton(page).click();
    await expect(nearbyExitButton(page)).toBeVisible();
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
    await expectNearbyExitWellPlaced(page, "手机 390x844 首页 nearby");

    await clickRealLink(page, "/moments");
    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    await expectBackdropFitsAndNotBlocking(page, "手机 390x844 /moments");
    await expect(nearbyExitButton(page)).toBeVisible();
    await expectNearbyExitWellPlaced(page, "手机 390x844 /moments nearby");

    await clickRealLink(page, "/album");
    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    await expectBackdropFitsAndNotBlocking(page, "手机 390x844 /album");
    await expect(nearbyExitButton(page)).toBeVisible();
    await expectNearbyExitWellPlaced(page, "手机 390x844 /album nearby");

    // 在手机上真实点击附近返回按钮：既能点到（不被底栏挡），也立即恢复默认城市场景。
    await nearbyExitButton(page).click();
    await expect(nearbyExitButton(page)).toBeHidden();
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    await expect(globalWeatherScene(page)).toHaveAttribute(
      "data-weather-scene",
      "clear",
    );
    await expectBackdropFitsAndNotBlocking(page, "手机 390x844 返回默认城市后");
    expect(consoleErrors).toEqual([]);
  });
});

function cssColorAlpha(color: string): number {
  const value = color.trim();
  if (value === "transparent") return 0;
  const rgba = /^rgba\([^)]*,\s*([\d.]+)\s*\)$/.exec(value);
  if (rgba) return Number.parseFloat(rgba[1]);
  if (value.startsWith("rgb(")) return 1;
  if (value.startsWith("color(")) {
    const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(value);
    if (slash) {
      const parsed = Number.parseFloat(slash[1]);
      return slash[2] === "%" ? parsed / 100 : parsed;
    }
    return 1;
  }
  return 1;
}

test.describe("全站天气：后台路由与表单可读性", () => {
  test("登录后后台 admin 路由保持单场景与选中天气，天气设置表单可读且不被场景遮挡", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    // 复用现有 signIn 登录助手（走真实 /api/v1/auth/login + CSRF，不绕过认证、不伪造会话）。
    await loginAs(page, "boy");
    const me = await (await page.request.get("/api/v1/me")).json();
    expect(me.authenticated, "接口登录应建立真实会话").toBe(true);

    await page.goto("/");
    await expectHomeBoyWeather(page);
    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);

    const token = "admin-routes-keep-scene";
    await tagSceneExpando(page, token);

    // 真实 Link 从站点进入 /admin（窄屏下由真实导航抽屉里的 <a href="/admin"> 完成）。
    await clickRealLink(page, "/admin");
    await expect(
      page.getByRole("heading", { name: "总览" }).first(),
    ).toBeVisible();
    await expectSceneStillGirlSnow(page);
    await expectSceneExpando(page, token);
    await expectNoHorizontalOverflow(page, "后台总览");

    // 后台内部真实 Link 软导航到站点设置。
    await clickRealLink(page, "/admin/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "站点设置" }),
    ).toBeVisible();
    await expectSceneStillGirlSnow(page);
    await expectSceneExpando(page, token);

    const form = page.getByRole("form", { name: "天气与氛围" });
    await expect(form).toBeVisible();
    const boyInput = form.getByLabel("男生城市", { exact: true });
    const girlInput = form.getByLabel("女生城市", { exact: true });
    const intensity = form.getByLabel("动画强度", { exact: true });
    const enabledToggle = form.getByLabel("启用全站天气", { exact: true });
    await expect(boyInput).toBeVisible();
    await expect(boyInput).toHaveValue("晴天市");
    await expect(girlInput).toBeVisible();
    await expect(girlInput).toHaveValue("雪夜城");
    await expect(intensity).toBeVisible();
    await expect(enabledToggle).toBeVisible();

    // 只读可读性检查：输入框表面接近不透明、字号可读、文字与背景不同色，且 trial click / 焦点不被天气层挡住。
    for (const control of [boyInput, girlInput, intensity]) {
      const style = await control.evaluate((element) => {
        const computed = getComputedStyle(element);
        return {
          backgroundColor: computed.backgroundColor,
          color: computed.color,
          fontSize: Number.parseFloat(computed.fontSize),
        };
      });
      expect(
        cssColorAlpha(style.backgroundColor),
        `控件背景 ${style.backgroundColor} 应足够不透明以盖住背后动态场景`,
      ).toBeGreaterThanOrEqual(0.85);
      expect(style.fontSize).toBeGreaterThanOrEqual(12);
      expect(style.color).not.toBe(style.backgroundColor);
      await control.click({ trial: true });
    }
    await boyInput.focus();
    await expect(boyInput).toBeFocused();
    await expect(boyInput).toHaveValue("晴天市");

    await expectNoAxeViolations(page);
    await expectNoHorizontalOverflow(page, "后台站点设置");

    // 通过「查看站点」真实 Link 回到首页：跨站点壳层 -> 后台 -> 站点壳层后天气状态与场景实例仍在。
    await clickRealLink(page, "/");
    await expectHomeGirlWeather(page);
    await expectSceneExpando(page, token);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("全站天气：拟真雨天代表场景", () => {
  const scenarios = [
    {
      name: "轻雨白天",
      slug: "weather-rain-light-day",
      condition: "rain",
      force: 1,
      day: true,
      theme: "light",
      overrides: NEARBY_LIGHT_RAIN_DAY_OVERRIDES,
    },
    {
      name: "强雨夜晚",
      slug: "weather-rain-heavy-night",
      condition: "rain",
      force: 3,
      day: false,
      theme: "dark",
      overrides: NEARBY_HEAVY_RAIN_NIGHT_OVERRIDES,
    },
    {
      name: "雷暴夜晚",
      slug: "weather-thunderstorm-night",
      condition: "thunderstorm",
      force: 2,
      day: false,
      theme: "dark",
      overrides: NEARBY_THUNDERSTORM_NIGHT_OVERRIDES,
    },
  ] as const;

  for (const scenario of scenarios) {
    test(`${scenario.name}的雨丝、撞击与玻璃水滴可读且保存自然相位截图`, async ({
      page,
      context,
      consoleErrors,
    }) => {
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: scenario.theme });
      await mockGeolocationAndNearby(page, context, scenario.overrides);
      await page.goto("/");
      await expectHomeBoyWeather(page);

      await nearbyLocateButton(page).click();
      const scene = await expectSingleGlobalScene(page);
      await expect(scene).toHaveAttribute(
        "data-weather-scene",
        scenario.condition,
      );
      await expect(scene).toHaveAttribute(
        "data-weather-force",
        String(scenario.force),
      );
      await expect(scene).toHaveAttribute("data-day", String(scenario.day));
      await expectRainGlassMounted(page, {
        force: scenario.force,
        day: scenario.day,
      });
      await expect(page.locator(".weather-ground-impacts")).toBeVisible();
      const scenarioCardShell = weatherCardRegion(page).locator(
        ".weather-card-rain-shell",
      );
      await expect(scenarioCardShell).toHaveCount(1);
      await expect(
        scenarioCardShell.locator(".weather-card-rain"),
      ).toBeVisible();
      await scenarioCardShell.scrollIntoViewIfNeeded();
      await expect(scenarioCardShell).toHaveAttribute("data-paused", "false");
      await expectCardRainCssAnimationsRunning(page, scenarioCardShell);
      await expectNoHorizontalOverflow(page, scenario.name);
      await expectNoAxeViolations(page);
      await captureGlobalWeatherScreenshot(page, scenario.slug, {
        condition: scenario.condition,
        force: scenario.force,
        day: scenario.day,
        theme: scenario.theme,
      });

      if (scenario.slug === "weather-rain-heavy-night") {
        await clickRealLink(page, "/moments");
        await expect(
          page.getByRole("heading", { level: 1, name: "点点滴滴" }),
        ).toBeVisible();
        await captureGlobalWeatherScreenshot(
          page,
          "weather-rain-heavy-night-moments",
          {
            condition: scenario.condition,
            force: scenario.force,
            day: scenario.day,
            theme: scenario.theme,
          },
        );
      }
      expect(consoleErrors).toEqual([]);
    });
  }
});

test.describe("全站天气：代表页面截图", () => {
  test("保存首页、moments、album、登录、后台代表截图，文件名以 weather-global- 开头", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: "light" });

    // 未登录先拍登录页：登录后访问 /login 会被服务端重定向走，所以顺序先登录页。
    await page.goto("/login");
    await expect(page.getByLabel("登录名")).toBeVisible();
    await expect(page.getByLabel("口令", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "进入后台" })).toBeVisible();
    await captureGlobalWeatherScreenshot(page, "weather-global-login", {
      theme: "light",
    });

    // 从登录页 Brand 的真实 <Link href="/"> 软导航回首页。
    await clickRealLink(page, "/");
    await expectHomeBoyWeather(page);
    await captureGlobalWeatherScreenshot(page, "weather-global-home", {
      condition: "clear",
      day: true,
      theme: "light",
    });

    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);

    await clickRealLink(page, "/moments");
    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    await expectSceneStillGirlSnow(page);
    await captureGlobalWeatherScreenshot(page, "weather-global-moments", {
      condition: "snow",
      day: false,
      theme: "light",
    });

    await clickRealLink(page, "/album");
    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    await expectSceneStillGirlSnow(page);
    await captureGlobalWeatherScreenshot(page, "weather-global-album", {
      condition: "snow",
      day: false,
      theme: "light",
    });

    // 登录只是前提，走现有 signIn 助手；随后硬加载一次 /admin 让 SSR 布局读到新会话 Cookie。
    await loginAs(page, "boy");
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "总览" }).first(),
    ).toBeVisible();
    await captureGlobalWeatherScreenshot(page, "weather-global-admin", {
      theme: "light",
    });
    expect(consoleErrors).toEqual([]);
  });

  test("保存深色主题的首页、moments、album、登录和后台，复核昼夜场景与纸面", async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: "dark" });

    await page.goto("/login");
    await expect(page.getByLabel("登录名")).toBeVisible();
    await captureGlobalWeatherScreenshot(page, "weather-global-login-dark", {
      theme: "dark",
    });

    await clickRealLink(page, "/");
    await expectHomeBoyWeather(page);
    await captureGlobalWeatherScreenshot(page, "weather-global-home-dark", {
      condition: "clear",
      day: true,
      theme: "dark",
    });

    await switchCityButtonClick(girlCityButton(page));
    await expectHomeGirlWeather(page);

    await clickRealLink(page, "/moments");
    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    await expectSceneStillGirlSnow(page);
    await captureGlobalWeatherScreenshot(page, "weather-global-moments-dark", {
      condition: "snow",
      day: false,
      theme: "dark",
    });

    await clickRealLink(page, "/album");
    await expect(
      page.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeVisible();
    await expectSceneStillGirlSnow(page);
    await captureGlobalWeatherScreenshot(page, "weather-global-album-dark", {
      condition: "snow",
      day: false,
      theme: "dark",
    });

    await loginAs(page, "boy");
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "总览" }).first(),
    ).toBeVisible();
    await captureGlobalWeatherScreenshot(page, "weather-global-admin-dark", {
      theme: "dark",
    });
    expect(consoleErrors).toEqual([]);
  });
});

type LayerLifecycleSummary = {
  added: Record<string, number>;
  removed: Record<string, number>;
  maxCount: Record<string, number>;
  currentCount: Record<string, number>;
};

const LIFECYCLE_PROBE_SELECTORS = [
  ".weather-scene",
  ".weather-scene-frame",
  ".weather-ground-impacts",
  ".weather-rain-glass",
  ".weather-card-rain-shell",
] as const;

declare global {
  interface Window {
    __weatherLayerLifecycleProbe?: {
      read: () => LayerLifecycleSummary;
      stop: () => LayerLifecycleSummary;
    };
  }
}

/**
 * 在 DOM 层安装 MutationObserver 计数探针：记录每次新增/移除的根层节点数与采样到的最大并存数。
 * 即使重复挂载/迟到卸载只发生在一瞬间，也无法靠事后单次 count 检查漏掉。
 */
async function installLayerLifecycleProbe(page: Page) {
  await page.evaluate((selectors) => {
    const countInNode = (node: Node, selector: string): number => {
      if (!(node instanceof Element)) return 0;
      return (
        (node.matches(selector) ? 1 : 0) +
        node.querySelectorAll(selector).length
      );
    };
    const currentCounts = () => {
      const counts: Record<string, number> = {};
      for (const selector of selectors) {
        counts[selector] = document.querySelectorAll(selector).length;
      }
      return counts;
    };
    const state = {
      added: {} as Record<string, number>,
      removed: {} as Record<string, number>,
      maxCount: currentCounts(),
    };
    for (const selector of selectors) {
      state.added[selector] = 0;
      state.removed[selector] = 0;
    }
    const sampleMax = () => {
      const counts = currentCounts();
      for (const selector of selectors) {
        state.maxCount[selector] = Math.max(
          state.maxCount[selector],
          counts[selector],
        );
      }
    };
    const read = (): LayerLifecycleSummary => ({
      added: { ...state.added },
      removed: { ...state.removed },
      maxCount: { ...state.maxCount },
      currentCount: currentCounts(),
    });
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          for (const selector of selectors) {
            state.added[selector] += countInNode(node, selector);
          }
        }
        for (const node of record.removedNodes) {
          for (const selector of selectors) {
            state.removed[selector] += countInNode(node, selector);
          }
        }
      }
      sampleMax();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.__weatherLayerLifecycleProbe = {
      read,
      stop: () => {
        sampleMax();
        observer.disconnect();
        return read();
      },
    };
  }, LIFECYCLE_PROBE_SELECTORS);
}

async function stopLayerLifecycleProbe(page: Page) {
  return page.evaluate(() => {
    const summary = window.__weatherLayerLifecycleProbe!.stop();
    delete window.__weatherLayerLifecycleProbe;
    return summary;
  });
}

type NodeExitSnapshot = {
  connected: boolean;
  opacity: number;
  attrs: Record<string, string | null>;
  rainAngle: string | null;
};

async function readNodeExitSnapshot(
  handle: ElementHandle<Element>,
  attrNames: readonly string[],
): Promise<NodeExitSnapshot> {
  return handle.evaluate(
    (el, names) => {
      const attrs: Record<string, string | null> = {};
      for (const name of names) attrs[name] = el.getAttribute(name);
      return {
        connected: el.isConnected,
        opacity: Number(getComputedStyle(el).opacity),
        attrs,
        rainAngle:
          el instanceof HTMLElement
            ? el.style.getPropertyValue("--rain-angle") || null
            : null,
      };
    },
    [...attrNames] as string[],
  );
}

type ExitProbeBaselines = {
  ground: Record<string, string>;
  glass: Record<string, string>;
  shell: Record<string, string>;
  rainFrame: Record<string, string>;
  rainAngle: string;
};

/**
 * 切换前一次性在页内登记被跟踪的原节点引用与旧属性基线（scene/rainFrame/ground/glass/shell），
 * 供切换后的单次页内采样直接复用，避免在 0.85s 退出窗口内反复跨进程取句柄/查属性。
 */
async function registerExitProbeNodes(
  page: Page,
  baselines: ExitProbeBaselines,
  attrNames: readonly string[],
) {
  await page.evaluate(
    ({ expected, layerAttrNames }) => {
      const q = <T extends Element = HTMLElement>(selector: string) => {
        const el = document.querySelector<T>(selector);
        if (!el) throw new Error(`退出采样登记找不到节点：${selector}`);
        return el;
      };
      const scene = q(".weather-scene");
      const ground = q(".weather-backdrop > .weather-ground-impacts");
      const glass = q(".weather-backdrop > .weather-rain-glass");
      const shell = q('[aria-label="当前天气"] .weather-card-rain-shell');
      const rainFrame = q('.weather-scene-frame[data-scene-condition="rain"]');
      (
        window as unknown as {
          __weatherExitProbe?: {
            nodes: Record<string, Element>;
            expected: ExitProbeBaselines;
            layerAttrNames: string[];
            frameAttrNames: string[];
          };
        }
      ).__weatherExitProbe = {
        nodes: { scene, rainFrame, ground, glass, shell },
        expected,
        layerAttrNames: [...layerAttrNames],
        frameAttrNames: Object.keys(expected.rainFrame),
      };
    },
    { expected: baselines, layerAttrNames: [...attrNames] as string[] },
  );
}

/**
 * 雨→雪退出窗口合并采样：只花 1 次页内 evaluate 往返，在同一页内先核对初始提交与旧 data-*，
 * 再用 rAF 连续采样到 4 个退出层同时 opacity<1 并进一步下降（条件达成立即返回，带 500ms 墙钟上限兜底）。
 * 每一帧都检查节点仍连接、旧 data-* 与玻璃风场不变、scene 为唯一 snow 根，任一帧违反立即失败返回。
 */
async function expectExitLayersFadeInPageSnapshots(page: Page) {
  const result = await page.evaluate(() => {
    const probe = (
      window as unknown as {
        __weatherExitProbe: {
          nodes: Record<string, Element>;
          expected: ExitProbeBaselines;
          layerAttrNames: string[];
          frameAttrNames: string[];
        };
      }
    ).__weatherExitProbe;
    const { nodes, expected, layerAttrNames, frameAttrNames } = probe;
    const layerKeys = ["rainFrame", "ground", "glass", "shell"] as const;
    const attrKeysFor = (key: string) =>
      key === "rainFrame" ? frameAttrNames : layerAttrNames;

    const readLayer = (key: string) => {
      const el = nodes[key]!;
      const names = attrKeysFor(key);
      const attrs: Record<string, string | null> = {};
      for (const name of names) attrs[name] = el.getAttribute(name);
      const exp = (
        expected as unknown as Record<string, Record<string, string>>
      )[key]!;
      const attrsOk = names.every((name) => attrs[name] === exp[name]);
      return {
        connected: el.isConnected,
        opacity: Number(getComputedStyle(el).opacity),
        attrsOk,
        rainAngleOk:
          key !== "glass" ||
          (el as HTMLElement).style.getPropertyValue("--rain-angle") ===
            expected.rainAngle,
      };
    };

    const takeSnapshot = () => {
      const layers = Object.fromEntries(
        layerKeys.map((key) => [key, readLayer(key)]),
      ) as Record<
        string,
        {
          connected: boolean;
          opacity: number;
          attrsOk: boolean;
          rainAngleOk: boolean;
        }
      >;
      const ground = nodes.ground!;
      const structureOk =
        nodes.scene!.isConnected &&
        nodes.scene!.getAttribute("data-weather-scene") === "snow" &&
        nodes.scene!.getAttribute("data-day") === "false" &&
        document.querySelectorAll(".weather-scene").length === 1 &&
        document.querySelectorAll(".weather-ground-impacts").length === 1 &&
        document.querySelectorAll(".weather-rain-glass").length === 1 &&
        document.querySelectorAll(
          '[aria-label="当前天气"] .weather-card-rain-shell',
        ).length === 1 &&
        document.querySelectorAll(
          '.weather-scene-frame[data-scene-condition="rain"]',
        ).length === 1 &&
        Boolean(
          ground.previousElementSibling?.classList.contains("weather-scene") &&
          ground.nextElementSibling?.classList.contains("weather-rain-glass"),
        );
      const invariantsOk = layerKeys.every((key) => {
        const l = layers[key]!;
        return l.connected && l.attrsOk && l.rainAngleOk;
      });
      return { layers, structureOk, invariantsOk };
    };

    return new Promise<{
      initialOk: boolean;
      structureStable: boolean;
      invariantsStable: boolean;
      fadeStarted: boolean;
      fadeDecreased: boolean;
      samples: number;
      elapsedMs: number;
      finalOpacities: Record<string, number>;
    }>((resolve) => {
      const startMs = performance.now();
      let samples = 0;
      let structureStable = true;
      let invariantsStable = true;
      let baselines: Record<string, number> | null = null;
      let fadeStarted = false;
      let fadeDecreased = false;

      const observe = () => {
        const snap = takeSnapshot();
        samples += 1;
        if (!snap.structureOk) structureStable = false;
        if (!snap.invariantsOk) invariantsStable = false;
        return snap;
      };

      const initial = observe();
      const initialOk = initial.structureOk && initial.invariantsOk;
      let last = initial;

      const finish = () => {
        resolve({
          initialOk,
          structureStable,
          invariantsStable,
          fadeStarted,
          fadeDecreased,
          samples,
          elapsedMs: performance.now() - startMs,
          finalOpacities: Object.fromEntries(
            layerKeys.map((key) => [key, last.layers[key]!.opacity]),
          ),
        });
      };

      const step = () => {
        last = observe();
        if (!structureStable || !invariantsStable) {
          finish();
          return;
        }

        if (
          !baselines &&
          layerKeys.every((key) => last.layers[key]!.opacity < 1)
        ) {
          baselines = Object.fromEntries(
            layerKeys.map((key) => [key, last.layers[key]!.opacity]),
          );
          fadeStarted = true;
        } else if (
          baselines &&
          layerKeys.every((key) => last.layers[key]!.opacity < baselines![key]!)
        ) {
          fadeDecreased = true;
          finish();
          return;
        }

        // 条件未达成时的采样上限：500ms 墙钟或 30 帧（远小于 850ms 退出时长），超时返回 false 由外层失败。
        if (performance.now() - startMs >= 500 || samples >= 30) {
          finish();
          return;
        }
        requestAnimationFrame(step);
      };

      requestAnimationFrame(step);
    });
  });

  expect(
    result.structureStable,
    "采样期间 scene 结构或节点计数发生异常变化",
  ).toBe(true);
  expect(result.invariantsStable, "采样期间节点保持连接且旧 data-* 不变").toBe(
    true,
  );
  expect(result.initialOk, "切换提交后初始快照应保持连接与旧属性").toBe(true);
  expect(
    result.fadeStarted,
    `退出淡出应出现 opacity<1（samples=${result.samples}, elapsedMs=${Math.round(result.elapsedMs)}）`,
  ).toBe(true);
  expect(
    result.fadeDecreased,
    `退出淡出 opacity 应继续下降（samples=${result.samples}, final=${JSON.stringify(result.finalOpacities)}）`,
  ).toBe(true);
}

async function assertLayerNodeAttrs(
  handle: ElementHandle<Element>,
  expectedAttrs: Record<string, string>,
) {
  const keys = Object.keys(expectedAttrs);
  const snap = await readNodeExitSnapshot(handle, keys);
  expect(snap.connected).toBe(true);
  expect(snap.attrs).toEqual(expectedAttrs);
  return snap;
}

async function readStringAttrs(
  handle: ElementHandle<Element>,
  attrNames: readonly string[],
): Promise<Record<string, string>> {
  const snap = await readNodeExitSnapshot(handle, attrNames);
  const result: Record<string, string> = {};
  for (const key of attrNames) {
    const value = snap.attrs[key];
    expect(value, `${key} 属性应存在`).not.toBeNull();
    result[key] = value ?? "";
  }
  return result;
}

test.describe("全站天气：卡片雨视口暂停与雨层交叉淡化生命周期", () => {
  test("雨天 /moments 视口外卡片壳 CSS 动画全 paused 且 currentTime 冻结而固定 Backdrop 仍 running，滚入恢复推进且 striker/impact 时钟差保持", async ({
    page,
    context,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockGeolocationAndNearby(
      page,
      context,
      NEARBY_HEAVY_RAIN_DAY_OVERRIDES,
    );

    await page.goto("/");
    await expectHomeBoyWeather(page);
    await nearbyLocateButton(page).click();
    await expect(globalWeatherScene(page)).toHaveAttribute(
      "data-weather-scene",
      "rain",
    );

    // 雨天状态跨真实 Link 到 /moments：全局雨丝/地面/玻璃继续，卡片雨层由每张时刻卡的 .weather-card-rain-shell 承担。
    await clickRealLink(page, "/moments");
    await expect(
      page.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeVisible();
    const scene = await expectSingleGlobalScene(page);
    await expect(scene).toHaveAttribute("data-weather-scene", "rain");
    await expect(scene).toHaveAttribute("data-weather-force", "3");
    await expectRainGlassMounted(page, { force: 3, day: true });
    const ground = page.locator(".weather-backdrop > .weather-ground-impacts");
    await expect(ground).toHaveCount(1);
    await expect(ground).toHaveAttribute("data-paused", "false");

    const momentShells = page.locator(
      "main a:has(> .weather-card-rain-shell) > .weather-card-rain-shell",
    );
    await expect(momentShells.first()).toBeVisible();
    const shellCount = await momentShells.count();
    expect(shellCount).toBeGreaterThan(1);

    // 选一个具体壳：先滚入视口确认 running，再滚到严格视口外触发 IO offscreen 暂停。
    const targetIndex = shellCount - 1;
    const targetShell = momentShells.nth(targetIndex);
    await targetShell.scrollIntoViewIfNeeded();
    await expect(targetShell).toHaveAttribute("data-paused", "false");
    await expect(targetShell).toHaveAttribute("data-animated", "true");
    await expectCardRainCssAnimationsRunning(page, targetShell);
    const baselinePairs = await readCardRainStrikerImpactClocks(
      page,
      targetShell,
    );
    expect(baselinePairs.length).toBeGreaterThan(0);
    const baselineDeltaByX = new Map(
      baselinePairs.map((pair) => [pair.x, pair.strikerTime - pair.impactTime]),
    );

    // 节点身份 token：证明离屏暂停与恢复前后是同一 DOM 壳，不是卸载后重建。
    const shellToken = "moments-offscreen-card-shell";
    await targetShell.evaluate((el, token) => {
      (el as HTMLElement & { __cardShellToken?: string }).__cardShellToken =
        token;
    }, shellToken);

    // 计算一个让目标壳严格落在视口外（含 60px 余量，避开 threshold:0 边缘相切也算相交的情况）的可滚动位置。
    await targetShell.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const absTop = rect.top + window.scrollY;
      const absBottom = rect.bottom + window.scrollY;
      const maxScrollY = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      const belowScrollY = absTop - window.innerHeight - 60;
      const aboveScrollY = absBottom + 60;
      const currentY = window.scrollY;
      let nextY: number | null = null;
      if (belowScrollY >= 0 && belowScrollY <= maxScrollY) {
        nextY = belowScrollY;
      } else if (aboveScrollY <= maxScrollY) {
        nextY = aboveScrollY;
      }
      if (nextY === null || Math.abs(nextY - currentY) < 1) {
        nextY =
          aboveScrollY <= maxScrollY ? aboveScrollY : Math.max(0, belowScrollY);
      }
      window.scrollTo({ top: nextY, left: 0, behavior: "instant" });
    });

    await expect
      .poll(() =>
        targetShell.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return rect.bottom < -16 || rect.top > window.innerHeight + 16;
        }),
      )
      .toBe(true);

    // 离屏壳：data-paused=true、不卸载内层、所有 CSSAnimation paused 且 currentTime 不推进。
    await expect(targetShell).toHaveAttribute("data-paused", "true");
    await expect(targetShell).toHaveAttribute("data-animated", "true");
    await expect(targetShell.locator(".weather-card-rain")).toHaveCount(1);
    await expect(momentShells).toHaveCount(shellCount);
    await expectCardRainCssAnimationsPaused(page, targetShell);

    const pausedPairsA = await readCardRainStrikerImpactClocks(
      page,
      targetShell,
    );
    expect(pausedPairsA.length).toBe(baselinePairs.length);
    for (const pair of pausedPairsA) {
      expect(pair.strikerPlayState).toBe("paused");
      expect(pair.impactPlayState).toBe("paused");
    }

    // 与此同时固定全站 Backdrop（scene + ground + glass）仍 running 且时钟推进。
    await expect(scene).toHaveAttribute("data-paused", "false");
    await expect(ground).toHaveAttribute("data-paused", "false");
    await expect(globalRainGlass(page)).toHaveAttribute("data-paused", "false");
    await expectBackdropCssAnimationsRunning(page);
    await expectBackdropPhaseAdvancing(page, 160, { requireGlass: true });
    await expectRainLayerCssAdvancing(
      page,
      ".weather-backdrop > .weather-ground-impacts .weather-ground-impact",
      "离屏卡片暂停期间地面撞击",
    );

    // 背景推进期间再次采样离屏壳：时钟仍然冻结，striker 与 impact 时钟差保持不变。
    await expectCardRainCssAnimationsPaused(page, targetShell);
    const pausedPairsB = await readCardRainStrikerImpactClocks(
      page,
      targetShell,
    );
    expect(pausedPairsB.length).toBe(pausedPairsA.length);
    for (let i = 0; i < pausedPairsA.length; i++) {
      expect(pausedPairsB[i]!.x).toBe(pausedPairsA[i]!.x);
      expect(pausedPairsB[i]!.strikerTime).toBe(pausedPairsA[i]!.strikerTime);
      expect(pausedPairsB[i]!.impactTime).toBe(pausedPairsA[i]!.impactTime);
      const baselineDelta = baselineDeltaByX.get(pausedPairsB[i]!.x)!;
      const pausedDelta =
        pausedPairsB[i]!.strikerTime - pausedPairsB[i]!.impactTime;
      expect(Math.abs(pausedDelta - baselineDelta)).toBeLessThanOrEqual(20);
    }

    // 滚入视口：IO 恢复 data-paused=false，CSS 动画 running 且 currentTime 推进，striker/impact 相位差仍保持。
    await targetShell.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        targetShell.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return rect.bottom > 0 && rect.top < window.innerHeight;
        }),
      )
      .toBe(true);
    await expect(targetShell).toHaveAttribute("data-paused", "false");
    await expectCardRainCssAnimationsRunning(page, targetShell);

    const resumedPairs = await readCardRainStrikerImpactClocks(
      page,
      targetShell,
    );
    expect(resumedPairs.length).toBe(baselinePairs.length);
    for (const pair of resumedPairs) {
      expect(pair.strikerPlayState).toBe("running");
      expect(pair.impactPlayState).toBe("running");
      const baselineDelta = baselineDeltaByX.get(pair.x);
      expect(baselineDelta).toBeDefined();
      const resumedDelta = pair.strikerTime - pair.impactTime;
      expect(Math.abs(resumedDelta - baselineDelta!)).toBeLessThanOrEqual(20);
      const beforeResumePair = pausedPairsB.find((p) => p.x === pair.x)!;
      expect(pair.strikerTime).toBeGreaterThan(beforeResumePair.strikerTime);
      expect(pair.impactTime).toBeGreaterThan(beforeResumePair.impactTime);
    }

    expect(
      await targetShell.evaluate(
        (el) =>
          (el as HTMLElement & { __cardShellToken?: string })
            .__cardShellToken ?? null,
      ),
    ).toBe(shellToken);
    await expect(momentShells).toHaveCount(shellCount);
    expect(consoleErrors).toEqual([]);
  });

  test("雨→雪退出期间 scene 内旧帧/ground/glass/卡片壳暂留淡出、旧 data-* 不变并最终卸载", async ({
    page,
    context,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await mockGeolocationAndNearby(
      page,
      context,
      NEARBY_HEAVY_RAIN_DAY_OVERRIDES,
    );
    await page.goto("/");
    await expectHomeBoyWeather(page);

    await nearbyLocateButton(page).click();
    const scene = await expectSingleGlobalScene(page);
    await expect(scene).toHaveAttribute("data-weather-scene", "rain");
    await expect(scene).toHaveAttribute("data-day", "true");
    await expect(scene).toHaveAttribute("data-weather-force", "3");
    await expectRainGlassMounted(page, { force: 3, day: true });
    const cardRainShell = weatherCardRegion(page).locator(
      ".weather-card-rain-shell",
    );
    await expect(cardRainShell).toHaveCount(1);
    await cardRainShell.scrollIntoViewIfNeeded();
    await expect(cardRainShell).toBeVisible();

    const sceneHandle = (await scene.elementHandle())!;
    const groundLocator = page.locator(
      ".weather-backdrop > .weather-ground-impacts",
    );
    const glassLocator = page.locator(
      ".weather-backdrop > .weather-rain-glass",
    );
    const rainFrameLocator = page.locator(
      '.weather-scene-frame[data-scene-condition="rain"]',
    );
    await expect(rainFrameLocator).toHaveCount(1);
    const groundHandle = (await groundLocator.elementHandle())!;
    const glassHandle = (await glassLocator.elementHandle())!;
    const shellHandle = (await cardRainShell.elementHandle())!;
    const rainFrameHandle = (await rainFrameLocator.elementHandle())!;

    // 记录雨态旧 data-*（层为 force 3/day true/intensity/animated，雪夜 day=false，frame 另有 scene-key/wmoCode）。
    const layerKeys = [
      "data-weather-force",
      "data-day",
      "data-intensity",
      "data-animated",
    ] as const;
    const oldRainLayerAttrs = await readStringAttrs(groundHandle, layerKeys);
    expect(oldRainLayerAttrs["data-day"]).toBe("true");
    expect(oldRainLayerAttrs["data-weather-force"]).toBe("3");
    const oldShellAttrs = await readStringAttrs(shellHandle, layerKeys);
    const oldGlassAttrs = await readStringAttrs(glassHandle, layerKeys);

    const rainFrameKeys = [
      "data-scene-condition",
      "data-scene-key",
      "data-scene-day",
      "data-weather-force",
      "data-wmo-code",
    ] as const;
    const oldRainFrameAttrs = await readStringAttrs(
      rainFrameHandle,
      rainFrameKeys,
    );
    expect(oldRainFrameAttrs["data-scene-condition"]).toBe("rain");
    const rainGlassAngle = (await readNodeExitSnapshot(glassHandle, layerKeys))
      .rainAngle;
    expect(rainGlassAngle).toBeTruthy();
    await registerExitProbeNodes(
      page,
      {
        ground: oldRainLayerAttrs,
        glass: oldGlassAttrs,
        shell: oldShellAttrs,
        rainFrame: oldRainFrameAttrs,
        rainAngle: rainGlassAngle!,
      },
      layerKeys,
    );

    // 真实按钮切到雪夜：外层唯一 scene 根立即转 snow，旧雨帧/ground/glass/卡片壳进入 AnimatePresence 退出期。
    await switchCityButtonClick(girlCityButton(page));
    // 单次页内 evaluate 合并全部退出窗口断言：唯一 snow 根与 DOM 计数、背板顺序、节点连接、旧 data-* 与 --rain-angle 不变，
    // 以及 opacity<1 后继续下降的 rAF 连续采样（仅 1 次跨进程往返，避免慢 CI 下多轮 handle 往返超过 0.85s 导致假失败）。
    await expectExitLayersFadeInPageSnapshots(page);
    expect(await sceneHandle.evaluate((el) => el.isConnected)).toBe(true);

    // 最终卸载：旧节点逐一脱离文档、计数归零，雪夜唯一帧与唯一 scene 保留。
    await expect(page.locator(".weather-ground-impacts")).toHaveCount(0, {
      timeout: 3_000,
    });
    await expect(page.locator(".weather-rain-glass")).toHaveCount(0, {
      timeout: 3_000,
    });
    await expect(page.locator(".weather-card-rain-shell")).toHaveCount(0, {
      timeout: 3_000,
    });
    await expect(
      page.locator('.weather-scene-frame[data-scene-condition="rain"]'),
    ).toHaveCount(0, { timeout: 3_000 });
    expect(await groundHandle.evaluate((el) => el.isConnected)).toBe(false);
    expect(await glassHandle.evaluate((el) => el.isConnected)).toBe(false);
    expect(await shellHandle.evaluate((el) => el.isConnected)).toBe(false);
    expect(await rainFrameHandle.evaluate((el) => el.isConnected)).toBe(false);

    await expect(page.locator(".weather-scene")).toHaveCount(1);
    await expect(scene).toHaveAttribute("data-weather-scene", "snow");
    await expect(page.locator(".weather-scene-frame")).toHaveCount(1);
    await expect(page.locator(".weather-scene-frame")).toHaveAttribute(
      "data-scene-condition",
      "snow",
    );
    await expect(page.locator(".weather-scene-frame")).toHaveCSS(
      "opacity",
      "1",
    );
    expect(consoleErrors).toEqual([]);
  });

  test("雨→雪→快速回雨：0.85s 退出未完成即回切复用原层、无重复无残留、退出旧 data-* 不变且不被迟到清理移除", async ({
    page,
    context,
    consoleErrors,
  }) => {
    test.setTimeout(90_000);
    await mockGeolocationAndNearby(
      page,
      context,
      NEARBY_HEAVY_RAIN_DAY_OVERRIDES,
    );
    await page.goto("/");
    await expectHomeBoyWeather(page);

    await nearbyLocateButton(page).click();
    const scene = await expectSingleGlobalScene(page);
    await expect(scene).toHaveAttribute("data-weather-scene", "rain");
    await expectRainGlassMounted(page, { force: 3, day: true });
    const cardRainShell = weatherCardRegion(page).locator(
      ".weather-card-rain-shell",
    );
    await expect(cardRainShell).toHaveCount(1);
    await cardRainShell.scrollIntoViewIfNeeded();
    await expect(cardRainShell).toBeVisible();
    await expectCardRainCssAnimationsRunning(page, cardRainShell);

    const sceneHandle = (await scene.elementHandle())!;
    const groundLocator = page.locator(
      ".weather-backdrop > .weather-ground-impacts",
    );
    const glassLocator = page.locator(
      ".weather-backdrop > .weather-rain-glass",
    );
    const groundHandle = (await groundLocator.elementHandle())!;
    const glassHandle = (await glassLocator.elementHandle())!;
    const shellHandle = (await cardRainShell.elementHandle())!;
    const initialShellCount = await page
      .locator(".weather-card-rain-shell")
      .count();

    const layerKeys = [
      "data-weather-force",
      "data-day",
      "data-intensity",
      "data-animated",
    ] as const;
    const oldGroundAttrs = await readStringAttrs(groundHandle, layerKeys);
    const oldGlassAttrs = await readStringAttrs(glassHandle, layerKeys);
    const oldShellAttrs = await readStringAttrs(shellHandle, layerKeys);

    // 给原节点写身份 token：快速回切若卸载重建就会换新节点并丢失 token。
    for (const [index, handle] of [
      groundHandle,
      glassHandle,
      shellHandle,
    ].entries()) {
      await handle.evaluate((el, idx) => {
        (el as HTMLElement & { __lifecycleToken?: string }).__lifecycleToken =
          `original-${idx}`;
      }, index);
    }
    await tagSceneExpando(page, "rapid-switch-scene-container");

    // 先装生命周期探针，再开始 雨→雪→快速回雨。
    await installLayerLifecycleProbe(page);

    // 页内 MutationObserver 精确记录 data-weather-scene 提交为 "snow" 的 performance.now() 时刻（AnimatePresence 退出计时起点），
    // 不依赖 actionability/点击完成前的墙钟，也不依赖跨进程 attribute 轮询读取时刻。
    await page.evaluate(() => {
      const host = window as unknown as {
        __snowCommittedPerfMs?: number;
        __snowCommitObserver?: MutationObserver;
      };
      const sceneEl = document.querySelector(".weather-scene");
      if (!sceneEl) throw new Error("找不到 .weather-scene");
      const observer = new MutationObserver(() => {
        if (
          sceneEl.getAttribute("data-weather-scene") === "snow" &&
          host.__snowCommittedPerfMs === undefined
        ) {
          host.__snowCommittedPerfMs = performance.now();
        }
      });
      observer.observe(sceneEl, {
        attributes: true,
        attributeFilter: ["data-weather-scene"],
      });
      host.__snowCommitObserver = observer;
    });

    // 雨→雪（真实城市按钮，离开 nearby 回到小予雪夜）。
    await switchCityButtonClick(girlCityButton(page));
    await expect(scene).toHaveAttribute("data-weather-scene", "snow");
    const snowSwitchPerf = await expect
      .poll(() =>
        page.evaluate(() => {
          const host = window as unknown as {
            __snowCommittedPerfMs?: number;
          };
          return host.__snowCommittedPerfMs ?? -1;
        }),
      )
      .toBeGreaterThanOrEqual(0)
      .then(() =>
        page.evaluate(() => {
          const host = window as unknown as {
            __snowCommittedPerfMs?: number;
            __snowCommitObserver?: MutationObserver;
          };
          host.__snowCommitObserver?.disconnect();
          const start = host.__snowCommittedPerfMs!;
          delete host.__snowCommittedPerfMs;
          delete host.__snowCommitObserver;
          return start;
        }),
      );

    // 退出窗口内：ground/glass/壳仍是原节点且旧 data-* 原样保留，并开始淡出。
    await assertLayerNodeAttrs(groundHandle, oldGroundAttrs);
    await assertLayerNodeAttrs(glassHandle, oldGlassAttrs);
    await assertLayerNodeAttrs(shellHandle, oldShellAttrs);
    await expect
      .poll(
        () =>
          groundHandle.evaluate(
            (el) => el.isConnected && Number(getComputedStyle(el).opacity) < 1,
          ),
        { timeout: 400 },
      )
      .toBe(true);

    // 在 0.85s 退出完成前快速回雨：点击真实「使用附近天气」按钮（mock 定位与 nearby 路由即时返回）。
    const nearbyButton = page.locator("button.weather-nearby");
    await expect(nearbyButton).toBeVisible();
    await nearbyButton.click();

    await expect(nearbyExitButton(page)).toBeVisible();
    await expect(weatherBackdrop(page)).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
    await expect(scene).toHaveAttribute("data-weather-scene", "rain");
    await expect(scene).toHaveAttribute("data-day", "true");
    await expect(scene).toHaveAttribute("data-paused", "false");

    // 立即核对：原 ground/glass/壳节点仍在文档中、身份 token 未丢（未卸载重挂），计数无重复。
    for (const [index, handle] of [
      groundHandle,
      glassHandle,
      shellHandle,
    ].entries()) {
      const state = await handle.evaluate((el) => ({
        connected: el.isConnected,
        token:
          (el as HTMLElement & { __lifecycleToken?: string })
            .__lifecycleToken ?? null,
      }));
      expect(state).toEqual({
        connected: true,
        token: `original-${index}`,
      });
    }
    await expect(groundLocator).toHaveCount(1);
    await expect(glassLocator).toHaveCount(1);
    await expect(cardRainShell).toHaveCount(1);
    await expect(page.locator(".weather-card-rain-shell")).toHaveCount(
      initialShellCount,
    );
    await expect(page.locator(".weather-scene")).toHaveCount(1);
    await expectSceneExpando(page, "rapid-switch-scene-container");
    expect(await sceneHandle.evaluate((el) => el.isConnected)).toBe(true);

    // 跨过原 0.85s 退出清理截止线（snowSwitchPerf 为页内实际 snow 提交时刻，用 performance.now 条件等待 + opacity 收敛条件）：
    // 确保此刻已晚于 snow 提交后 1100ms（真实越过原 850ms 清理截止线），迟到退出回调不得移除已回切节点，且 opacity 必须收敛回 1。
    await page.waitForFunction(
      (start) => performance.now() - start > 1_100,
      snowSwitchPerf,
      { timeout: 5_000 },
    );
    await expect(groundLocator).toHaveCSS("opacity", "1");
    await expect(glassLocator).toHaveCSS("opacity", "1");
    await expect(cardRainShell).toHaveCSS("opacity", "1");
    await expect(page.locator(".weather-scene-frame")).toHaveCount(1);
    await expect(
      page.locator('.weather-scene-frame[data-scene-condition="rain"]'),
    ).toHaveCount(1);
    await expect(page.locator(".weather-scene-frame")).toHaveCSS(
      "opacity",
      "1",
    );

    const summary = await stopLayerLifecycleProbe(page);
    // scene/ground/glass 全程零新增、零移除，并存峰值无叠加 -> 无重复挂载、无卸载重建、无残留。
    for (const selector of [
      ".weather-scene",
      ".weather-ground-impacts",
      ".weather-rain-glass",
    ] as const) {
      expect(summary.added[selector], `${selector} 新增节点数`).toBe(0);
      expect(summary.removed[selector], `${selector} 移除节点数`).toBe(0);
      expect(summary.maxCount[selector], `${selector} 最大并存数`).toBe(1);
      expect(summary.currentCount[selector], `${selector} 最终数量`).toBe(1);
    }
    expect(summary.added[".weather-card-rain-shell"]).toBe(0);
    expect(summary.removed[".weather-card-rain-shell"]).toBe(0);
    expect(summary.maxCount[".weather-card-rain-shell"]).toBe(
      initialShellCount,
    );
    expect(summary.currentCount[".weather-card-rain-shell"]).toBe(
      initialShellCount,
    );
    // 场景内层帧交叉淡化最多同时存在新旧两帧，最终只剩 1 个雨帧，无雪帧残留。
    expect(summary.maxCount[".weather-scene-frame"]).toBeLessThanOrEqual(2);
    expect(summary.currentCount[".weather-scene-frame"]).toBe(1);

    // 快速回切后雨动画真实恢复播放（不被退出或暂停状态卡住）。
    await expectBackdropCssAnimationsRunning(page);
    await cardRainShell.scrollIntoViewIfNeeded();
    await expect(cardRainShell).toHaveAttribute("data-paused", "false");
    await expectCardRainCssAnimationsRunning(page, cardRainShell);
    expect(consoleErrors).toEqual([]);
  });
});
