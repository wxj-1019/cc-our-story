import { render, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WeatherData } from "@/lib/api-types";

const reducedMotion = vi.hoisted(() => ({ value: false }));
const hydratedMock = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => hydratedMock() }));
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  return { ...actual, useReducedMotion: () => reducedMotion.value };
});

import {
  RAIN_LAYER_FADE,
  isCloudShadowActive,
  isRainLayerActive,
  isWeatherMotionEnabled,
} from "./weather-motion";
import { skyPhase, WeatherScene, windVariables } from "./weather-scene";

function weather(overrides: Partial<WeatherData> = {}): WeatherData {
  return {
    ok: true,
    locationLabel: "测试",
    temperatureC: 12,
    apparentTemperatureC: 11,
    humidityPercent: 70,
    windSpeedKph: 10,
    wmoCode: 61,
    condition: "rain",
    conditionText: "小雨",
    intensity: 1,
    isDay: true,
    observedAt: "2025-12-31T23:20:00+00:00",
    observedAtText: "07:20",
    fetchedAt: "2026-01-01T00:00:00+00:00",
    stale: false,
    ambientEnabled: true,
    animationIntensity: "subtle",
    nearbyEnabled: true,
    ...overrides,
  };
}

function getElement<T extends Element = HTMLElement>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`未找到元素: ${selector}`);
  return element;
}

/** SSR 原样输出 style 字符串而客户端经 CSSOM 写回带空格，比较前统一自定义属性格式。 */
function normalizeInlineStyleSpacing(markup: string): string {
  return markup.replace(/ style="([^"]*)"/g, (_match, style: string) => {
    const body = style
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => part.replace(/\s*:\s*/, ":"))
      .join(";");
    return ` style="${body}"`;
  });
}

beforeEach(() => {
  reducedMotion.value = false;
  hydratedMock.mockReset();
  hydratedMock.mockReturnValue(true);
});

describe("WeatherScene V2 景深", () => {
  it.each([
    ["clear", true, ["weather-sun-corona", "weather-sun-rays"]],
    ["clear", false, ["weather-moon-crescent", "weather-stars-far"]],
    [
      "cloudy",
      true,
      ["weather-cloud-far", "weather-cloud-mid", "weather-cloud-near"],
    ],
    [
      "rain",
      true,
      [
        "weather-rain-veil",
        "weather-raindrop",
        "weather-ripple",
        "weather-rain-streak",
      ],
    ],
    ["snow", false, ["weather-snow-far", "weather-snowflake"]],
    ["fog", true, ["weather-fog-far", "weather-fog-mid", "weather-fog-near"]],
    [
      "thunderstorm",
      true,
      ["weather-distant-glow", "weather-rain-veil", "weather-rain-streak"],
    ],
  ])("%s / 白天=%s 动态景深结构完整且不含撞击", (condition, isDay, classes) => {
    const { container } = render(
      <WeatherScene weather={weather({ condition, isDay })} paused={false} />,
    );

    const scene = getElement(container, ".weather-scene");
    expect(scene.getAttribute("data-animated")).toBe("true");
    expect(getElement(scene, ".weather-scene-frame")).toBeTruthy();
    for (const className of classes) {
      expect(scene.querySelector(`.${className}`)).not.toBeNull();
    }
    expect(
      scene.querySelectorAll(".weather-particle").length,
    ).toBeLessThanOrEqual(28);
    expect(scene.querySelector(".weather-rain-impact")).toBeNull();
    expect(scene.querySelector(".weather-rain-impacts")).toBeNull();
  });

  it("SSR/未水合只输出唯一静态剪影场景，normal 与 reduce 逐字节一致且无 ground/glass/粒子", () => {
    hydratedMock.mockReturnValue(false);
    for (const [condition, className] of [
      ["clear", "weather-static-clear-day"],
      ["cloudy", "weather-static-cloudy"],
      ["rain", "weather-static-rain"],
      ["snow", "weather-static-snow"],
      ["fog", "weather-static-fog"],
      ["thunderstorm", "weather-static-thunderstorm"],
    ] as const) {
      reducedMotion.value = false;
      const normal = renderToStaticMarkup(
        <WeatherScene weather={weather({ condition })} paused={false} />,
      );
      reducedMotion.value = true;
      const reduce = renderToStaticMarkup(
        <WeatherScene weather={weather({ condition })} paused={false} />,
      );
      expect(reduce).toBe(normal);

      const doc = new DOMParser().parseFromString(normal, "text/html");
      expect(doc.querySelectorAll(".weather-scene")).toHaveLength(1);
      const scene = doc.querySelector(".weather-scene")!;
      expect(scene.getAttribute("data-animated")).toBe("false");
      expect(scene.getAttribute("data-reduced-motion")).toBe("false");
      expect(doc.querySelectorAll(".weather-scene-frame")).toHaveLength(1);
      const frame = doc.querySelector(`.${className}`)!;
      expect(frame.getAttribute("data-scene-condition")).toBe(condition);
      expect(frame.querySelector(".weather-scene-still")).not.toBeNull();
      for (const forbidden of [
        ".weather-particle",
        ".weather-rain-veil",
        ".weather-rain-streak",
        ".weather-rain-impact",
        ".weather-rain-impacts",
        ".weather-ripple",
        ".weather-snowflake",
        ".weather-sun-corona",
        ".weather-ground-impacts",
        ".weather-rain-glass",
      ]) {
        expect(doc.querySelector(forbidden), forbidden).toBeNull();
      }
      expect(normal).not.toContain("opacity:0");
    }
  });

  it("客户端未水合首帧与 SSR 渲染的 DOM 完全一致；水合后首次激活直接显示不播 0.85s 淡入，后续雨↔非雨交叉淡化", () => {
    hydratedMock.mockReturnValue(false);
    const input = weather({ condition: "rain" });
    const ssr = renderToStaticMarkup(
      <WeatherScene weather={input} paused={false} />,
    );
    const { container, rerender } = render(
      <WeatherScene weather={input} paused={false} />,
    );
    expect(normalizeInlineStyleSpacing(container.innerHTML)).toBe(
      normalizeInlineStyleSpacing(ssr),
    );
    expect(container.querySelector(".weather-particle")).toBeNull();

    hydratedMock.mockReturnValue(true);
    rerender(<WeatherScene weather={input} paused={false} />);
    const scene = getElement(container, ".weather-scene");
    expect(scene.getAttribute("data-animated")).toBe("true");
    expect(container.querySelectorAll(".weather-scene-frame")).toHaveLength(1);
    const firstFrame = getElement<HTMLElement>(
      container,
      ".weather-scene-frame",
    );
    expect(firstFrame.style.opacity).toBe("1");
    expect(container.querySelectorAll(".weather-rain-streak")).toHaveLength(14);

    rerender(
      <WeatherScene weather={weather({ condition: "snow" })} paused={false} />,
    );
    expect(container.querySelectorAll(".weather-scene-frame")).toHaveLength(2);
  });

  it("真实天气强度进入场景且重复 SSR 完全一致", () => {
    const input = weather({ condition: "rain", intensity: 3 });
    const first = renderToStaticMarkup(
      <WeatherScene weather={input} paused={false} />,
    );
    const second = renderToStaticMarkup(
      <WeatherScene weather={input} paused={false} />,
    );

    expect(first).toBe(second);
    expect(first).toContain('data-weather-force="3"');
  });

  it("天气改变时新旧两帧同时存在，真正交叉淡化", () => {
    const { container, rerender } = render(
      <WeatherScene weather={weather({ condition: "clear" })} paused={false} />,
    );

    rerender(
      <WeatherScene weather={weather({ condition: "rain" })} paused={false} />,
    );

    const frames = container.querySelectorAll(".weather-scene-frame");
    expect(frames).toHaveLength(2);
    expect(
      [...frames].map((frame) => frame.getAttribute("data-scene-key")),
    ).toEqual(
      expect.arrayContaining(["clear-day-1-subtle", "rain-day-1-subtle"]),
    );
  });

  it("交叉淡化时每一帧保留自己的雨强、整体强度与风场变量", () => {
    const { container, rerender } = render(
      <WeatherScene
        weather={weather({ intensity: 1, windSpeedKph: 5, wmoCode: 61 })}
        paused={false}
      />,
    );
    rerender(
      <WeatherScene
        weather={weather({
          intensity: 3,
          animationIntensity: "standard",
          windSpeedKph: 32,
          wmoCode: 95,
        })}
        paused={false}
      />,
    );

    const frames = [
      ...container.querySelectorAll<HTMLElement>(".weather-scene-frame"),
    ];
    expect(frames).toHaveLength(2);
    expect(frames.map((frame) => frame.getAttribute("data-scene-key"))).toEqual(
      expect.arrayContaining(["rain-day-1-subtle", "rain-day-3-standard"]),
    );
    expect(
      frames.map((frame) => frame.getAttribute("data-weather-force")),
    ).toEqual(expect.arrayContaining(["1", "3"]));
    expect(frames.map((frame) => frame.getAttribute("data-intensity"))).toEqual(
      expect.arrayContaining(["subtle", "standard"]),
    );

    const oldFrame = frames.find(
      (frame) => frame.getAttribute("data-scene-key") === "rain-day-1-subtle",
    );
    const newFrame = frames.find(
      (frame) => frame.getAttribute("data-scene-key") === "rain-day-3-standard",
    );
    expect(oldFrame?.getAttribute("data-wmo-code")).toBe("61");
    expect(oldFrame?.style.getPropertyValue("--rain-angle")).toBe("8deg");
    expect(newFrame?.getAttribute("data-wmo-code")).toBe("95");
    expect(newFrame?.style.getPropertyValue("--rain-angle")).toBe("22deg");
    expect(newFrame?.style.getPropertyValue("--cloud-drift")).toBe("3.5rem");
  });
});

describe("WeatherScene wmoCode 与风场变量", () => {
  it("动态帧与静态帧都输出真实 wmoCode", () => {
    const { container: dynamicContainer } = render(
      <WeatherScene
        weather={weather({ condition: "cloudy", wmoCode: 3 })}
        paused={false}
      />,
    );
    expect(
      getElement(dynamicContainer, ".weather-scene-frame").getAttribute(
        "data-wmo-code",
      ),
    ).toBe("3");
    expect(dynamicContainer.innerHTML).toContain('data-weather-scene="cloudy"');

    const staticMarkup = renderToStaticMarkup(
      <WeatherScene
        weather={weather({
          condition: "cloudy",
          wmoCode: 2,
          ambientEnabled: false,
        })}
        paused={false}
      />,
    );
    expect(staticMarkup).toContain('data-wmo-code="2"');
    expect(staticMarkup).toContain("weather-static-cloudy");
  });

  it.each([
    [0, "8deg", "1rem"],
    [5, "8deg", "1rem"],
    [9.9, "8deg", "1rem"],
    ["6", "8deg", "1rem"],
    [10, "14deg", "2rem"],
    [16, "14deg", "2rem"],
    [25, "14deg", "2rem"],
    ["20", "14deg", "2rem"],
    [25.1, "22deg", "3.5rem"],
    [40, "22deg", "3.5rem"],
    ["30", "22deg", "3.5rem"],
  ])(
    "风速 %s 映射为雨丝倾角 %s 与云层漂移 %s（动态和静态一致）",
    (windSpeedKph, angle, drift) => {
      const input = weather({
        condition: "rain",
        windSpeedKph: windSpeedKph as number | string,
      });
      const { container } = render(
        <WeatherScene weather={input} paused={false} />,
      );
      const animatedFrame = getElement(container, ".weather-scene-frame");
      expect(animatedFrame.style.getPropertyValue("--rain-angle")).toBe(angle);
      expect(animatedFrame.style.getPropertyValue("--cloud-drift")).toBe(drift);

      const staticMarkup = renderToStaticMarkup(
        <WeatherScene
          weather={{ ...input, ambientEnabled: false }}
          paused={false}
        />,
      );
      expect(staticMarkup).toContain("weather-static-rain");
      expect(staticMarkup).toContain(`--rain-angle:${angle}`);
      expect(staticMarkup).toContain(`--cloud-drift:${drift}`);
    },
  );

  it.each(["", "   ", "abc", Number.NaN, Number.POSITIVE_INFINITY, -8])(
    "不可用风速 %s 回退到中低风档默认而不是高档",
    (windSpeedKph) => {
      const { container } = render(
        <WeatherScene
          weather={weather({ windSpeedKph: windSpeedKph as number })}
          paused={false}
        />,
      );
      const frame = getElement(container, ".weather-scene-frame");
      const angle = frame.style.getPropertyValue("--rain-angle");
      const drift = frame.style.getPropertyValue("--cloud-drift");

      expect(angle).toBe("8deg");
      expect(drift).toBe("1rem");
      expect(angle).not.toBe("22deg");
    },
  );

  it("风场变量与 wmoCode 参与 SSR 输出且相同输入逐字节一致", () => {
    const inputs = [
      weather({ condition: "rain", windSpeedKph: 33, wmoCode: 80 }),
      weather({
        condition: "cloudy",
        windSpeedKph: "12",
        wmoCode: 2,
        ambientEnabled: false,
      }),
      weather({ condition: "unknown", windSpeedKph: "bad", wmoCode: 99 }),
    ];

    for (const input of inputs) {
      const first = renderToStaticMarkup(
        <WeatherScene weather={input} paused={false} />,
      );
      const second = renderToStaticMarkup(
        <WeatherScene weather={input} paused={false} />,
      );
      expect(first).toBe(second);
      expect(first).toContain(`data-wmo-code="${input.wmoCode}"`);
      expect(first).toMatch(/--rain-angle:\d+deg/);
      expect(first).toMatch(/--cloud-drift:[\d.]+rem/);
    }
  });
});

describe("WeatherScene 云源与雷暴层次", () => {
  it("rain 复用 heavy 云源且位于雨幕与雨滴之前，粒子总数不变且无撞击层", () => {
    const { container } = render(
      <WeatherScene weather={weather({ condition: "rain" })} paused={false} />,
    );
    const content = getElement(container, ".weather-scene-content");
    const children = [...content.children];
    const clouds = getElement(content, ".weather-clouds");
    const veil = getElement(content, ".weather-rain-veil");
    const streaksLayer = getElement(content, ".weather-rain-streaks");
    const rainNear = getElement(content, ".weather-rain-near");
    const ripplesLayer = getElement(content, ".weather-ripples");

    expect(clouds.classList.contains("weather-clouds-heavy")).toBe(true);
    // 每层云一条车道，车道里带一份右移一个视口宽的回声副本：3 层 × 2 = 6，循环无缝。
    expect(clouds.querySelectorAll(".weather-cloud-lane")).toHaveLength(3);
    expect(clouds.querySelectorAll(".weather-cloud-echo")).toHaveLength(3);
    expect(clouds.querySelectorAll(".weather-cloud")).toHaveLength(6);
    for (const lane of ["far", "mid", "near"]) {
      const laneEl = getElement(clouds, `.weather-cloud-lane-${lane}`);
      expect(laneEl.children).toHaveLength(2);
      expect(laneEl.children[0]!.className).toBe(
        `weather-cloud weather-cloud-${lane}`,
      );
      expect(laneEl.children[1]!.className).toBe("weather-cloud-echo");
      expect(
        laneEl.children[1]!.querySelector(`.weather-cloud-${lane}`),
      ).not.toBeNull();
    }
    expect(children.indexOf(clouds)).toBeLessThan(children.indexOf(veil));
    expect(children.indexOf(clouds)).toBeLessThan(children.indexOf(rainNear));
    expect(children.indexOf(veil)).toBeLessThan(children.indexOf(streaksLayer));
    expect(children.indexOf(streaksLayer)).toBeLessThan(
      children.indexOf(rainNear),
    );
    expect(children.indexOf(rainNear)).toBeLessThan(
      children.indexOf(ripplesLayer),
    );
    expect(children).toHaveLength(5);
    expect(container.querySelectorAll(".weather-particle")).toHaveLength(18);
    expect(container.querySelectorAll(".weather-raindrop")).toHaveLength(18);
    expect(container.querySelectorAll(".weather-ripple")).toHaveLength(6);
    expect(streaksLayer.children).toHaveLength(14);
    expect(container.querySelector(".weather-rain-impacts")).toBeNull();
    expect(container.querySelector(".weather-rain-impact")).toBeNull();
  });

  it("snow 复用普通云源且位于远雪与近雪之前，粒子总数不变", () => {
    const { container } = render(
      <WeatherScene weather={weather({ condition: "snow" })} paused={false} />,
    );
    const content = getElement(container, ".weather-scene-content");
    const children = [...content.children];
    const clouds = getElement(content, ".weather-clouds");
    const snowFar = getElement(content, ".weather-snow-far");
    const snowNear = getElement(content, ".weather-snow-near");

    expect(clouds.classList.contains("weather-clouds-heavy")).toBe(false);
    expect(clouds.querySelectorAll(".weather-cloud-lane")).toHaveLength(3);
    expect(clouds.querySelectorAll(".weather-cloud")).toHaveLength(6);
    expect(children.indexOf(clouds)).toBeLessThan(children.indexOf(snowFar));
    expect(children.indexOf(clouds)).toBeLessThan(children.indexOf(snowNear));
    expect(container.querySelectorAll(".weather-particle")).toHaveLength(18);
    expect(container.querySelectorAll(".weather-snowflake")).toHaveLength(18);
  });

  it("thunderstorm 的 distant-glow 位于 heavy 云层之前、雨层之后云外", () => {
    const { container } = render(
      <WeatherScene
        weather={weather({ condition: "thunderstorm" })}
        paused={false}
      />,
    );
    const content = getElement(container, ".weather-scene-content");
    const children = [...content.children];
    const glow = getElement(content, ".weather-distant-glow");
    const clouds = getElement(content, ".weather-clouds");
    const veil = getElement(content, ".weather-rain-veil");

    expect(clouds.classList.contains("weather-clouds-heavy")).toBe(true);
    expect(children.indexOf(glow)).toBeGreaterThanOrEqual(0);
    expect(children.indexOf(glow)).toBeLessThan(children.indexOf(clouds));
    expect(children.indexOf(clouds)).toBeLessThan(children.indexOf(veil));
    expect(container.querySelectorAll(".weather-particle")).toHaveLength(18);
    expect(container.querySelectorAll(".weather-distant-glow")).toHaveLength(1);

    const streaksLayer = getElement(content, ".weather-rain-streaks");
    const ripplesLayer = getElement(content, ".weather-ripples");
    expect(children.indexOf(veil)).toBeLessThan(children.indexOf(streaksLayer));
    expect(children.indexOf(streaksLayer)).toBeLessThan(
      children.indexOf(getElement(content, ".weather-rain-near")),
    );
    expect(
      children.indexOf(getElement(content, ".weather-rain-near")),
    ).toBeLessThan(children.indexOf(ripplesLayer));
    expect(container.querySelectorAll(".weather-rain-streak")).toHaveLength(14);
    expect(container.querySelectorAll(".weather-rain-impact")).toHaveLength(0);
    expect(container.querySelectorAll(".weather-rain-impacts")).toHaveLength(0);
    expect(container.querySelectorAll(".weather-ripple")).toHaveLength(6);
  });
});

describe("WeatherScene V2 静态降级", () => {
  it.each([
    ["clear", true, "weather-static-clear-day", 1],
    ["clear", false, "weather-static-clear-night", 1],
    ["cloudy", true, "weather-static-cloudy", 3],
    ["rain", true, "weather-static-rain", 61],
    ["snow", false, "weather-static-snow", 71],
    ["fog", true, "weather-static-fog", 45],
    ["thunderstorm", true, "weather-static-thunderstorm", 95],
    ["unknown", true, "weather-static-unknown", -1],
  ])(
    "reduce 下 %s 保留可辨识剪影与静态契约",
    async (condition, isDay, className, wmoCode) => {
      reducedMotion.value = true;
      const { container } = render(
        <WeatherScene
          weather={weather({ condition, isDay, wmoCode, windSpeedKph: 18 })}
          paused={false}
        />,
      );

      await waitFor(() =>
        expect(container.querySelector(`.${className}`)).not.toBeNull(),
      );
      const root = getElement(container, ".weather-scene");
      expect(root.getAttribute("data-reduced-motion")).toBe("true");
      expect(root.getAttribute("data-animated")).toBe("false");
      const frame = getElement(container, `.${className}`);
      expect(frame.getAttribute("data-wmo-code")).toBe(String(wmoCode));
      expect(frame.getAttribute("data-scene-condition")).toBe(condition);
      expect(frame.classList.contains("weather-scene-frame")).toBe(true);
      expect(frame.style.getPropertyValue("--rain-angle")).toBe("14deg");
      expect(frame.style.getPropertyValue("--cloud-drift")).toBe("2rem");
      expect(
        frame.querySelector(".weather-scene-content.weather-scene-still"),
      ).not.toBeNull();
      expect(container.querySelector(".weather-particle")).toBeNull();
      expect(container.querySelector(".weather-rain-veil")).toBeNull();
      expect(container.querySelector(".weather-rain-streak")).toBeNull();
      expect(container.querySelector(".weather-rain-impact")).toBeNull();
      expect(container.querySelector(".weather-rain-streaks")).toBeNull();
      expect(container.querySelector(".weather-rain-impacts")).toBeNull();
      expect(container.querySelector(".weather-rain-near")).toBeNull();
      expect(container.querySelector(".weather-ripple")).toBeNull();
    },
  );

  it.each([true, false])(
    "静态 cloudy（白天=%s）有多层云、光晕与 detail 且不使用粒子",
    (isDay) => {
      const { container } = render(
        <WeatherScene
          weather={weather({
            condition: "cloudy",
            isDay,
            wmoCode: 2,
            windSpeedKph: 28,
            ambientEnabled: false,
          })}
          paused={false}
        />,
      );

      const frame = getElement(container, ".weather-static-cloudy");
      expect(
        getElement(container, ".weather-scene").getAttribute("data-animated"),
      ).toBe("false");
      expect(frame.getAttribute("data-wmo-code")).toBe("2");
      expect(frame.style.getPropertyValue("--rain-angle")).toBe("22deg");
      expect(frame.style.getPropertyValue("--cloud-drift")).toBe("3.5rem");

      const still = getElement(frame, ".weather-scene-still");
      const orb = getElement(still, ".weather-static-orb");
      expect(
        orb.classList.contains(
          isDay ? "weather-static-sun" : "weather-static-moon",
        ),
      ).toBe(true);

      const clouds = [...still.querySelectorAll(".weather-static-cloud")];
      expect(clouds).toHaveLength(3);
      expect(
        clouds.map((cloud) => [
          cloud.classList.contains("weather-static-cloud-far"),
          cloud.classList.contains("weather-static-cloud-mid"),
          cloud.classList.contains("weather-static-cloud-near"),
        ]),
      ).toEqual([
        [true, false, false],
        [false, true, false],
        [false, false, true],
      ]);
      const detail = getElement(
        still,
        ".weather-static-detail.weather-static-detail-cloudy",
      );
      const stillChildren = [...still.children];
      expect(stillChildren.indexOf(orb)).toBeLessThan(
        stillChildren.indexOf(clouds[0]),
      );
      expect(stillChildren.indexOf(clouds[2])).toBeLessThan(
        stillChildren.indexOf(detail),
      );

      expect(still.querySelector(".weather-particle")).toBeNull();
      expect(still.querySelector(".weather-rain-veil")).toBeNull();
      expect(still.querySelector(".weather-rain-near")).toBeNull();
    },
  );

  it.each([true, false])(
    "unknown 静态（ambientEnabled=%s）的 weather-still-orb 带可定位尺寸类且非 0×0",
    (ambientEnabled) => {
      const { container } = render(
        <WeatherScene
          weather={weather({
            condition: "unknown",
            wmoCode: 0,
            ambientEnabled,
          })}
          paused={false}
        />,
      );

      const root = getElement(container, ".weather-scene");
      expect(root.getAttribute("data-weather-scene")).toBe("unknown");
      expect(root.getAttribute("data-animated")).toBe("false");
      expect(container.querySelectorAll(".weather-scene-frame")).toHaveLength(
        1,
      );

      const frame = getElement(container, ".weather-static-unknown");
      expect(frame.getAttribute("data-wmo-code")).toBe("0");
      expect(frame.style.getPropertyValue("--rain-angle")).toBe("14deg");
      const still = getElement(
        frame,
        ".weather-scene-content.weather-scene-still",
      );
      const orb = getElement(still, ".weather-still-orb");
      // weather-static-orb 在现有 CSS 中已带 position:absolute、11rem 宽与 aspect-ratio:1。
      expect(orb.classList.contains("weather-static-orb")).toBe(true);

      expect(still.querySelector(".weather-particle")).toBeNull();
      expect(still.querySelector(".weather-rain-veil")).toBeNull();
    },
  );
});

describe("WeatherScene 雨丝层（不含地面撞击）与共享激活判断", () => {
  function cssVar(el: HTMLElement, name: string): string {
    const value = el.style.getPropertyValue(name);
    if (!value) throw new Error(`${name} 变量缺失`);
    return value;
  }

  function cssNumber(el: HTMLElement, name: string, unit: string): number {
    const value = cssVar(el, name);
    expect(value.endsWith(unit)).toBe(true);
    return Number.parseFloat(value);
  }

  it("阴天云影激活判断：公共门控 + 仅阴天（雨/雷暴/晴/雪/雾/未知都不激活）", () => {
    const cloudy = weather({ condition: "cloudy" });
    expect(
      isCloudShadowActive(cloudy, { hydrated: true, reduced: false }),
    ).toBe(true);
    expect(
      isCloudShadowActive(cloudy, { hydrated: false, reduced: false }),
    ).toBe(false);
    expect(isCloudShadowActive(cloudy, { hydrated: true, reduced: true })).toBe(
      false,
    );
    expect(
      isCloudShadowActive(
        weather({ condition: "cloudy", ambientEnabled: false }),
        { hydrated: true, reduced: false },
      ),
    ).toBe(false);
    for (const condition of [
      "rain",
      "thunderstorm",
      "clear",
      "snow",
      "fog",
      "unknown",
    ]) {
      expect(
        isCloudShadowActive(weather({ condition }), {
          hydrated: true,
          reduced: false,
        }),
      ).toBe(false);
    }
    expect(isCloudShadowActive(null, { hydrated: true, reduced: false })).toBe(
      false,
    );
  });

  it("RAIN_LAYER_FADE 共享参数为 0.85s easeInOut，激活判断纳入 hydrated/reduce/ambient/雨况", () => {
    expect(RAIN_LAYER_FADE).toEqual({ duration: 0.85, ease: "easeInOut" });

    for (const condition of ["rain", "thunderstorm"]) {
      const w = weather({ condition });
      expect(isRainLayerActive(w, { hydrated: true, reduced: false })).toBe(
        true,
      );
      expect(isRainLayerActive(w, { hydrated: false, reduced: false })).toBe(
        false,
      );
      expect(isRainLayerActive(w, { hydrated: true, reduced: true })).toBe(
        false,
      );
      expect(
        isRainLayerActive(weather({ condition, ambientEnabled: false }), {
          hydrated: true,
          reduced: false,
        }),
      ).toBe(false);
      expect(
        isWeatherMotionEnabled(w, { hydrated: false, reduced: false }),
      ).toBe(false);
      expect(
        isWeatherMotionEnabled(w, { hydrated: true, reduced: false }),
      ).toBe(true);
    }
    for (const condition of ["clear", "snow", "cloudy", "fog", "unknown"]) {
      expect(
        isRainLayerActive(weather({ condition }), {
          hydrated: true,
          reduced: false,
        }),
      ).toBe(false);
    }
    expect(isRainLayerActive(null, { hydrated: true, reduced: false })).toBe(
      false,
    );
  });

  it.each(["rain", "thunderstorm"])(
    "%s 包含 veil、14 雨丝、18 雨滴与 6 涟漪，不再输出任何 impact 节点或容器",
    (condition) => {
      const { container } = render(
        <WeatherScene weather={weather({ condition })} paused={false} />,
      );
      const content = getElement(container, ".weather-scene-content");
      const children = [...content.children];

      const veil = getElement(content, ".weather-rain-veil");
      const streaksLayer = getElement(content, ".weather-rain-streaks");
      const rainNear = getElement(content, ".weather-rain-near");
      const ripplesLayer = getElement(content, ".weather-ripples");

      expect(container.querySelectorAll(".weather-rain-veil")).toHaveLength(1);
      expect(container.querySelectorAll(".weather-rain-streaks")).toHaveLength(
        1,
      );
      expect(container.querySelectorAll(".weather-rain-impacts")).toHaveLength(
        0,
      );
      expect(streaksLayer.tagName).toBe("DIV");
      expect(streaksLayer.parentElement).toBe(content);

      const streaks = [...streaksLayer.children] as HTMLElement[];
      const drops = [...rainNear.children] as HTMLElement[];
      const ripples = [...ripplesLayer.children] as HTMLElement[];

      expect(streaks).toHaveLength(14);
      expect(drops).toHaveLength(18);
      expect(ripples).toHaveLength(6);

      for (const streak of streaks) {
        expect(streak.tagName).toBe("SPAN");
        expect(streak.className).toBe("weather-rain-streak");
        expect(streak.classList.contains("weather-particle")).toBe(false);
      }
      for (const drop of drops) {
        expect(drop.classList.contains("weather-particle")).toBe(true);
        expect(drop.classList.contains("weather-raindrop")).toBe(true);
      }

      expect(container.querySelectorAll(".weather-particle")).toHaveLength(18);
      expect(container.querySelectorAll(".weather-raindrop")).toHaveLength(18);
      expect(container.querySelectorAll(".weather-ripple")).toHaveLength(6);
      expect(container.querySelectorAll(".weather-rain-streak")).toHaveLength(
        14,
      );
      expect(container.querySelectorAll(".weather-rain-impact")).toHaveLength(
        0,
      );

      expect(children.indexOf(veil)).toBeLessThan(
        children.indexOf(streaksLayer),
      );
      expect(children.indexOf(streaksLayer)).toBeLessThan(
        children.indexOf(rainNear),
      );
      expect(children.indexOf(rainNear)).toBeLessThan(
        children.indexOf(ripplesLayer),
      );
    },
  );

  it("原 18 滴加速增长且保留全部变量，14 根雨丝参数在近景快雨区间且 x 略超视口", () => {
    const { container } = render(
      <WeatherScene weather={weather({ condition: "rain" })} paused={false} />,
    );
    const drops = [
      ...container.querySelectorAll<HTMLElement>(
        ".weather-rain-near > .weather-raindrop",
      ),
    ];
    expect(drops).toHaveLength(18);
    for (const drop of drops) {
      expect(cssVar(drop, "--x")).toMatch(/^-?\d+(\.\d+)?%$/);
      expect(cssNumber(drop, "--delay", "s")).toBeLessThanOrEqual(0);
      const duration = cssNumber(drop, "--duration", "s");
      expect(duration).toBeGreaterThanOrEqual(1.35);
      expect(duration).toBeLessThanOrEqual(2.15);
      const length = cssNumber(drop, "--length", "px");
      expect(length).toBeGreaterThanOrEqual(30);
      expect(length).toBeLessThanOrEqual(66);
      const opacity = Number(cssVar(drop, "--opacity"));
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThanOrEqual(1);
    }

    const streaks = [
      ...container.querySelectorAll<HTMLElement>(
        ".weather-rain-streaks > .weather-rain-streak",
      ),
    ];
    expect(streaks).toHaveLength(14);
    const xs: number[] = [];
    for (const streak of streaks) {
      const x = cssNumber(streak, "--x", "%");
      expect(x).toBeGreaterThanOrEqual(-12);
      expect(x).toBeLessThanOrEqual(120);
      xs.push(x);

      expect(cssNumber(streak, "--delay", "s")).toBeLessThan(0);

      const duration = cssNumber(streak, "--duration", "s");
      expect(duration).toBeGreaterThanOrEqual(0.72);
      expect(duration).toBeLessThanOrEqual(1.24);

      const length = cssNumber(streak, "--length", "px");
      expect(length).toBeGreaterThanOrEqual(48);
      expect(length).toBeLessThanOrEqual(92);

      const width = cssNumber(streak, "--width", "px");
      expect(width).toBeGreaterThanOrEqual(1);
      expect(width).toBeLessThanOrEqual(2);

      const opacity = Number(cssVar(streak, "--opacity"));
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThanOrEqual(1);
    }
    expect(Math.min(...xs)).toBeLessThan(0);
    expect(Math.max(...xs)).toBeGreaterThan(100);
  });

  it.each(["rain", "thunderstorm"])(
    "%s 的 SSR 两次逐字节确定、未水合客户端 DOM 一致且水合后雨丝节点引用稳定",
    (condition) => {
      const input = weather({ condition });
      hydratedMock.mockReturnValue(false);
      const ssrFirst = renderToStaticMarkup(
        <WeatherScene weather={input} paused={false} />,
      );
      const ssrSecond = renderToStaticMarkup(
        <WeatherScene weather={input} paused={false} />,
      );
      expect(ssrFirst).toBe(ssrSecond);
      expect(ssrFirst).not.toContain("weather-rain-impact");
      expect(ssrFirst).not.toContain("weather-rain-streak");

      const unhydrated = render(<WeatherScene weather={input} paused={false} />)
        .container.innerHTML;
      expect(normalizeInlineStyleSpacing(unhydrated)).toBe(
        normalizeInlineStyleSpacing(ssrFirst),
      );

      hydratedMock.mockReturnValue(true);
      const first = render(<WeatherScene weather={input} paused={false} />);
      const second = render(<WeatherScene weather={input} paused={false} />);

      expect(first.container.innerHTML).toBe(second.container.innerHTML);
      expect(first.container.querySelector(".weather-rain-impact")).toBeNull();

      for (const selector of [
        ".weather-rain-streak",
        ".weather-raindrop",
        ".weather-ripple",
      ]) {
        const csrNodes = [
          ...first.container.querySelectorAll<HTMLElement>(selector),
        ];
        expect(csrNodes.length).toBeGreaterThan(0);
      }

      const selector = ".weather-rain-streak";
      const before = [...first.container.querySelectorAll(selector)];
      expect(before).toHaveLength(14);
      first.rerender(
        <WeatherScene weather={{ ...input, windSpeedKph: 36 }} paused={true} />,
      );
      const after = [...first.container.querySelectorAll(selector)];
      expect(after).toHaveLength(14);
      for (let index = 0; index < before.length; index += 1) {
        expect(after[index]).toBe(before[index]);
      }
    },
  );

  it.each(["clear", "snow", "cloudy", "fog"])(
    "非雨动态天气 %s 不渲染雨丝、撞击或其他雨层节点",
    (condition) => {
      const { container } = render(
        <WeatherScene weather={weather({ condition })} paused={false} />,
      );
      expect(container.querySelector(".weather-rain-streak")).toBeNull();
      expect(container.querySelector(".weather-rain-impact")).toBeNull();
      expect(container.querySelector(".weather-rain-streaks")).toBeNull();
      expect(container.querySelector(".weather-rain-impacts")).toBeNull();
      expect(container.querySelector(".weather-rain-near")).toBeNull();
      expect(container.querySelector(".weather-rain-veil")).toBeNull();
      expect(container.querySelector(".weather-raindrop")).toBeNull();
      expect(container.querySelector(".weather-ripple")).toBeNull();
      expect(container.querySelector(".weather-ripples")).toBeNull();
    },
  );

  it.each(["rain", "thunderstorm"])(
    "静态（ambientEnabled=false）的 %s 不渲染雨丝、撞击或雨滴",
    (condition) => {
      const { container } = render(
        <WeatherScene
          weather={weather({ condition, ambientEnabled: false })}
          paused={false}
        />,
      );
      expect(
        getElement(container, ".weather-scene").getAttribute("data-animated"),
      ).toBe("false");
      expect(container.querySelector(".weather-rain-streak")).toBeNull();
      expect(container.querySelector(".weather-rain-impact")).toBeNull();
      expect(container.querySelector(".weather-rain-streaks")).toBeNull();
      expect(container.querySelector(".weather-rain-impacts")).toBeNull();
      expect(container.querySelector(".weather-rain-near")).toBeNull();
      expect(container.querySelector(".weather-rain-veil")).toBeNull();
      expect(container.querySelector(".weather-raindrop")).toBeNull();
      expect(container.querySelector(".weather-ripple")).toBeNull();
      expect(container.querySelector(".weather-particle")).toBeNull();
    },
  );

  it.each(["rain", "thunderstorm", "clear", "snow"])(
    "reduce 静态的 %s 不渲染雨丝与撞击层",
    async (condition) => {
      reducedMotion.value = true;
      const { container } = render(
        <WeatherScene weather={weather({ condition })} paused={false} />,
      );

      await waitFor(() =>
        expect(
          getElement(container, ".weather-scene").getAttribute(
            "data-reduced-motion",
          ),
        ).toBe("true"),
      );
      expect(container.querySelector(".weather-rain-streak")).toBeNull();
      expect(container.querySelector(".weather-rain-impact")).toBeNull();
      expect(container.querySelector(".weather-rain-streaks")).toBeNull();
      expect(container.querySelector(".weather-rain-impacts")).toBeNull();
      expect(container.querySelector(".weather-rain-veil")).toBeNull();
      expect(container.querySelector(".weather-particle")).toBeNull();
    },
  );

  it("windVariables 已导出供玻璃层复用且行为不变", () => {
    expect(windVariables(0)).toEqual({
      "--rain-angle": "8deg",
      "--cloud-drift": "1rem",
    });
    expect(windVariables(5)).toEqual({
      "--rain-angle": "8deg",
      "--cloud-drift": "1rem",
    });
    expect(windVariables("20")).toEqual({
      "--rain-angle": "14deg",
      "--cloud-drift": "2rem",
    });
    expect(windVariables(32)).toEqual({
      "--rain-angle": "22deg",
      "--cloud-drift": "3.5rem",
    });
    expect(windVariables("")).toEqual(windVariables(0));
    expect(windVariables(Number.NaN)).toEqual(windVariables(0));
    expect(windVariables(-3)).toEqual(windVariables(0));

    const { container } = render(
      <WeatherScene weather={weather({ windSpeedKph: 32 })} paused={false} />,
    );
    const frame = getElement(container, ".weather-scene-frame");
    expect(frame.style.getPropertyValue("--rain-angle")).toBe("22deg");
    expect(frame.style.getPropertyValue("--cloud-drift")).toBe("3.5rem");
  });

  it("雨丝分三档景深且带各自的倾角；前 8 根铺在视口内，其余伸到两侧视口外", () => {
    const random = vi.spyOn(Math, "random");
    const { container } = render(
      <WeatherScene weather={weather({ condition: "rain" })} paused={false} />,
    );
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();

    const streaks = [
      ...container.querySelectorAll<HTMLElement>(".weather-rain-streak"),
    ];
    const xs = streaks.map((streak) => cssNumber(streak, "--x", "%"));
    // 前 8 根横向铺在视口内（容器左偏 14vw：13%–88% ↔ 2.6vw–98.6vw）。
    for (const x of xs.slice(0, 8)) {
      expect(x).toBeGreaterThanOrEqual(11);
      expect(x).toBeLessThanOrEqual(91);
    }
    expect(Math.min(...xs.slice(8))).toBeLessThan(0);
    expect(Math.max(...xs.slice(8))).toBeGreaterThan(100);

    for (const streak of streaks) {
      expect(cssVar(streak, "--tilt")).toMatch(/^-?\d+(\.\d+)?deg$/);
    }
    // index % 3 依次 远 / 中 / 近：越近越粗、越长、越快。
    const far = streaks[0]!;
    const near = streaks[2]!;
    expect(cssNumber(near, "--length", "px")).toBeGreaterThan(
      cssNumber(far, "--length", "px"),
    );
    expect(cssNumber(near, "--width", "px")).toBeGreaterThan(
      cssNumber(far, "--width", "px"),
    );
    expect(cssNumber(near, "--duration", "s")).toBeLessThan(
      cssNumber(far, "--duration", "s"),
    );

    // 18 滴细雨按槽位铺开：相邻间距不再出现取模等差排出的「三连簇」。
    const drops = [
      ...container.querySelectorAll<HTMLElement>(".weather-raindrop"),
    ];
    const dropXs = drops
      .map((drop) => cssNumber(drop, "--x", "%"))
      .sort((a, b) => a - b);
    for (let index = 1; index < dropXs.length; index += 1) {
      expect(dropXs[index]! - dropXs[index - 1]!).toBeLessThanOrEqual(12);
    }
    for (const drop of drops) {
      expect(cssVar(drop, "--tilt")).toMatch(/^-?\d+(\.\d+)?deg$/);
    }
  });

  it("6 个涟漪的离底高度各不相同，撞击不在 scene 内重复渲染", () => {
    const { container } = render(
      <WeatherScene weather={weather({ condition: "rain" })} paused={false} />,
    );
    expect(container.querySelectorAll(".weather-rain-impact")).toHaveLength(0);
    expect(container.querySelectorAll(".weather-rain-impacts")).toHaveLength(0);

    const ripples = [
      ...container.querySelectorAll<HTMLElement>(".weather-ripple"),
    ];
    const ys = ripples.map((ripple) => cssNumber(ripple, "--y", "%"));
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(3);
      expect(y).toBeLessThanOrEqual(9);
    }
    expect(new Set(ys).size).toBe(6);
  });

  it("雪花前 10 片铺满整行，越小落得越慢；星星大小不再全是 1px", () => {
    const snowScene = render(
      <WeatherScene weather={weather({ condition: "snow" })} paused={false} />,
    );
    const flakes = [
      ...snowScene.container.querySelectorAll<HTMLElement>(
        ".weather-snowflake",
      ),
    ];
    const xs = flakes.map((flake) => cssNumber(flake, "--x", "%"));
    // 小雪只显示前 10 片：这 10 片要覆盖整行，否则减量后一侧会空掉。
    const firstTen = xs.slice(0, 10).sort((a, b) => a - b);
    for (let index = 1; index < firstTen.length; index += 1) {
      expect(firstTen[index]! - firstTen[index - 1]!).toBeLessThanOrEqual(15);
    }
    expect(firstTen[0]).toBeLessThan(6);
    expect(firstTen.at(-1)).toBeGreaterThan(94);
    const sizes = flakes.map((flake) => cssNumber(flake, "--size", "px"));
    for (const size of sizes) {
      expect(size).toBeGreaterThanOrEqual(3);
      expect(size).toBeLessThanOrEqual(8.5);
    }
    const biggest = flakes[sizes.indexOf(Math.max(...sizes))]!;
    const smallest = flakes[sizes.indexOf(Math.min(...sizes))]!;
    expect(cssNumber(biggest, "--duration", "s")).toBeLessThan(
      cssNumber(smallest, "--duration", "s"),
    );
    snowScene.unmount();

    const clearNight = render(
      <WeatherScene
        weather={weather({ condition: "clear", isDay: false })}
        paused={false}
      />,
    );
    const starSizes = [
      ...clearNight.container.querySelectorAll<HTMLElement>(".weather-star"),
    ].map((star) => cssVar(star, "--size"));
    expect(new Set(starSizes).size).toBeGreaterThanOrEqual(4);
  });
});

describe("WeatherScene 晨昏", () => {
  it("按当地时刻与季节估出 dawn / dusk，昼夜仍只听 isDay", () => {
    // 冬至前后日出 7:10、日落 17:10；夏至前后 5:10 / 19:10。
    expect(skyPhase(true, "16:40", 11)).toBe("dusk");
    expect(skyPhase(true, "07:40", 11)).toBe("dawn");
    expect(skyPhase(true, "18:30", 5)).toBe("dusk");
    expect(skyPhase(true, "05:40", 5)).toBe("dawn");
    expect(skyPhase(true, "12:00", 5)).toBe("day");
    expect(skyPhase(false, "16:40", 11)).toBe("night");
    // 时刻或月份拿不到就退回只用昼夜。
    expect(skyPhase(true, "刚刚", 11)).toBe("day");
    expect(skyPhase(true, "16:40", null)).toBe("day");
    expect(skyPhase(true, "17:40", null)).toBe("dusk");
    expect(skyPhase(true, "", null)).toBe("day");
  });

  it.each([
    [true, "16:40", "2026-12-15T08:40:00.000Z", "dusk"],
    [true, "07:40", "2026-12-15T23:40:00.000Z", "dawn"],
    [true, "12:00", "2026-06-15T04:00:00.000Z", "day"],
    [false, "16:40", "2026-12-15T08:40:00.000Z", "night"],
    [true, "刚刚", "2026-06-15T04:00:00.000Z", "day"],
  ] as const)(
    "isDay=%s 当地 %s（%s）→ data-scene-phase=%s（动态与静态帧都带）",
    (isDay, observedAtText, observedAt, phase) => {
      const input = weather({ isDay, observedAtText, observedAt });
      const { container } = render(
        <WeatherScene weather={input} paused={false} />,
      );
      const animated = getElement(container, ".weather-scene-frame");
      expect(animated.getAttribute("data-scene-phase")).toBe(phase);
      // 场景 key 不含 dawn / dusk：晨昏只是换一层天色，不该触发整帧交叉淡化。
      expect(animated.getAttribute("data-scene-key")).not.toMatch(/dawn|dusk/);

      reducedMotion.value = true;
      const still = render(<WeatherScene weather={input} paused={false} />);
      expect(
        getElement(still.container, ".weather-scene-frame").getAttribute(
          "data-scene-phase",
        ),
      ).toBe(phase);
    },
  );
});

describe("WeatherScene 氛围层（调色与体积光）", () => {
  it("动态与静态（SSR / 未水合 / reduce）frame 都带静态调色层 .weather-grade，且在内容层之后", () => {
    const { container } = render(
      <WeatherScene weather={weather({ condition: "rain" })} paused={false} />,
    );
    const grade = getElement(container, ".weather-grade");
    const content = getElement(container, ".weather-scene-content");
    expect(grade.tagName).toBe("SPAN");
    expect(grade.previousElementSibling).toBe(content);
    expect(grade.textContent).toBe("");
    expect(grade.children).toHaveLength(0);

    hydratedMock.mockReturnValue(false);
    const markup = renderToStaticMarkup(
      <WeatherScene weather={weather({ condition: "rain" })} paused={false} />,
    );
    const doc = new DOMParser().parseFromString(markup, "text/html");
    const stillGrade = doc.querySelector(".weather-grade");
    expect(stillGrade).not.toBeNull();
    expect(doc.querySelector(".weather-scene-still")).not.toBeNull();
    expect(stillGrade!.previousElementSibling).toBe(
      doc.querySelector(".weather-scene-still"),
    );
    expect(doc.querySelector(".weather-light-shafts")).toBeNull();
  });

  it("晴天白天动态场景渲染体积光；夜晚 / 非晴天 / 未水合不渲染", () => {
    const day = render(
      <WeatherScene
        weather={weather({ condition: "clear", isDay: true })}
        paused={false}
      />,
    );
    const shafts = getElement(day.container, ".weather-light-shafts");
    expect(shafts.tagName).toBe("SPAN");
    expect(shafts.children).toHaveLength(0);
    expect(getElement(day.container, ".weather-sun-core")).not.toBeNull();
    day.unmount();

    for (const w of [
      weather({ condition: "clear", isDay: false }),
      weather({ condition: "cloudy", isDay: true }),
      weather({ condition: "rain", isDay: true }),
    ]) {
      const { container, unmount } = render(
        <WeatherScene weather={w} paused={false} />,
      );
      expect(container.querySelector(".weather-light-shafts")).toBeNull();
      expect(container.querySelector(".weather-grade")).not.toBeNull();
      unmount();
    }

    hydratedMock.mockReturnValue(false);
    const staticMarkup = renderToStaticMarkup(
      <WeatherScene
        weather={weather({ condition: "clear", isDay: true })}
        paused={false}
      />,
    );
    expect(staticMarkup).not.toContain("weather-light-shafts");
    expect(staticMarkup).toContain("weather-grade");
  });
});

describe("WeatherScene 阴天层状云带", () => {
  it("阴天动态场景渲染 .weather-stratus；雨 / 雪 / 晴 / 雾不渲染；静态 SSR 也保留（静态层）", () => {
    const { container, unmount } = render(
      <WeatherScene
        weather={weather({ condition: "cloudy" })}
        paused={false}
      />,
    );
    expect(container.querySelector(".weather-stratus")).not.toBeNull();
    expect(container.querySelector(".weather-cloud-lane")).not.toBeNull();
    unmount();
    for (const condition of ["rain", "snow", "clear", "fog", "thunderstorm"]) {
      const other = render(
        <WeatherScene weather={weather({ condition })} paused={false} />,
      );
      expect(other.container.querySelector(".weather-stratus")).toBeNull();
      other.unmount();
    }
    hydratedMock.mockReturnValue(false);
    const markup = renderToStaticMarkup(
      <WeatherScene
        weather={weather({ condition: "cloudy" })}
        paused={false}
      />,
    );
    expect(markup).toContain("weather-stratus");
  });
});

describe("WeatherScene 云隙透光", () => {
  it("阴天动态场景渲染 .weather-cloud-break，其它天气与静态 SSR 不渲染", () => {
    const { container, unmount } = render(
      <WeatherScene
        weather={weather({ condition: "cloudy" })}
        paused={false}
      />,
    );
    expect(container.querySelector(".weather-cloud-break")).not.toBeNull();
    unmount();
    for (const condition of ["rain", "snow", "clear", "fog"]) {
      const other = render(
        <WeatherScene weather={weather({ condition })} paused={false} />,
      );
      expect(other.container.querySelector(".weather-cloud-break")).toBeNull();
      other.unmount();
    }
    hydratedMock.mockReturnValue(false);
    const markup = renderToStaticMarkup(
      <WeatherScene
        weather={weather({ condition: "cloudy" })}
        paused={false}
      />,
    );
    expect(markup).not.toContain("weather-cloud-break");
    expect(markup).toContain("weather-stratus");
  });
});

describe("WeatherScene 阴天云幕鼓胀层", () => {
  it("只在阴天动态场景渲染 .weather-stratus-swell，且嵌在 .weather-stratus 里；其它天气与静态 SSR 不渲染", () => {
    const { container, unmount } = render(
      <WeatherScene
        weather={weather({ condition: "cloudy" })}
        paused={false}
      />,
    );
    const stratus = container.querySelector(".weather-stratus");
    expect(stratus).not.toBeNull();
    expect(
      stratus?.querySelector(":scope > .weather-stratus-swell"),
    ).not.toBeNull();
    unmount();
    for (const condition of ["rain", "snow", "clear", "fog", "thunderstorm"]) {
      const other = render(
        <WeatherScene weather={weather({ condition })} paused={false} />,
      );
      expect(
        other.container.querySelector(".weather-stratus-swell"),
      ).toBeNull();
      other.unmount();
    }
    // 静态（无 JS / reduce）只保留一张静态云幕：鼓胀层是纯动画层，没有自己的静态意义。
    hydratedMock.mockReturnValue(false);
    const markup = renderToStaticMarkup(
      <WeatherScene
        weather={weather({ condition: "cloudy" })}
        paused={false}
      />,
    );
    expect(markup).not.toContain("weather-stratus-swell");
    expect(markup).toContain("weather-stratus");
  });
});
