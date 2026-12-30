import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoAxeViolations, signIn } from "./helpers";
import {
  expectSceneCssAnimationsPaused,
  expectSceneCssAnimationsRunning,
  expectScenePhaseAdvancing,
  expectWeatherFitsAndTouchable,
  setDocumentHidden,
} from "./weather-helpers";

// 恢复和直连接口写入都走完整三城市字段：只传旧字段会把 boyCity/girlCity/defaultCity 清掉。
function payload(settings: Record<string, unknown>) {
  return {
    enabled: settings.enabled,
    defaultCity: settings.defaultCity ?? "",
    boyCity: settings.boyCity ?? "",
    girlCity: settings.girlCity ?? "",
    ambientEnabled: settings.ambientEnabled,
    nearbyEnabled: settings.nearbyEnabled,
    animationIntensity: settings.animationIntensity,
  };
}

async function postWeatherSettings(
  page: Page,
  settings: Record<string, unknown>,
) {
  const me = await (await page.request.get("/api/v1/me")).json();
  return page.request.post("/api/v1/admin/weather", {
    headers: { "x-csrf-token": me.csrfToken },
    data: payload(settings),
  });
}

async function getWeatherSettings(page: Page) {
  const response = await page.request.get("/api/v1/admin/weather");
  expect(response.status()).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

test.describe("天气与氛围设置", () => {
  // 这组用例会改 writer 沙箱的 Weather 配置，串行执行并在 finally 恢复，避免互相覆盖。
  test.describe.configure({ mode: "serial" });

  test("独立天气设置可分别保存男生/女生城市并立即作用于首页，接口不回显服务地址", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    await signIn(page, "boy");
    const before = await getWeatherSettings(page);
    expect(before).toHaveProperty("defaultCity");
    expect(before).toHaveProperty("boyCity");
    expect(before).toHaveProperty("girlCity");
    expect(before).not.toHaveProperty("forecastBaseUrl");
    expect(before).not.toHaveProperty("geocodingBaseUrl");
    expect(before).not.toHaveProperty("defaultLatitude");

    try {
      await page.goto("/admin/settings");
      const form = page.getByRole("form", { name: "天气与氛围" });
      await expect(form).toBeVisible();

      const boyCity = form.getByLabel("男生城市", { exact: true });
      const girlCity = form.getByLabel("女生城市", { exact: true });
      await expect(boyCity).toBeVisible();
      await expect(girlCity).toBeVisible();
      await expect(boyCity).toHaveValue(String(before.boyCity ?? ""));
      await expect(girlCity).toHaveValue(String(before.girlCity ?? ""));
      // 双人模式分别设置双方城市，不再用单一「默认城市」输入框。
      await expect(form.getByLabel("默认城市", { exact: true })).toHaveCount(0);

      // 故意交叉填写，验证男生/女生字段分别落到 boy/girl，而不是写死顺序。
      await boyCity.fill("雪夜城");
      await girlCity.fill("晴天市");
      await form.getByLabel("启用全站天气", { exact: true }).check();
      await form.getByLabel("启用天气动画", { exact: true }).uncheck();
      await form.getByLabel("允许使用附近天气", { exact: true }).uncheck();
      await form
        .getByLabel("动画强度", { exact: true })
        .selectOption("standard");
      await form.getByRole("button", { name: "保存天气设置" }).click();
      await expect(page.getByText("天气与氛围设置已经保存。")).toBeVisible();

      const saved = await getWeatherSettings(page);
      expect(saved).toMatchObject({
        enabled: true,
        boyCity: "雪夜城",
        girlCity: "晴天市",
        ambientEnabled: false,
        nearbyEnabled: false,
        animationIntensity: "standard",
      });
      expect(saved).not.toHaveProperty("forecastBaseUrl");
      expect(saved).not.toHaveProperty("geocodingBaseUrl");

      const weatherResponse = await page.request.get("/api/v1/weather");
      expect(weatherResponse.status()).toBe(200);
      const pair = await weatherResponse.json();
      expect(pair).toMatchObject({
        ok: true,
        boy: {
          locationLabel: "雪夜城",
          condition: "snow",
          conditionText: "中雪",
        },
        girl: {
          locationLabel: "晴天市",
          condition: "clear",
          conditionText: "晴",
        },
      });

      await page.goto("/");
      const card = page.getByRole("region", { name: "当前天气" });
      await expect(card).toHaveCount(1);
      const place = card.locator(".weather-card-place");
      // 匿名访客默认先看男生城市（刚保存为雪夜城）。
      await expect(place.locator(":scope > p").nth(0)).toHaveText("雪夜城");
      await expect(place.locator(":scope > p").nth(1)).toHaveText("中雪");
      const boyButton = page.getByRole("button", { name: /阿明.*雪夜城/ });
      const girlButton = page.getByRole("button", { name: /小予.*晴天市/ });
      await expect(boyButton).toHaveAttribute("aria-pressed", "true");
      await expect(girlButton).toHaveAttribute("aria-pressed", "false");

      const scene = page.locator(".weather-scene");
      await expect(scene).toHaveCount(1);
      await expect(scene).toHaveAttribute("data-weather-scene", "snow");
      await expect(scene).toHaveAttribute("data-animated", "false");
      await expect(
        page.getByRole("button", { name: "使用附近天气" }),
      ).toHaveCount(0);

      // 保存时关闭了动画，切到另一城仍然不启用动画场景。
      await girlButton.click();
      await expect(place.locator(":scope > p").nth(0)).toHaveText("晴天市");
      await expect(place.locator(":scope > p").nth(1)).toHaveText("晴");
      await expect(girlButton).toHaveAttribute("aria-pressed", "true");
      await expect(boyButton).toHaveAttribute("aria-pressed", "false");
      await expect(scene).toHaveCount(1);
      await expect(scene).toHaveAttribute("data-weather-scene", "clear");
      await expect(scene).toHaveAttribute("data-animated", "false");
      await expect(card).toHaveCount(1);
    } finally {
      const restored = await postWeatherSettings(page, before);
      expect(restored.status(), "恢复天气配置").toBe(200);
    }
  });

  test("旧配置仅 DefaultCity 时双方回退同城，整体关闭返回 204 且不渲染天气场景", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    await signIn(page, "boy");
    const before = await getWeatherSettings(page);

    try {
      const legacySaved = await postWeatherSettings(page, {
        ...before,
        enabled: true,
        defaultCity: "雪夜城",
        boyCity: "",
        girlCity: "",
      });
      expect(legacySaved.status()).toBe(200);

      const legacyResponse = await page.request.get("/api/v1/weather");
      expect(legacyResponse.status()).toBe(200);
      const legacy = await legacyResponse.json();
      expect(legacy).toMatchObject({
        ok: true,
        boy: {
          locationLabel: "雪夜城",
          condition: "snow",
          conditionText: "中雪",
        },
        girl: {
          locationLabel: "雪夜城",
          condition: "snow",
          conditionText: "中雪",
        },
      });

      await page.goto("/");
      const scene = page.locator(".weather-scene");
      await expect(scene).toHaveCount(1);
      await expect(scene).toHaveAttribute("data-weather-scene", "snow");

      const offSaved = await postWeatherSettings(page, {
        ...before,
        enabled: false,
      });
      expect(offSaved.status()).toBe(200);

      const offResponse = await page.request.get("/api/v1/weather");
      expect(offResponse.status()).toBe(204);
      expect(await offResponse.text()).toBe("");

      await page.goto("/");
      await expect(page.locator(".weather-scene")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    } finally {
      const restored = await postWeatherSettings(page, before);
      expect(restored.status(), "恢复天气配置").toBe(200);
    }
  });

  test("一方城市上游故障时聚合接口部分可用，首页仍能切到可用城市", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    await signIn(page, "boy");
    const before = await getWeatherSettings(page);

    try {
      const saved = await postWeatherSettings(page, {
        ...before,
        enabled: true,
        defaultCity: "",
        boyCity: "故障城",
        girlCity: "晴天市",
        ambientEnabled: true,
        nearbyEnabled: true,
        animationIntensity: "subtle",
      });
      expect(saved.status()).toBe(200);

      const response = await page.request.get("/api/v1/weather");
      expect(response.status()).toBe(200);
      const body = await response.json();
      expect(body.ok).toBe(true);
      expect(body.boy).toBeNull();
      expect(body.girl).toMatchObject({
        locationLabel: "晴天市",
        condition: "clear",
        conditionText: "晴",
      });

      await page.goto("/");
      const card = page.getByRole("region", { name: "当前天气" });
      await expect(card).toHaveCount(1);
      await expect(card).toBeVisible();

      // 切换按钮在卡片顶部（与卡片同级），故障城按钮文字含配置的城市名。
      const boySwitch = page.getByRole("button", {
        name: /阿明.*故障城/,
      });
      const girlSwitch = page.getByRole("button", {
        name: /小予.*晴天市/,
      });
      await expect(boySwitch).toBeVisible();
      await expect(girlSwitch).toBeVisible();

      // 故障城空态不影响页面其它内容；切到可用城市后恢复卡片和唯一场景。
      await boySwitch.click();
      await expect(card).toContainText("天气暂时不可用");
      await expect(boySwitch).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".weather-scene")).toHaveCount(0);

      await girlSwitch.click();

      const place = card.locator(".weather-card-place");
      await expect(place.locator(":scope > p").nth(0)).toHaveText("晴天市");
      await expect(place.locator(":scope > p").nth(1)).toHaveText("晴");
      await expect(girlSwitch).toHaveAttribute("aria-pressed", "true");
      const scene = page.locator(".weather-scene");
      await expect(scene).toHaveCount(1);
      await expect(scene).toHaveAttribute("data-weather-scene", "clear");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      // 固定全站背景滚到页脚不暂停；只有真正进入后台才冻结，回前台后继续。
      await expect(scene).toHaveAttribute("data-paused", "false");
      await expectSceneCssAnimationsRunning(page);
      await page.locator("footer").scrollIntoViewIfNeeded();
      await expect(scene).toHaveAttribute("data-paused", "false");
      await expectSceneCssAnimationsRunning(page);
      await expectScenePhaseAdvancing(page);

      await card.scrollIntoViewIfNeeded();
      await expect(scene).toHaveAttribute("data-paused", "false");
      await expectSceneCssAnimationsRunning(page);

      try {
        await setDocumentHidden(page, true);
        await expect(scene).toHaveAttribute("data-paused", "true");
        await expectSceneCssAnimationsPaused(page);
        await setDocumentHidden(page, false);
        await expect(scene).toHaveAttribute("data-paused", "false");
        await expectSceneCssAnimationsRunning(page);
      } finally {
        await setDocumentHidden(page, false);
      }
    } finally {
      const restored = await postWeatherSettings(page, before);
      expect(restored.status(), "恢复天气配置").toBe(200);
    }
  });

  test("超长城市名与长按钮文案在 320px、手机触控与横屏下不溢出且按钮不小于 44px", async ({
    page,
    browser,
    baseURL,
    isMobile,
  }) => {
    // 只在写桌面项目改 writer 配置，避免与写手机项目并行互相覆盖；手机触控用独立 context 覆盖。
    if (isMobile) test.skip();
    test.setTimeout(60_000);

    await signIn(page, "boy");
    const before = await getWeatherSettings(page);
    const longBoyCity =
      "新疆维吾尔自治区伊犁哈萨克自治州昭苏县夏塔古道国家森林公园深处气象观测与生态研学旅行综合服务站";
    const longGirlCity =
      "Nord-Norge-Tromso-Longyearbyen-Arctic-Weather-Observatory-Station-0123456789-极夜长城气象联合观测与科学考察总站";
    // 后端允许城市名最长 120 个字符，这里故意压到长中文与无空格超长英文两种极限。
    expect(longBoyCity.length).toBeLessThanOrEqual(120);
    expect(longGirlCity.length).toBeLessThanOrEqual(120);
    expect(longGirlCity.length).toBeGreaterThan(60);

    const openedContexts: BrowserContext[] = [];
    const contextErrors: string[] = [];

    const verifyLongCities = async (target: Page, label: string) => {
      const card = target.getByRole("region", { name: "当前天气" });
      const city = card
        .locator(".weather-card-place")
        .locator(":scope > p")
        .nth(0);
      const switchButtons = target
        .locator(".weather-city-switch")
        .getByRole("button");
      await expect(card).toHaveCount(1);
      await expect(switchButtons).toHaveCount(2);
      await expect(switchButtons.nth(0)).toContainText(longBoyCity);
      await expect(switchButtons.nth(1)).toContainText(longGirlCity);

      // 首屏 SSR 按钮在水合完成前就能被点到，用 toPass 把“点击+生效”一起重试，杜绝水合竞态。
      await expect(async () => {
        await switchButtons.nth(0).click();
        await expect(switchButtons.nth(0)).toHaveAttribute(
          "aria-pressed",
          "true",
          { timeout: 1_500 },
        );
        await expect(city).toHaveText(longBoyCity, { timeout: 1_500 });
      }).toPass({ timeout: 10_000 });
      await expectWeatherFitsAndTouchable(target, `${label} 男生长城市名`);

      await expect(async () => {
        await switchButtons.nth(1).click();
        await expect(switchButtons.nth(1)).toHaveAttribute(
          "aria-pressed",
          "true",
          { timeout: 1_500 },
        );
        await expect(city).toHaveText(longGirlCity, { timeout: 1_500 });
      }).toPass({ timeout: 10_000 });
      await expectWeatherFitsAndTouchable(target, `${label} 女生长城市名`);
    };

    try {
      const saved = await postWeatherSettings(page, {
        ...before,
        enabled: true,
        defaultCity: "",
        boyCity: longBoyCity,
        girlCity: longGirlCity,
        ambientEnabled: true,
        nearbyEnabled: true,
      });
      expect(saved.status()).toBe(200);

      await page.goto("/");
      await verifyLongCities(page, "写桌面默认视口");

      await page.setViewportSize({ width: 320, height: 720 });
      await verifyLongCities(page, "桌面缩窄 320px");

      for (const viewport of [
        { width: 320, height: 720 },
        { width: 390, height: 844 },
        { width: 667, height: 375 },
      ]) {
        const context = await browser.newContext({
          baseURL,
          viewport,
          isMobile: true,
          hasTouch: true,
          colorScheme: "light",
          locale: "zh-CN",
          timezoneId: "Asia/Shanghai",
        });
        openedContexts.push(context);
        const touchPage = await context.newPage();
        touchPage.on("pageerror", (error) => contextErrors.push(error.message));
        touchPage.on("console", (message) => {
          if (message.type() === "error") contextErrors.push(message.text());
        });
        await touchPage.goto("/");
        await verifyLongCities(
          touchPage,
          `触控 ${viewport.width}x${viewport.height}`,
        );
        if (viewport.width === 320) {
          await expectNoAxeViolations(touchPage);
        }
      }

      expect(contextErrors).toEqual([]);
    } finally {
      for (const context of openedContexts) await context.close();
      const restored = await postWeatherSettings(page, before);
      expect(restored.status(), "恢复天气配置").toBe(200);
    }
  });

  test("天气设置表单的男生/女生城市标签、提示和控件通过 axe", async ({
    page,
    isMobile,
  }) => {
    if (isMobile) test.skip();
    await signIn(page, "boy");
    await page.goto("/admin/settings");
    const form = page.getByRole("form", { name: "天气与氛围" });
    await expect(form).toBeVisible();
    await expect(form.getByLabel("男生城市", { exact: true })).toBeVisible();
    await expect(form.getByLabel("女生城市", { exact: true })).toBeVisible();
    await expect(form.getByLabel("默认城市", { exact: true })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});
