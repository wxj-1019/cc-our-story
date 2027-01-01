import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { expectNoHorizontalOverflow } from "./helpers";
import { nextAnimationFrames } from "./weather-helpers";

// 全站天气浏览器验收专用的定位、跨路由节点/相位探针、计时器探针与截图工具。
// 旧 weather-helpers.ts 里的 captureWeatherScreenshot 假定场景在天气卡附近且卡片必须在场，
// 不适用于 /moments、/album、/login、/admin 的全局背板截图，因此单独放在这里。
// 本文件不修改站点数据，只在 couple 沙箱做只读断言与浏览器内 mock。

export const NEARBY_GEOLOCATION = {
  latitude: 31.230416,
  longitude: 121.473701,
} as const;

export const NEARBY_COARSE_GRID = { latitude: 31.2, longitude: 121.5 } as const;

// 与 fake-weather.mjs 中 31.2,121.5 的上游场景（小雨、8.5°C、白昼、轻雨强 1）一致；
// 浏览器侧拦截 nearby 路由直接返回这份契约数据，既不触发第三方也不占用后端 30 次/分钟限流额度。
const NEARBY_RAIN_WEATHER = {
  locationLabel: "附近",
  temperatureC: 8.5,
  apparentTemperatureC: 6.25,
  humidityPercent: 72,
  windSpeedKph: 12.4,
  wmoCode: 61,
  condition: "rain",
  conditionText: "小雨",
  intensity: 1,
  isDay: true,
  observedAt: "2026-01-01T07:20:00+08:00",
  observedAtText: "07:20",
  fetchedAt: "2026-01-01T07:20:00+08:00",
  stale: false,
  ambientEnabled: true,
  animationIntensity: "subtle",
  nearbyEnabled: true,
  ok: true,
};

/** 传给 mockGeolocationAndNearby 的可选 weather 字段覆盖；不传时逐字节沿用 NEARBY_RAIN_WEATHER。 */
export type NearbyWeatherOverrides = Partial<typeof NEARBY_RAIN_WEATHER>;

// 与后端 WmoWeather.cs 的 WMO 归一化一致的常见雨/雷暴组合，方便覆盖强弱雨与昼/夜。
export const NEARBY_LIGHT_RAIN_DAY_OVERRIDES: NearbyWeatherOverrides = {
  temperatureC: 18,
  apparentTemperatureC: 16.8,
  humidityPercent: 72,
  windSpeedKph: 10.5,
  wmoCode: 61,
  condition: "rain",
  conditionText: "小雨",
  intensity: 1,
  isDay: true,
};

export const NEARBY_HEAVY_RAIN_DAY_OVERRIDES: NearbyWeatherOverrides = {
  temperatureC: 17,
  apparentTemperatureC: 16,
  humidityPercent: 96,
  windSpeedKph: 32,
  wmoCode: 82,
  condition: "rain",
  conditionText: "强阵雨",
  intensity: 3,
  isDay: true,
};

export const NEARBY_HEAVY_RAIN_NIGHT_OVERRIDES: NearbyWeatherOverrides = {
  temperatureC: 16,
  apparentTemperatureC: 15,
  humidityPercent: 95,
  windSpeedKph: 28.4,
  wmoCode: 65,
  condition: "rain",
  conditionText: "大雨",
  intensity: 3,
  isDay: false,
};

export const NEARBY_THUNDERSTORM_NIGHT_OVERRIDES: NearbyWeatherOverrides = {
  temperatureC: 21,
  apparentTemperatureC: 22,
  humidityPercent: 89,
  windSpeedKph: 26.8,
  wmoCode: 95,
  condition: "thunderstorm",
  conditionText: "雷暴",
  intensity: 2,
  isDay: false,
};

export function weatherBackdrop(page: Page) {
  return page.locator(".weather-backdrop");
}

/** 目标结构约定：唯一背板 .weather-backdrop 的直接子节点 .weather-scene。 */
export function globalWeatherScene(page: Page) {
  return page.locator(".weather-backdrop > .weather-scene");
}

/** 玻璃层定位：唯一背板 .weather-backdrop 下与 .weather-scene 同级的 .weather-rain-glass。 */
export function globalRainGlass(page: Page) {
  return page.locator(".weather-backdrop > .weather-rain-glass");
}

export function weatherCardRegion(page: Page) {
  return page.getByRole("region", { name: "当前天气" });
}

/** 附近模式下全站唯一的「返回城市」按钮（.weather-nearby-exit，可访问名含「返回城市」）。 */
export function nearbyExitButton(page: Page) {
  return page
    .locator("button.weather-nearby-exit")
    .and(page.getByRole("button", { name: /返回城市/ }));
}

export function nearbyExitControls(page: Page) {
  return page.locator(".weather-backdrop-controls");
}

export function boyCityButton(page: Page) {
  return page.getByRole("button", { name: /阿明.*晴天市/ });
}

export function girlCityButton(page: Page) {
  return page.getByRole("button", { name: /小予.*雪夜城/ });
}

export function nearbyLocateButton(page: Page) {
  return page.getByRole("button", { name: "使用附近天气" });
}

export function mobileCoreNav(page: Page) {
  return page.getByRole("navigation", { name: "核心导航" });
}

export async function expectSingleGlobalScene(page: Page) {
  const backdrop = weatherBackdrop(page);
  const scene = globalWeatherScene(page);
  await expect(backdrop, "全站应有且仅有一个 .weather-backdrop").toHaveCount(1);
  await expect(scene, ".weather-backdrop 直接子场景应有且仅有一个").toHaveCount(
    1,
  );
  await expect(
    page.locator(".weather-scene"),
    "页面任何位置都不应出现第二个 .weather-scene（含天气卡内）",
  ).toHaveCount(1);
  await expect(scene).toHaveAttribute("aria-hidden", "true");
  await expect(scene).toHaveCSS("pointer-events", "none");
  await expect(backdrop).toHaveCSS("pointer-events", "none");
  await expect(backdrop).toHaveCSS("position", "fixed");
  return scene;
}

export async function expectHomeCardWithoutScene(page: Page) {
  const card = weatherCardRegion(page);
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  await expect(
    card.locator(".weather-scene"),
    "首页天气卡只做 UI 消费者，不再内嵌场景",
  ).toHaveCount(0);
}

export async function expectHomeBoyWeather(page: Page) {
  await expectHomeCardWithoutScene(page);
  const card = weatherCardRegion(page);
  const place = card.locator(".weather-card-place");
  await expect(place.locator(":scope > p").nth(0)).toHaveText("晴天市");
  await expect(place.locator(":scope > p").nth(1)).toHaveText("晴");
  await expect(card.locator(".weather-temperature-value")).toHaveText(
    /^22\s*°$/,
  );
  const scene = await expectSingleGlobalScene(page);
  await expect(scene).toHaveAttribute("data-weather-scene", "clear");
  await expect(scene).toHaveAttribute("data-day", "true");
  await expect(boyCityButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(girlCityButton(page)).toHaveAttribute("aria-pressed", "false");
}

export async function expectHomeGirlWeather(page: Page) {
  await expectHomeCardWithoutScene(page);
  const card = weatherCardRegion(page);
  const place = card.locator(".weather-card-place");
  await expect(place.locator(":scope > p").nth(0)).toHaveText("雪夜城");
  await expect(place.locator(":scope > p").nth(1)).toHaveText("中雪");
  await expect(card.locator(".weather-temperature-value")).toHaveText(
    /^-2\s*°$/,
  );
  const scene = await expectSingleGlobalScene(page);
  await expect(scene).toHaveAttribute("data-weather-scene", "snow");
  await expect(scene).toHaveAttribute("data-day", "false");
  await expect(girlCityButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(boyCityButton(page)).toHaveAttribute("aria-pressed", "false");
}

const SCENE_DATA_KEYS = [
  "data-weather-scene",
  "data-day",
  "data-intensity",
  "data-weather-force",
  "data-animated",
  "data-reduced-motion",
] as const;

export async function readSceneData(page: Page) {
  return globalWeatherScene(page).evaluate((element, keys) => {
    const data: Record<string, string | null> = {};
    for (const key of keys) data[key] = element.getAttribute(key);
    return data;
  }, SCENE_DATA_KEYS);
}

type ExpandoElement = HTMLElement & {
  __weatherGlobalSceneToken?: string;
  __weatherGlobalFrameToken?: string;
  __weatherRainGlassToken?: string;
  __weatherGlassDropToken?: string;
};

/** 在玻璃层根节点与首颗水滴上写 expando：跨路由/弹层暂停若重建玻璃层或水滴子树，token 会丢失。 */
export async function tagGlassExpando(page: Page, token: string) {
  const glass = globalRainGlass(page);
  await expect(glass).toHaveCount(1);
  await expect(page.locator(".weather-rain-glass")).toHaveCount(1);
  await expect(glass.locator(".weather-glass-drop")).toHaveCount(8);
  await glass.evaluate((element, value) => {
    (element as ExpandoElement).__weatherRainGlassToken = value;
    const drop = element.querySelector<HTMLElement>(".weather-glass-drop");
    if (drop)
      (drop as ExpandoElement).__weatherGlassDropToken = `${value}:drop-0`;
  }, token);
}

export async function expectGlassExpando(page: Page, token: string) {
  await expect
    .poll(
      () =>
        globalRainGlass(page).evaluate((element) => {
          const el = element as ExpandoElement;
          const drop = el.querySelector<HTMLElement>(".weather-glass-drop");
          return {
            glassToken: el.__weatherRainGlassToken ?? null,
            dropToken:
              (drop as ExpandoElement | null)?.__weatherGlassDropToken ?? null,
          };
        }),
      { message: "玻璃层 DOM 节点（含首颗水滴）应保持同一实例，未被重挂" },
    )
    .toEqual({ glassToken: token, dropToken: `${token}:drop-0` });
}

export async function readGlassData(page: Page) {
  return globalRainGlass(page).evaluate((element) => ({
    "data-paused": element.getAttribute("data-paused"),
    "data-day": element.getAttribute("data-day"),
    "data-weather-force": element.getAttribute("data-weather-force"),
    "data-intensity": element.getAttribute("data-intensity"),
  }));
}

/** 通过 evaluate 在场景节点与其内层帧节点写 expando token：软导航若换节点或重挂帧，token 立即丢失。 */
export async function tagSceneExpando(page: Page, token: string) {
  const scene = globalWeatherScene(page);
  await expect(scene).toHaveCount(1);
  await expect(scene.locator(".weather-scene-frame")).toHaveCount(1);
  await scene.evaluate((element, value) => {
    (element as ExpandoElement).__weatherGlobalSceneToken = value;
    const frame = element.querySelector<HTMLElement>(".weather-scene-frame");
    if (frame)
      (frame as ExpandoElement).__weatherGlobalFrameToken = `${value}:frame`;
  }, token);
}

export async function expectSceneExpando(page: Page, token: string) {
  await expect
    .poll(
      () =>
        globalWeatherScene(page).evaluate((element) => {
          const el = element as ExpandoElement;
          const frame = el.querySelector<HTMLElement>(
            ".weather-scene-frame",
          ) as ExpandoElement | null;
          return {
            sceneToken: el.__weatherGlobalSceneToken ?? null,
            frameToken: frame?.__weatherGlobalFrameToken ?? null,
          };
        }),
      { message: "跨路由后场景 DOM 节点（含内层帧）应保持同一实例，未被重挂" },
    )
    .toEqual({ sceneToken: token, frameToken: `${token}:frame` });
}

/** 只校验外层 .weather-scene 容器节点仍是同一实例（允许附近/切城时内层帧按 key 正常交叉淡化换帧）。 */
export async function expectSceneContainerExpando(page: Page, token: string) {
  await expect
    .poll(
      () =>
        globalWeatherScene(page).evaluate(
          (element) =>
            (element as ExpandoElement).__weatherGlobalSceneToken ?? null,
        ),
      { message: "外层 .weather-scene 容器应保持同一 DOM 节点，不被卸载重挂" },
    )
    .toBe(token);
}

type CssClockSample = {
  name: string;
  currentTime: number;
  playState: string;
  target: string;
};

/**
 * 只采场景内「无限循环」的 CSS 关键帧动画（排除 Motion 交叉淡化 WAAPI 与同级 glass），用于验证相位连续递增而不归零。
 * 两类动画天生不满足「时钟持续前进」，不采：
 * - 滚动驱动的（`animation-timeline: scroll()`，天空云层的视差）时钟跟滚动条走，页面静止时不前进，
 *   软导航后新页面从顶部开始又回到 0——它不是被重挂；
 * - 有限时长的入场 / 收尾动画（如 1.8s 的 weather-scene-settle）播完就从 running 里消失，前后两次采样的名单会对不上。
 */
export async function readSceneCssClocks(
  page: Page,
): Promise<CssClockSample[]> {
  return globalWeatherScene(page).evaluate((element) => {
    // 这段要序列化进页面，判定只能写在这里。
    const isEndlessLoop = (animation: CSSAnimation) =>
      (animation.timeline as { constructor?: { name?: string } } | null)
        ?.constructor?.name !== "ScrollTimeline" &&
      animation.effect?.getComputedTiming().endTime === Infinity;
    return element
      .getAnimations({ subtree: true })
      .filter(
        (animation): animation is CSSAnimation =>
          animation instanceof CSSAnimation &&
          animation.playState === "running" &&
          isEndlessLoop(animation),
      )
      .map((animation) => {
        const rawTarget: unknown =
          animation.effect && "target" in animation.effect
            ? animation.effect.target
            : null;
        let target = "";
        if (rawTarget instanceof Element) {
          target = `${rawTarget.tagName.toLowerCase()}(${rawTarget.getAttribute("class") ?? ""})`;
        }
        return {
          name: animation.animationName,
          currentTime:
            typeof animation.currentTime === "number"
              ? animation.currentTime
              : 0,
          playState: animation.playState,
          target,
        };
      });
  });
}

/** 单独的玻璃层 CSS 时钟探针：不混入旧 scene 时钟数量，按动画名称+目标签名做连续性比对（同样只采无限循环）。 */
export async function readGlassCssClocks(
  page: Page,
): Promise<CssClockSample[]> {
  return globalRainGlass(page).evaluate((element) => {
    const isEndlessLoop = (animation: CSSAnimation) =>
      (animation.timeline as { constructor?: { name?: string } } | null)
        ?.constructor?.name !== "ScrollTimeline" &&
      animation.effect?.getComputedTiming().endTime === Infinity;
    return element
      .getAnimations({ subtree: true })
      .filter(
        (animation): animation is CSSAnimation =>
          animation instanceof CSSAnimation &&
          animation.playState === "running" &&
          isEndlessLoop(animation),
      )
      .map((animation) => {
        const rawTarget: unknown =
          animation.effect && "target" in animation.effect
            ? animation.effect.target
            : null;
        const target =
          rawTarget instanceof Element
            ? `${rawTarget.tagName.toLowerCase()}(${rawTarget.getAttribute("class") ?? ""})`
            : ((rawTarget as { nodeName?: string } | null)?.nodeName ?? "");
        return {
          name: animation.animationName,
          currentTime:
            typeof animation.currentTime === "number"
              ? animation.currentTime
              : 0,
          playState: animation.playState,
          target,
        };
      });
  });
}

export function expectCssClocksContinuous(
  before: CssClockSample[],
  after: CssClockSample[],
) {
  expect(
    before.length,
    "基准采样时应有正在运行的 CSS 循环动画",
  ).toBeGreaterThan(0);

  // 按 动画名 + 目标签名 分组、组内按 currentTime 排序配对：不依赖 getAnimations 返回顺序，
  // 只要求同名同目标分组不增不减且每个动画时钟持续推进（不重挂、不归零、不回退）。
  const groupBySignature = (samples: CssClockSample[]) => {
    const groups = new Map<string, number[]>();
    for (const sample of samples) {
      const key = `${sample.name}::${sample.target}`;
      const list = groups.get(key) ?? [];
      list.push(sample.currentTime);
      groups.set(key, list);
    }
    for (const list of groups.values()) list.sort((a, b) => a - b);
    return groups;
  };

  const beforeGroups = groupBySignature(before);
  const afterGroups = groupBySignature(after);
  expect([...afterGroups.keys()].sort()).toEqual(
    [...beforeGroups.keys()].sort(),
  );

  for (const [key, beforeTimes] of beforeGroups) {
    const afterTimes = afterGroups.get(key) ?? [];
    expect(afterTimes.length, `动画分组 ${key} 数量不应改变`).toBe(
      beforeTimes.length,
    );
    beforeTimes.forEach((time, index) => {
      expect(
        afterTimes[index],
        `动画 ${key} 的 currentTime 应继续前进而非重置或回退`,
      ).toBeGreaterThan(time);
    });
  }
}

/**
 * 只用真实 <a href> 点击（Next <Link> 渲染出的链接）做软导航，绝不用 page.goto 冒充。
 * 优先用当前视口已可见的导航/正文链接；窄屏没有直达链接时真实打开导航抽屉点击，并等抽屉完全关闭。
 */
export async function clickRealLink(page: Page, href: string) {
  const visibleLinks = page.locator(
    `nav a[href="${href}"]:visible, aside a[href="${href}"]:visible, main a[href="${href}"]:visible, header a[href="${href}"]:visible`,
  );
  let usedDrawer = false;

  if ((await visibleLinks.count()) > 0) {
    const link = visibleLinks.first();
    await link.scrollIntoViewIfNeeded();
    await link.click();
  } else {
    const triggers = [
      page.getByRole("button", { name: "打开导航菜单" }),
      page.getByRole("button", { name: "打开后台导航" }),
    ];
    let opened = false;
    for (const trigger of triggers) {
      const button = trigger.first();
      if (await button.isVisible()) {
        await button.click();
        opened = true;
        break;
      }
    }
    if (!opened) {
      throw new Error(
        `页面上找不到指向 ${href} 的可见 Link，也没有可打开的导航抽屉按钮；拒绝改用 page.goto 模拟软导航`,
      );
    }
    const dialog = page.getByRole("dialog").last();
    await expect(dialog).toBeVisible();
    const inDialog = dialog.locator(`a[href="${href}"]:visible`).first();
    await expect(inDialog).toBeVisible();
    await inDialog.click();
    usedDrawer = true;
  }

  await expect
    .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
    .toBe(href);

  if (usedDrawer) {
    // 抽屉开着时 CSS :has([data-slot="drawer-content"]) 会暂停背景动画，必须等抽屉真正收起再继续断言。
    if (
      (await page
        .locator(
          "[data-slot='drawer-content']:visible, [role='dialog']:visible",
        )
        .count()) > 0
    ) {
      await page.keyboard.press("Escape");
    }
    await expect(
      page.locator(
        "[role='dialog']:visible, [data-slot='drawer-content']:visible",
      ),
    ).toHaveCount(0);
  }
}

export type WeatherTraffic = {
  defaultReads: string[];
  nearbyRequests: { method: string; body: string }[];
  leakedThirdPartyOrPrecise: string[];
};

/** 监听浏览器发出的天气 API 请求；SSR 服务端取数不计入（也不应该由浏览器重复拉一遍）。 */
export function watchWeatherTraffic(page: Page): WeatherTraffic {
  const traffic: WeatherTraffic = {
    defaultReads: [],
    nearbyRequests: [],
    leakedThirdPartyOrPrecise: [],
  };
  page.on("request", (request) => {
    const url = new URL(request.url());
    const body = request.postData() ?? "";
    if (url.pathname === "/api/v1/weather") {
      traffic.defaultReads.push(
        `${request.method()} ${url.pathname}${url.search}`,
      );
    } else if (url.pathname === "/api/v1/weather/nearby") {
      traffic.nearbyRequests.push({ method: request.method(), body });
    }
    if (
      url.hostname.includes("open-meteo.com") ||
      request.url().includes(String(NEARBY_GEOLOCATION.latitude)) ||
      body.includes(String(NEARBY_GEOLOCATION.latitude)) ||
      body.includes(String(NEARBY_GEOLOCATION.longitude))
    ) {
      traffic.leakedThirdPartyOrPrecise.push(`${request.url()} ${body}`);
    }
  });
  return traffic;
}

/**
 * 授权浏览器定位并拦截 nearby API 路由返回确定契约，同时记录请求体以核对坐标粗化。
 * 默认仍返回原小雨契约；可选 weatherOverrides 只合并到返回 JSON，不影响粗化定位与默认返回值。
 */
export async function mockGeolocationAndNearby(
  page: Page,
  context: BrowserContext,
  weatherOverrides: NearbyWeatherOverrides = {},
) {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ ...NEARBY_GEOLOCATION });
  const nearbyBodies: string[] = [];
  await page.route(/\/api\/v1\/weather\/nearby(?:\?|$)/, async (route) => {
    nearbyBodies.push(route.request().postData() ?? "");
    await route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      headers: { "cache-control": "no-store" },
      body: JSON.stringify({ ...NEARBY_RAIN_WEATHER, ...weatherOverrides }),
    });
  });
  return { nearbyBodies };
}

/**
 * 只包裹 setInterval/clearInterval 记录长周期（>=60s）轮询定时器，不碰 setTimeout
 * （React Query gcTime 等普通 setTimeout 不会干扰计数）。activeCount 对应当前活跃的
 * 长周期天气刷新间隔（REFRESH_MS = 15 分钟），createdCount 单调递增，用来抓「每次切路由都新建定时器」。
 */
export async function installLongIntervalSpy(page: Page) {
  await page.addInitScript(() => {
    const LONG_MS = 60_000;
    const active = new Map<number, number>();
    let createdLong = 0;
    const rawSetInterval = window.setInterval.bind(window);
    const rawClearInterval = window.clearInterval.bind(window);

    window.setInterval = function (
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ): number {
      const id = rawSetInterval(handler, timeout, ...args);
      const delay = Number(timeout ?? 0);
      if (Number.isFinite(delay) && delay >= LONG_MS) {
        active.set(id, delay);
        createdLong += 1;
      }
      return id;
    } as typeof window.setInterval;

    window.clearInterval = function (id?: number): void {
      if (typeof id === "number") active.delete(id);
      rawClearInterval(id);
    } as typeof window.clearInterval;

    (
      window as unknown as {
        __weatherGlobalLongIntervals: () => {
          activeCount: number;
          createdCount: number;
          delays: number[];
        };
      }
    ).__weatherGlobalLongIntervals = () => ({
      activeCount: active.size,
      createdCount: createdLong,
      delays: [...active.values()],
    });
  });
}

export async function readLongIntervalSpy(page: Page) {
  return page.evaluate(() => {
    const fn = (
      window as unknown as {
        __weatherGlobalLongIntervals?: () => {
          activeCount: number;
          createdCount: number;
          delays: number[];
        };
      }
    ).__weatherGlobalLongIntervals;
    if (!fn)
      throw new Error("长定时器探针未安装（需在 page.goto 前 addInitScript）");
    return fn();
  });
}

/**
 * 全局场景不遮挡点击：
 * 1) 背板与场景 pointer-events 均为 none；
 * 2) 抽样页面上可见链接与按钮，滚到视口中部后 elementFromPoint 命中元素本身/其后代，
 *    命中不到背板或场景；
 * 3) 文档不横向溢出。
 */
export async function expectBackdropFitsAndNotBlocking(
  page: Page,
  label: string,
) {
  await expectNoHorizontalOverflow(page, label);
  await expectSingleGlobalScene(page);

  const result = await page.evaluate(() => {
    const backdrop = document.querySelector(".weather-backdrop");
    const scene = document.querySelector(".weather-scene");
    const glass = document.querySelector(".weather-rain-glass");
    const backdropPointer = backdrop
      ? getComputedStyle(backdrop).pointerEvents
      : "missing";
    const scenePointer = scene
      ? getComputedStyle(scene).pointerEvents
      : "missing";
    const glassPointer = glass ? getComputedStyle(glass).pointerEvents : null;

    const candidates = [
      ...document.querySelectorAll<HTMLElement>(
        "main a[href], main button, header a[href], nav a[href]",
      ),
    ].filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        el.getClientRects().length > 0 &&
        style.visibility !== "hidden" &&
        style.display !== "none"
      );
    });

    const step = Math.max(1, Math.floor(candidates.length / 8));
    const sampled = candidates
      .filter((_, index) => index % step === 0)
      .slice(0, 8);
    const problems: string[] = [];
    for (const el of sampled) {
      el.scrollIntoView({ block: "center", inline: "center" });
      const rect = el.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) {
        continue;
      }
      const hit = document.elementFromPoint(x, y);
      const text = (el.textContent ?? "").trim().slice(0, 20);
      if (!hit) {
        problems.push(`「${text}」中心点 (${x},${y}) elementFromPoint 为 null`);
        continue;
      }
      const hitBackdrop =
        hit === backdrop || (backdrop !== null && backdrop.contains(hit));
      const hitScene =
        hit === scene ||
        (scene !== null && scene.contains(hit)) ||
        Boolean(hit.closest(".weather-scene"));
      const hitGlass =
        hit === glass ||
        (glass !== null && glass.contains(hit)) ||
        Boolean(hit.closest(".weather-rain-glass"));
      const insideTarget = el === hit || el.contains(hit);
      if ((hitBackdrop || hitScene || hitGlass) && !insideTarget) {
        problems.push(
          `「${text}」被天气层遮挡（命中 ${hit.tagName}.${String((hit as HTMLElement).className).slice(0, 40)}）`,
        );
      }
    }

    return {
      backdropPointer,
      scenePointer,
      glassPointer,
      checked: sampled.length,
      problems,
    };
  });

  expect(
    result.backdropPointer,
    `${label} .weather-backdrop pointer-events`,
  ).toBe("none");
  expect(result.scenePointer, `${label} .weather-scene pointer-events`).toBe(
    "none",
  );
  if (result.glassPointer !== null) {
    expect(
      result.glassPointer,
      `${label} .weather-rain-glass pointer-events`,
    ).toBe("none");
  }
  expect(result.checked, `${label} 应抽样到可点击控件`).toBeGreaterThan(0);
  expect(result.problems, `${label} 全局场景遮挡点击情况`).toEqual([]);
}

type Rect = { left: number; top: number; right: number; bottom: number };

function rectsOverlap(a: Rect, b: Rect) {
  return !(
    a.right <= b.left + 0.5 ||
    a.left >= b.right - 0.5 ||
    a.bottom <= b.top + 0.5 ||
    a.top >= b.bottom - 0.5
  );
}

async function elementRect(locator: Locator): Promise<Rect> {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    } as Rect & { width: number; height: number };
  });
}

/** 附近返回按钮触控目标 >=44x44、完整落在视口内，且不与移动底栏（若当前可见）重叠。 */
export async function expectNearbyExitWellPlaced(page: Page, label: string) {
  const exit = nearbyExitButton(page);
  await expect(
    exit,
    `${label} 附近时应有唯一 .weather-nearby-exit`,
  ).toHaveCount(1);
  await expect(exit).toBeVisible();
  await expect(exit).toHaveAccessibleName(/返回城市/);
  await expect(page.locator(".weather-nearby-exit")).toHaveCount(1);

  const box = await elementRect(exit);
  const vw = await page.evaluate(() => document.documentElement.clientWidth);
  expect(
    box.right - box.left,
    `${label} 返回城市按钮宽度`,
  ).toBeGreaterThanOrEqual(44);
  expect(
    box.bottom - box.top,
    `${label} 返回城市按钮高度`,
  ).toBeGreaterThanOrEqual(44);
  expect(box.left, `${label} 返回城市按钮不超出左缘`).toBeGreaterThanOrEqual(
    -1,
  );
  expect(box.right, `${label} 返回城市按钮不超出右缘`).toBeLessThanOrEqual(
    vw + 1,
  );

  const mobileNav = mobileCoreNav(page);
  if (await mobileNav.isVisible()) {
    const navBox = await elementRect(mobileNav);
    expect(
      navBox.right - navBox.left,
      `${label} 移动底栏应真实可见非零宽`,
    ).toBeGreaterThan(0);
    expect(
      rectsOverlap(box, navBox),
      `${label} 附近返回按钮不应与移动底栏重叠（按钮 bottom=${Math.round(box.bottom)}，底栏 top=${Math.round(navBox.top)}）`,
    ).toBe(false);
  }
}

export type GlobalScreenshotOptions = {
  condition?: string;
  day?: boolean;
  force?: number;
  reduced?: boolean;
  theme?: "light" | "dark";
};

/**
 * 保存全站代表页面截图（文件名 weather-global-*）：
 * - 等字体就绪、回到页面顶部、背板交叉淡化收尾（不干扰正在展示的页面状态）；
 * - 对背板内动画调用 Web Animations pause() 固定当前自然相位（粒子位置保持现状，绝不跳回起点），
 *   截图传 animations: "allow"（不用 Playwright 禁用动画选项），截完在 finally 里恢复播放。
 */
export async function captureGlobalWeatherScreenshot(
  page: Page,
  slug: string,
  options: GlobalScreenshotOptions = {},
) {
  const scene = await expectSingleGlobalScene(page);
  await expect(weatherBackdrop(page)).toBeVisible();
  if (options.condition !== undefined) {
    await expect(scene).toHaveAttribute(
      "data-weather-scene",
      options.condition,
    );
  }
  if (options.day !== undefined) {
    await expect(scene).toHaveAttribute("data-day", String(options.day));
  }
  if (options.force !== undefined) {
    await expect(scene).toHaveAttribute(
      "data-weather-force",
      String(options.force),
    );
  }
  if (options.theme !== undefined) {
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      options.theme,
    );
  }

  await page.evaluate(() => document.fonts.ready.then(() => true));
  await expect
    .poll(() => page.evaluate(() => document.fonts.status))
    .toBe("loaded");

  await page.evaluate(() => window.scrollTo(0, 0));
  await nextAnimationFrames(page, 2);

  const animated =
    !options.reduced && (await scene.getAttribute("data-animated")) === "true";
  if (animated) {
    await expect(scene).toHaveAttribute("data-paused", "false");
    await expect(scene.locator(".weather-scene-frame")).toHaveCount(1);
    await expect(scene.locator(".weather-scene-frame").first()).toHaveCSS(
      "opacity",
      "1",
    );
    const condition =
      options.condition ?? (await scene.getAttribute("data-weather-scene"));
    if (condition === "rain" || condition === "thunderstorm") {
      await expect(globalRainGlass(page)).toHaveCount(1);
      await expect(globalRainGlass(page)).toHaveAttribute(
        "data-paused",
        "false",
      );
      await expect(page.locator(".weather-ground-impacts")).toHaveCount(1);
      await expect(page.locator(".weather-ground-impacts")).toHaveAttribute(
        "data-paused",
        "false",
      );
    }
  } else {
    await expect(scene).toHaveAttribute("data-animated", "false");
    await expect(page.locator(".weather-rain-glass")).toHaveCount(0);
    await expect(page.locator(".weather-ground-impacts")).toHaveCount(0);
    await expect(page.locator(".weather-card-rain:visible")).toHaveCount(0);
  }

  await page.evaluate(() => {
    const roots = [
      ...document.querySelectorAll(".weather-backdrop, .weather-card-rain"),
    ];
    const paused: Animation[] = [];
    const seen = new Set<Animation>();
    for (const root of roots) {
      for (const animation of root.getAnimations({ subtree: true })) {
        if (animation.playState === "running" && !seen.has(animation)) {
          animation.pause();
          paused.push(animation);
          seen.add(animation);
        }
      }
    }
    (
      window as unknown as {
        __weatherGlobalShotPaused?: Animation[];
      }
    ).__weatherGlobalShotPaused = paused;
  });
  await nextAnimationFrames(page, 1);
  await expect
    .poll(() =>
      page.evaluate(() =>
        [
          ...document.querySelectorAll(".weather-backdrop, .weather-card-rain"),
        ].reduce(
          (count, root) =>
            count +
            root
              .getAnimations({ subtree: true })
              .filter((animation) => animation.playState === "running").length,
          0,
        ),
      ),
    )
    .toBe(0);

  const fileName = `${slug}-${test.info().project.name}.png`;
  const path = test.info().outputPath(fileName);
  try {
    await page.mouse.move(0, 0);
    await page.screenshot({ path, animations: "allow" });
  } finally {
    await page.evaluate(() => {
      const host = window as unknown as {
        __weatherGlobalShotPaused?: Animation[];
      };
      for (const animation of host.__weatherGlobalShotPaused ?? []) {
        animation.play();
      }
      delete host.__weatherGlobalShotPaused;
    });
  }

  test
    .info()
    .attachments.push({ name: fileName, path, contentType: "image/png" });
  return fileName;
}
