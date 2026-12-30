import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap, HomeWeatherData, WeatherData } from "@/lib/api-types";

const { apiSend, apiGet, reducedMotion, hydratedMock, bootstrapState } =
  vi.hoisted(() => {
    const defaultBootstrap: Bootstrap = {
      ok: true,
      authenticated: false,
      user: null,
      site: {
        title: "CC",
        description: "",
        colorMode: "auto",
        membersOnly: false,
        personalMode: false,
      },
      today: "2026-12-28",
      csrfToken: "",
    };
    return {
      apiSend: vi.fn(),
      apiGet: vi.fn(),
      reducedMotion: { value: false },
      hydratedMock: vi.fn(() => true),
      bootstrapState: {
        value: defaultBootstrap,
        defaultValue: defaultBootstrap,
      },
    };
  });

vi.mock("@/lib/client-api", () => ({ apiSend, apiGet }));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => hydratedMock() }));
vi.mock("@/lib/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers")>();
  return { ...actual, useBootstrap: () => bootstrapState.value };
});
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  return { ...actual, useReducedMotion: () => reducedMotion.value };
});

import { WeatherBackdrop } from "./weather-backdrop";
import { WeatherExperience } from "./weather-experience";
import { WeatherProvider, useWeather } from "./weather-context";

function weather(overrides: Partial<WeatherData> = {}): WeatherData {
  return {
    ok: true,
    locationLabel: "上海",
    temperatureC: 8.5,
    apparentTemperatureC: 6.25,
    humidityPercent: 72,
    windSpeedKph: 12.4,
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

function homeWeather(
  boy: WeatherData | null = weather(),
  girl: WeatherData | null = null,
): HomeWeatherData {
  return {
    ok: true,
    boyCity: boy?.locationLabel ?? "",
    girlCity: girl?.locationLabel ?? "",
    boy,
    girl,
  };
}

function bootstrapWith(overrides: { personalMode?: boolean } = {}): Bootstrap {
  return {
    ...bootstrapState.defaultValue,
    site: {
      ...bootstrapState.defaultValue.site,
      personalMode: overrides.personalMode ?? false,
    },
  };
}

function geolocation(
  getCurrentPosition: (
    success: (position: {
      coords: { latitude: number; longitude: number };
    }) => void,
  ) => void,
) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (success: Parameters<typeof getCurrentPosition>[0]) =>
        getCurrentPosition(success),
    },
  });
}

function NearbyProbe() {
  const { source, locate, returnToCity } = useWeather();
  return (
    <div>
      <output data-testid="probe-source">{source}</output>
      <button type="button" onClick={() => locate()}>
        探测定位
      </button>
      <button type="button" onClick={() => returnToCity()}>
        探测返回
      </button>
    </div>
  );
}

beforeEach(() => {
  reducedMotion.value = false;
  hydratedMock.mockReset();
  hydratedMock.mockReturnValue(true);
  bootstrapState.value = bootstrapState.defaultValue;
  apiSend.mockReset();
  apiGet.mockReset();
  apiGet.mockResolvedValue(homeWeather());
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "geolocation");
});

describe("WeatherBackdrop 背景层", () => {
  it("SSR 渲染唯一固定背景容器、aria-hidden 与 data-weather-source，内部至多一个场景且无返回死按钮", () => {
    hydratedMock.mockReturnValue(false);
    const markup = renderToStaticMarkup(
      <WeatherProvider initialWeather={weather()}>
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );
    const doc = new DOMParser().parseFromString(markup, "text/html");
    const backdrops = doc.querySelectorAll(".weather-backdrop");

    expect(backdrops).toHaveLength(1);
    const backdrop = backdrops[0];
    expect(backdrop.getAttribute("aria-hidden")).toBe("true");
    expect(backdrop.getAttribute("data-weather-source")).toBe("default");
    expect(backdrop.className).toContain("fixed");
    expect(backdrop.className).toContain("pointer-events-none");
    expect(backdrop.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(doc.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(doc.querySelector(".weather-stage .weather-scene")).toBeNull();
    expect(
      doc.querySelector(".weather-scene")?.closest(".weather-backdrop"),
    ).toBe(backdrop);
    const scene = doc.querySelector(".weather-scene")!;
    expect(scene.getAttribute("data-animated")).toBe("false");
    expect(scene.querySelector(".weather-scene-still")).not.toBeNull();
    expect(scene.querySelector(".weather-static-rain")).not.toBeNull();
    expect(backdrop.children).toHaveLength(1);
    expect(backdrop.children[0]).toBe(scene);
    expect(doc.querySelector(".weather-ground-impacts")).toBeNull();
    expect(doc.querySelector(".weather-rain-glass")).toBeNull();
    expect(doc.querySelector(".weather-particle")).toBeNull();
    expect(markup).not.toContain("weather-nearby-exit");
    expect(markup).not.toContain("附近天气 · 返回城市");
  });

  it("无天气时保留空背景容器且不渲染 WeatherScene", () => {
    const markup = renderToStaticMarkup(
      <WeatherProvider initialWeather={null}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    const doc = new DOMParser().parseFromString(markup, "text/html");

    const backdrop = doc.querySelector(".weather-backdrop");
    expect(backdrop).not.toBeNull();
    expect(backdrop?.getAttribute("aria-hidden")).toBe("true");
    expect(backdrop?.getAttribute("data-weather-source")).toBe("default");
    expect(backdrop?.querySelector(".weather-scene")).toBeNull();
    expect(markup).not.toContain("data-weather-scene");
  });

  it("独立挂载时渲染唯一场景；与卡片共用 Provider 切城时同步更新且不新增场景", async () => {
    const user = userEvent.setup();
    const home = homeWeather(
      weather({
        locationLabel: "上海",
        condition: "rain",
        conditionText: "小雨",
      }),
      weather({
        locationLabel: "哈尔滨",
        condition: "snow",
        conditionText: "中雪",
        isDay: false,
      }),
    );
    // 非首页只挂背景层，不挂 WeatherExperience 也有完整场景。
    const standalone = render(
      <WeatherProvider initialWeather={weather({ condition: "fog" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(document.querySelectorAll(".weather-backdrop")).toHaveLength(1);
    expect(document.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(document.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "fog",
    );
    standalone.unmount();

    const { container } = render(
      <WeatherProvider initialHome={home}>
        <WeatherBackdrop />
        <WeatherExperience initialHome={home} />
      </WeatherProvider>,
    );

    const scene = container.querySelector(".weather-scene");
    expect(scene).toHaveAttribute("data-weather-scene", "rain");
    const group = screen.getByRole("group", { name: "切换城市天气" });
    await user.click(within(group).getByRole("button", { name: /哈尔滨/ }));

    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "中雪",
    );
    expect(container.querySelector(".weather-scene")).toBe(scene);
    expect(scene).toHaveAttribute("data-weather-scene", "snow");
    expect(scene).toHaveAttribute("data-day", "false");
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelectorAll(".weather-backdrop")).toHaveLength(1);
    expect(container.querySelector(".weather-card .weather-scene")).toBeNull();
    expect(container.querySelector(".weather-stage .weather-scene")).toBeNull();
    expect(scene?.closest(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
  });

  it("paused 与减少动态效果由背景场景响应", async () => {
    render(
      <WeatherProvider initialWeather={weather({ condition: "snow" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    const scene = document.querySelector(".weather-scene");
    expect(scene).toHaveAttribute("data-paused", "false");
    expect(scene).toHaveAttribute("data-reduced-motion", "false");

    const hiddenSpy = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(scene).toHaveAttribute("data-paused", "true"));

    hiddenSpy.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(scene).toHaveAttribute("data-paused", "false"));
  });

  it("减少动态效果时背景场景降级为静态且没有循环粒子", async () => {
    reducedMotion.value = true;
    const { container } = render(
      <WeatherProvider
        initialWeather={weather({ condition: "snow", conditionText: "中雪" })}
      >
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );

    await waitFor(() =>
      expect(container.querySelector(".weather-scene")).toHaveAttribute(
        "data-reduced-motion",
        "true",
      ),
    );
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-animated",
      "false",
    );
    expect(container.querySelector(".weather-particle")).toBeNull();
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
  });
});

describe("WeatherBackdrop 附近天气返回入口", () => {
  it("source=nearby 且水合后才在背景容器之外的同级控件层渲染可访问按钮，点击返回城市", async () => {
    const user = userEvent.setup();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(
      weather({
        locationLabel: "附近",
        temperatureC: 26,
        condition: "clear",
        conditionText: "晴",
      }),
    );
    const { container } = render(
      <WeatherProvider initialWeather={weather()}>
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );

    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();
    await user.click(screen.getByRole("button", { name: "使用附近天气" }));

    const card = screen.getByRole("region", { name: "当前天气" });
    await waitFor(() =>
      expect(card.querySelector(".weather-card-place")).toHaveTextContent(
        "附近",
      ),
    );
    expect(container.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "clear",
    );

    const exit = screen.getByRole("button", { name: "附近天气 · 返回城市" });
    const backdrop = container.querySelector(".weather-backdrop")!;
    const controls = container.querySelector(".weather-backdrop-controls")!;

    expect(exit.getAttribute("type")).toBe("button");
    expect(exit).toHaveClass("weather-nearby-exit");
    expect(exit.className).toContain("min-h-11");
    expect(exit).toBeEnabled();
    expect(exit).not.toHaveAttribute("aria-hidden", "true");
    expect(exit.closest('[aria-hidden="true"]')).toBeNull();
    expect(backdrop.getAttribute("aria-hidden")).toBe("true");
    expect(controls).not.toBeNull();
    expect(controls.getAttribute("aria-hidden")).not.toBe("true");
    // 控件 wrapper 是背景容器的同级节点，不在背景容器里面（不依赖两者紧邻）。
    expect(controls.parentElement).toBe(backdrop.parentElement);
    expect(exit.closest(".weather-backdrop")).toBeNull();
    expect(controls.contains(exit)).toBe(true);
    expect(exit).toHaveClass("pointer-events-auto");

    await user.click(exit);

    expect(card.querySelector(".weather-card-place")).toHaveTextContent("上海");
    expect(card).toHaveTextContent("小雨");
    expect(container.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "rain",
    );
    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();
    expect(container.querySelector(".weather-backdrop-controls")).toBeNull();
  });

  it("未水合（useHydrated=false）时即使 source=nearby 也不渲染死按钮，水合后出现", async () => {
    const user = userEvent.setup();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));

    // 先模拟尚未水合进入 nearby 状态。
    hydratedMock.mockReturnValue(false);
    const { container, rerender } = render(
      <WeatherProvider initialWeather={weather()}>
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );

    // fireEvent 同步触发避免 userEvent 内部异步依赖水合状态判断。
    screen.getByRole("button", { name: "使用附近天气" }).click();
    await waitFor(() =>
      expect(container.querySelector(".weather-backdrop")).toHaveAttribute(
        "data-weather-source",
        "nearby",
      ),
    );
    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();

    // 水合完成后按钮出现并可操作。
    hydratedMock.mockReturnValue(true);
    rerender(
      <WeatherProvider initialWeather={weather()}>
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );
    const exit = screen.getByRole("button", { name: "附近天气 · 返回城市" });
    await user.click(exit);
    expect(container.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();
  });

  it("个人模式下也能通过返回入口退出附近天气", async () => {
    const user = userEvent.setup();
    bootstrapState.value = bootstrapWith({ personalMode: true });
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(
      weather({
        locationLabel: "附近",
        temperatureC: 19,
        conditionText: "多云",
        condition: "cloudy",
      }),
    );
    render(
      <WeatherProvider initialWeather={weather()}>
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );

    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "使用附近天气" }));
    await screen.findByRole("button", { name: "附近天气 · 返回城市" });
    expect(document.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "cloudy",
    );

    await user.click(
      screen.getByRole("button", { name: "附近天气 · 返回城市" }),
    );

    await waitFor(() =>
      expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
        "data-weather-source",
        "default",
      ),
    );
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "上海",
    );
    expect(document.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "rain",
    );
    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();
  });

  it("未挂载 WeatherExperience 的其他页面也能通过背景返回入口退出附近天气", async () => {
    const user = userEvent.setup();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(
      weather({
        locationLabel: "附近",
        condition: "snow",
        conditionText: "中雪",
      }),
    );
    render(
      <WeatherProvider initialWeather={weather()}>
        <WeatherBackdrop />
        <NearbyProbe />
      </WeatherProvider>,
    );

    expect(screen.getByTestId("probe-source")).toHaveTextContent("default");
    await user.click(screen.getByRole("button", { name: "探测定位" }));
    await screen.findByRole("button", { name: "附近天气 · 返回城市" });
    expect(screen.getByTestId("probe-source")).toHaveTextContent("nearby");
    expect(document.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(document.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "snow",
    );

    await user.click(
      screen.getByRole("button", { name: "附近天气 · 返回城市" }),
    );

    await waitFor(() =>
      expect(screen.getByTestId("probe-source")).toHaveTextContent("default"),
    );
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();
  });
});

describe("WeatherBackdrop 地面撞击与近景玻璃雨效挂载条件", () => {
  it.each(["rain", "thunderstorm"] as const)(
    "%s 且 ambientEnabled=true、未 reduce 时按 scene -> ground -> glass 顺序渲染同级层（唯一 scene）",
    (condition) => {
      const { container } = render(
        <WeatherProvider
          initialWeather={weather({
            condition,
            intensity: 2,
            isDay: false,
            animationIntensity: "standard",
            windSpeedKph: 30,
          })}
        >
          <WeatherBackdrop />
        </WeatherProvider>,
      );

      const backdrop = container.querySelector(".weather-backdrop")!;
      const scene = container.querySelector(".weather-scene")!;
      const ground = container.querySelector(".weather-ground-impacts");
      const glass = container.querySelector(".weather-rain-glass");

      expect(backdrop).not.toBeNull();
      expect(container.querySelectorAll(".weather-backdrop")).toHaveLength(1);
      expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
      expect(backdrop.querySelectorAll(".weather-scene")).toHaveLength(1);
      expect(ground).not.toBeNull();
      expect(glass).not.toBeNull();
      expect(backdrop.querySelectorAll(".weather-ground-impacts")).toHaveLength(
        1,
      );
      expect(backdrop.querySelectorAll(".weather-rain-glass")).toHaveLength(1);
      expect(ground!.parentElement).toBe(backdrop);
      expect(glass!.parentElement).toBe(backdrop);
      expect(scene.parentElement).toBe(backdrop);
      // 三者同级且严格按 scene -> ground -> glass 顺序排列。
      expect(scene.nextElementSibling).toBe(ground);
      expect(ground!.nextElementSibling).toBe(glass);
      expect(
        scene.compareDocumentPosition(ground!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        ground!.compareDocumentPosition(glass!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(ground).not.toHaveClass("weather-scene", "weather-particle");
      expect(ground!.closest(".weather-scene")).toBeNull();
      expect(ground).toHaveAttribute("aria-hidden", "true");
      expect(ground).toHaveAttribute("data-animated", "true");
      expect(ground).toHaveAttribute("data-paused", "false");
      expect(ground).toHaveAttribute("data-weather-force", "2");
      expect(ground).toHaveAttribute("data-day", "false");
      expect(ground).toHaveAttribute("data-intensity", "standard");
      expect(ground!.querySelectorAll(".weather-ground-wetness")).toHaveLength(
        1,
      );
      expect(
        ground!.querySelectorAll(".weather-ground-impact-drops"),
      ).toHaveLength(1);
      expect(ground!.querySelectorAll(".weather-ground-impact")).toHaveLength(
        7,
      );
      expect(ground!.querySelectorAll(".weather-particle")).toHaveLength(0);

      expect(glass).not.toHaveClass("weather-scene");
      expect(glass!.closest(".weather-scene")).toBeNull();

      expect(glass).toHaveAttribute("aria-hidden", "true");
      expect(glass).toHaveAttribute("data-animated", "true");
      expect(glass).toHaveAttribute("data-paused", "false");
      expect(glass).toHaveAttribute("data-weather-force", "2");
      expect(glass).toHaveAttribute("data-day", "false");
      expect(glass).toHaveAttribute("data-intensity", "standard");
      expect(
        (glass as HTMLElement).style.getPropertyValue("--rain-angle"),
      ).toBe("22deg");
      expect(glass!.querySelectorAll(".weather-glass-drop")).toHaveLength(8);
      expect(glass!.querySelectorAll(".weather-particle")).toHaveLength(0);
      expect(
        glass!.querySelector(".weather-rain-glass-condensation"),
      ).not.toBeNull();
    },
  );

  it.each(["clear", "cloudy", "snow", "fog", "unknown"])(
    "condition=%s 时不渲染 ground 与 glass，仅保留唯一 WeatherScene",
    (condition) => {
      const { container } = render(
        <WeatherProvider initialWeather={weather({ condition })}>
          <WeatherBackdrop />
        </WeatherProvider>,
      );
      expect(container.querySelector(".weather-backdrop")).not.toBeNull();
      expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
      expect(container.querySelector(".weather-ground-impacts")).toBeNull();
      expect(container.querySelector(".weather-ground-impact")).toBeNull();
      expect(container.querySelector(".weather-ground-wetness")).toBeNull();
      expect(container.querySelector(".weather-rain-glass")).toBeNull();
      expect(container.querySelector(".weather-glass-drop")).toBeNull();
    },
  );

  it("无天气时不渲染 ground、glass 或 scene，空背景容器保留", () => {
    const { container } = render(
      <WeatherProvider initialWeather={null}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(container.querySelector(".weather-backdrop")).not.toBeNull();
    expect(container.querySelector(".weather-scene")).toBeNull();
    expect(container.querySelector(".weather-ground-impacts")).toBeNull();
    expect(container.querySelector(".weather-rain-glass")).toBeNull();
    expect(container.querySelector(".weather-glass-drop")).toBeNull();
  });

  it.each(["rain", "thunderstorm"])(
    "ambientEnabled=false 时 %s 不渲染 ground 或 glass（场景仍可静态渲染）",
    (condition) => {
      const { container } = render(
        <WeatherProvider
          initialWeather={weather({ condition, ambientEnabled: false })}
        >
          <WeatherBackdrop />
        </WeatherProvider>,
      );
      expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
      expect(container.querySelector(".weather-scene")).toHaveAttribute(
        "data-animated",
        "false",
      );
      expect(container.querySelector(".weather-ground-impacts")).toBeNull();
      expect(container.querySelector(".weather-ground-impact")).toBeNull();
      expect(container.querySelector(".weather-rain-glass")).toBeNull();
      expect(container.querySelector(".weather-glass-drop")).toBeNull();
    },
  );

  it.each(["rain", "thunderstorm"])(
    "减少动态效果（已水合 hydrated && preference）时 %s 不渲染 ground 或 glass",
    async (condition) => {
      reducedMotion.value = true;
      const { container } = render(
        <WeatherProvider initialWeather={weather({ condition })}>
          <WeatherBackdrop />
        </WeatherProvider>,
      );

      await waitFor(() =>
        expect(container.querySelector(".weather-scene")).toHaveAttribute(
          "data-reduced-motion",
          "true",
        ),
      );
      expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
      expect(container.querySelector(".weather-ground-impacts")).toBeNull();
      expect(container.querySelector(".weather-ground-impact")).toBeNull();
      expect(container.querySelector(".weather-rain-glass")).toBeNull();
      expect(container.querySelector(".weather-glass-drop")).toBeNull();
    },
  );

  it("SSR/未水合只输出唯一静态 scene、无 ground/glass（normal 与 reduce 一致），水合后 reduce 仍无 ground 与 glass", () => {
    hydratedMock.mockReturnValue(false);
    reducedMotion.value = false;
    const ssrNormal = renderToStaticMarkup(
      <WeatherProvider initialWeather={weather({ condition: "rain" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    reducedMotion.value = true;
    const ssrReduce = renderToStaticMarkup(
      <WeatherProvider initialWeather={weather({ condition: "rain" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    // SSR 只输出 StaticContent 静态剪影：normal 与 reduce 完全一致，均无 ground/glass 与循环粒子。
    expect(ssrReduce).toBe(ssrNormal);
    const ssrDoc = new DOMParser().parseFromString(ssrNormal, "text/html");
    const ssrBackdrop = ssrDoc.querySelector(".weather-backdrop")!;
    expect(ssrBackdrop.children).toHaveLength(1);
    expect(ssrBackdrop.children[0]).toBe(
      ssrDoc.querySelector(".weather-scene"),
    );
    expect(ssrDoc.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(
      ssrDoc.querySelector(".weather-scene")?.getAttribute("data-animated"),
    ).toBe("false");
    expect(
      ssrDoc.querySelector(".weather-scene .weather-scene-still"),
    ).not.toBeNull();
    expect(ssrDoc.querySelector(".weather-ground-impacts")).toBeNull();
    expect(ssrDoc.querySelector(".weather-rain-glass")).toBeNull();
    expect(ssrDoc.querySelector(".weather-rain-impact")).toBeNull();
    expect(ssrDoc.querySelector(".weather-particle")).toBeNull();

    // 客户端未水合渲染与 SSR 一致（无 ground 与 glass），水合后（hydrated=true 且 reduce=true）依然不挂载。
    reducedMotion.value = false;
    const { container, rerender } = render(
      <WeatherProvider initialWeather={weather({ condition: "thunderstorm" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(container.querySelector(".weather-ground-impacts")).toBeNull();
    expect(container.querySelector(".weather-rain-glass")).toBeNull();
    expect(
      container.querySelector(".weather-scene")?.getAttribute("data-animated"),
    ).toBe("false");
    const normalizeStyle = (html: string) =>
      html.replace(/ style="([^"]*)"/g, (_m, style: string) => {
        return ` style="${style
          .split(";")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => part.replace(/\s*:\s*/, ":"))
          .join(";")}"`;
      });
    const ssrThunderDoc = new DOMParser().parseFromString(
      renderToStaticMarkup(
        <WeatherProvider
          initialWeather={weather({ condition: "thunderstorm" })}
        >
          <WeatherBackdrop />
        </WeatherProvider>,
      ),
      "text/html",
    );
    expect(
      normalizeStyle(container.querySelector(".weather-backdrop")!.innerHTML),
    ).toBe(
      normalizeStyle(
        ssrThunderDoc.querySelector(".weather-backdrop")!.innerHTML,
      ),
    );

    hydratedMock.mockReturnValue(true);
    reducedMotion.value = true;
    rerender(
      <WeatherProvider initialWeather={weather({ condition: "thunderstorm" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(container.querySelector(".weather-ground-impacts")).toBeNull();
    expect(container.querySelector(".weather-rain-glass")).toBeNull();
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-reduced-motion",
      "true",
    );
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-animated",
      "false",
    );
  });

  it("正常模式水合后首次激活直接显示不播 0.85s 淡入，且 ground/glass 始终为 Backdrop 直系子节点", () => {
    hydratedMock.mockReturnValue(false);
    const { container, rerender } = render(
      <WeatherProvider initialWeather={weather({ condition: "rain" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    const scene = container.querySelector(".weather-scene")!;
    expect(container.querySelector(".weather-ground-impacts")).toBeNull();
    expect(container.querySelector(".weather-rain-glass")).toBeNull();

    hydratedMock.mockReturnValue(true);
    rerender(
      <WeatherProvider initialWeather={weather({ condition: "rain" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    const backdrop = container.querySelector(".weather-backdrop")!;
    const ground = container.querySelector<HTMLElement>(
      ".weather-ground-impacts",
    )!;
    const glass = container.querySelector<HTMLElement>(".weather-rain-glass")!;
    expect(ground).not.toBeNull();
    expect(glass).not.toBeNull();
    expect(ground.parentElement).toBe(backdrop);
    expect(glass.parentElement).toBe(backdrop);
    expect(backdrop.children).toHaveLength(3);
    expect(backdrop.children[0]).toBe(scene);
    expect(backdrop.children[1]).toBe(ground);
    expect(backdrop.children[2]).toBe(glass);
    expect(ground.style.opacity).toBe("1");
    expect(glass.style.opacity).toBe("1");
  });

  it("切城时 ground 与 glass 按需挂载/卸载且属性同步，唯一 scene 与 backdrop 节点不重建", async () => {
    const user = userEvent.setup();
    const home = homeWeather(
      weather({
        locationLabel: "深圳",
        condition: "thunderstorm",
        conditionText: "雷暴",
        intensity: 3,
        isDay: false,
        windSpeedKph: 36,
        animationIntensity: "standard",
      }),
      weather({
        locationLabel: "哈尔滨",
        condition: "snow",
        conditionText: "中雪",
        intensity: 2,
        isDay: true,
      }),
    );
    const { container } = render(
      <WeatherProvider initialHome={home}>
        <WeatherBackdrop />
        <WeatherExperience initialHome={home} />
      </WeatherProvider>,
    );

    const backdrop = container.querySelector(".weather-backdrop");
    const scene = container.querySelector(".weather-scene");
    const ground = container.querySelector(".weather-ground-impacts");
    const glass = container.querySelector(".weather-rain-glass");
    expect(ground).not.toBeNull();
    expect(ground).toHaveAttribute("data-weather-force", "3");
    expect(ground).toHaveAttribute("data-day", "false");
    expect(ground).toHaveAttribute("data-intensity", "standard");
    expect(glass).not.toBeNull();
    expect(glass).toHaveAttribute("data-weather-force", "3");
    expect(glass).toHaveAttribute("data-day", "false");
    expect(glass).toHaveAttribute("data-intensity", "standard");
    expect((glass as HTMLElement).style.getPropertyValue("--rain-angle")).toBe(
      "22deg",
    );

    const group = screen.getByRole("group", { name: "切换城市天气" });
    await user.click(within(group).getByRole("button", { name: /哈尔滨/ }));

    expect(container.querySelector(".weather-scene")).toBe(scene);
    expect(container.querySelector(".weather-backdrop")).toBe(backdrop);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    // 雨→雪交叉淡化期间 ground 与 glass 暂留并保留旧天气属性，0.85s 淡出后在 2s 内移除。
    expect(container.querySelector(".weather-ground-impacts")).not.toBeNull();
    expect(container.querySelector(".weather-rain-glass")).not.toBeNull();
    await waitFor(
      () => {
        expect(container.querySelector(".weather-ground-impacts")).toBeNull();
        expect(container.querySelector(".weather-rain-glass")).toBeNull();
      },
      { timeout: 2000 },
    );

    await user.click(within(group).getByRole("button", { name: /深圳/ }));

    expect(container.querySelector(".weather-scene")).toBe(scene);
    expect(container.querySelector(".weather-backdrop")).toBe(backdrop);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    const nextGround = container.querySelector(".weather-ground-impacts");
    const nextGlass = container.querySelector(".weather-rain-glass");
    expect(nextGround).not.toBeNull();
    expect(nextGround).toHaveAttribute("data-weather-force", "3");
    expect(nextGround).toHaveAttribute("data-day", "false");
    expect(nextGround).toHaveAttribute("data-intensity", "standard");
    expect(scene!.nextElementSibling).toBe(nextGround);
    expect(nextGround!.nextElementSibling).toBe(nextGlass);
    expect(nextGlass).not.toBeNull();
    expect(nextGlass).toHaveAttribute("data-weather-force", "3");
    expect(nextGlass).toHaveAttribute("data-day", "false");
    expect(nextGlass).toHaveAttribute("data-intensity", "standard");
  });

  it("雨与雷暴城市间切换时 ground/glass 节点复用且数据属性同步，顺序保持 scene -> ground -> glass", async () => {
    const user = userEvent.setup();
    const home = homeWeather(
      weather({
        locationLabel: "上海",
        condition: "rain",
        conditionText: "小雨",
        intensity: 1,
        isDay: true,
        animationIntensity: "subtle",
      }),
      weather({
        locationLabel: "广州",
        condition: "thunderstorm",
        conditionText: "雷暴",
        intensity: 3,
        isDay: false,
        animationIntensity: "full",
      }),
    );
    const { container } = render(
      <WeatherProvider initialHome={home}>
        <WeatherBackdrop />
        <WeatherExperience initialHome={home} />
      </WeatherProvider>,
    );

    const scene = container.querySelector(".weather-scene")!;
    const ground = container.querySelector(".weather-ground-impacts")!;
    const glass = container.querySelector(".weather-rain-glass")!;
    const firstDrop = ground.querySelector(".weather-ground-impact");
    expect(ground).toHaveAttribute("data-weather-force", "1");
    expect(ground).toHaveAttribute("data-day", "true");

    const group = screen.getByRole("group", { name: "切换城市天气" });
    await user.click(within(group).getByRole("button", { name: /广州/ }));

    expect(container.querySelector(".weather-scene")).toBe(scene);
    expect(container.querySelector(".weather-ground-impacts")).toBe(ground);
    expect(container.querySelector(".weather-rain-glass")).toBe(glass);
    expect(ground.querySelector(".weather-ground-impact")).toBe(firstDrop);
    expect(scene.nextElementSibling).toBe(ground);
    expect(ground.nextElementSibling).toBe(glass);
    expect(container.querySelectorAll(".weather-ground-impacts")).toHaveLength(
      1,
    );
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(ground).toHaveAttribute("data-weather-force", "3");
    expect(ground).toHaveAttribute("data-day", "false");
    expect(ground).toHaveAttribute("data-intensity", "full");
    expect(glass).toHaveAttribute("data-weather-force", "3");
  });

  it("ground 与 glass 的 data-paused 跟随页面可见性暂停/恢复", async () => {
    render(
      <WeatherProvider initialWeather={weather({ condition: "rain" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    const ground = document.querySelector(".weather-ground-impacts");
    const glass = document.querySelector(".weather-rain-glass");
    expect(ground).toHaveAttribute("data-paused", "false");
    expect(glass).toHaveAttribute("data-paused", "false");

    const hiddenSpy = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(ground).toHaveAttribute("data-paused", "true"));
    await waitFor(() => expect(glass).toHaveAttribute("data-paused", "true"));

    hiddenSpy.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(ground).toHaveAttribute("data-paused", "false"));
    await waitFor(() => expect(glass).toHaveAttribute("data-paused", "false"));
    hiddenSpy.mockRestore();
  });

  it("附近下雨/雷暴与返回城市时 ground 与 glass 跟随 condition 变化，返回按钮始终在 backdrop 外且不重建 backdrop", async () => {
    const user = userEvent.setup();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    // 附近天气是雷暴 -> 有 ground 与 glass；返回默认城市雪天后一起卸载。
    apiSend.mockResolvedValue(
      weather({
        locationLabel: "附近",
        condition: "thunderstorm",
        conditionText: "雷暴",
        intensity: 3,
      }),
    );
    const { container } = render(
      <WeatherProvider initialWeather={weather({ condition: "snow" })}>
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );

    const backdrop = container.querySelector(".weather-backdrop")!;
    expect(container.querySelector(".weather-ground-impacts")).toBeNull();
    expect(container.querySelector(".weather-rain-glass")).toBeNull();

    await user.click(screen.getByRole("button", { name: "使用附近天气" }));
    await screen.findByRole("button", { name: "附近天气 · 返回城市" });
    await waitFor(() =>
      expect(container.querySelector(".weather-rain-glass")).not.toBeNull(),
    );

    const nearbyGround = container.querySelector(".weather-ground-impacts")!;
    const nearbyGlass = container.querySelector(".weather-rain-glass")!;
    expect(nearbyGround).toHaveAttribute("data-weather-force", "3");
    expect(nearbyGround.parentElement).toBe(backdrop);
    expect(nearbyGlass.parentElement).toBe(backdrop);
    expect(backdrop.querySelector(".weather-scene")!.nextElementSibling).toBe(
      nearbyGround,
    );
    expect(nearbyGround.nextElementSibling).toBe(nearbyGlass);
    expect(container.querySelectorAll(".weather-ground-impacts")).toHaveLength(
      1,
    );
    expect(container.querySelectorAll(".weather-rain-glass")).toHaveLength(1);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(backdrop).toHaveAttribute("data-weather-source", "nearby");

    const controls = container.querySelector(".weather-backdrop-controls")!;
    expect(controls).not.toBeNull();
    expect(controls.parentElement).toBe(backdrop.parentElement);
    expect(controls.closest(".weather-backdrop")).toBeNull();
    expect(nearbyGround.closest(".weather-backdrop-controls")).toBeNull();
    expect(controls.contains(nearbyGround)).toBe(false);

    await user.click(
      screen.getByRole("button", { name: "附近天气 · 返回城市" }),
    );
    await waitFor(() =>
      expect(backdrop).toHaveAttribute("data-weather-source", "default"),
    );
    // 返回默认城市雪天 -> ground 与 glass 淡出后在 2s 内消失，backdrop 节点未变，控件层立即卸载。
    expect(container.querySelector(".weather-backdrop")).toBe(backdrop);
    await waitFor(
      () => {
        expect(container.querySelector(".weather-ground-impacts")).toBeNull();
        expect(container.querySelector(".weather-rain-glass")).toBeNull();
      },
      { timeout: 2000 },
    );
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "snow",
    );
    expect(container.querySelector(".weather-backdrop-controls")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();
  });

  it("模拟路由软导航改变 children 时不重建 Backdrop、scene、ground 或 glass 节点", () => {
    function RouteShell({ page }: { page: string }) {
      return (
        <WeatherProvider initialWeather={weather({ condition: "rain" })}>
          <WeatherBackdrop />
          <div className="site-weather-content">
            <main key={page} data-testid="route-page">
              {page}
            </main>
          </div>
        </WeatherProvider>
      );
    }

    const { container, rerender } = render(<RouteShell page="首页" />);
    const backdrop = container.querySelector(".weather-backdrop");
    const scene = container.querySelector(".weather-scene");
    const ground = container.querySelector(".weather-ground-impacts");
    const groundDrop = container.querySelector(".weather-ground-impact");
    const wetness = container.querySelector(".weather-ground-wetness");
    const glass = container.querySelector(".weather-rain-glass");
    const drop = container.querySelector(".weather-glass-drop");
    expect(ground).not.toBeNull();
    expect(groundDrop).not.toBeNull();
    expect(wetness).not.toBeNull();
    expect(glass).not.toBeNull();
    expect(drop).not.toBeNull();

    rerender(<RouteShell page="相册" />);
    expect(screen.getByTestId("route-page")).toHaveTextContent("相册");
    expect(container.querySelector(".weather-backdrop")).toBe(backdrop);
    expect(container.querySelector(".weather-scene")).toBe(scene);
    expect(container.querySelector(".weather-ground-impacts")).toBe(ground);
    expect(container.querySelector(".weather-ground-impact")).toBe(groundDrop);
    expect(container.querySelector(".weather-ground-wetness")).toBe(wetness);
    expect(container.querySelector(".weather-rain-glass")).toBe(glass);
    expect(container.querySelector(".weather-glass-drop")).toBe(drop);
    expect(container.querySelectorAll(".weather-backdrop")).toHaveLength(1);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelectorAll(".weather-ground-impacts")).toHaveLength(
      1,
    );
    expect(container.querySelectorAll(".weather-ground-impact")).toHaveLength(
      7,
    );
    expect(container.querySelectorAll(".weather-rain-glass")).toHaveLength(1);
    expect(container.querySelectorAll(".weather-glass-drop")).toHaveLength(8);

    rerender(<RouteShell page="回顾" />);
    expect(screen.getByTestId("route-page")).toHaveTextContent("回顾");
    expect(container.querySelector(".weather-backdrop")).toBe(backdrop);
    expect(container.querySelector(".weather-scene")).toBe(scene);
    expect(container.querySelector(".weather-ground-impacts")).toBe(ground);
    expect(container.querySelector(".weather-ground-impact")).toBe(groundDrop);
    expect(container.querySelector(".weather-ground-wetness")).toBe(wetness);
    expect(container.querySelector(".weather-rain-glass")).toBe(glass);
    expect(container.querySelector(".weather-glass-drop")).toBe(drop);
  });

  it("雨→雪退出期间 ground/glass 暂留且保留旧天气 data-* 与风场，并在 2s 内移除", async () => {
    function Harness({ snow }: { snow: boolean }) {
      return (
        <WeatherProvider
          initialWeather={
            snow
              ? weather({
                  condition: "snow",
                  wmoCode: 71,
                  intensity: 3,
                  isDay: true,
                  animationIntensity: "subtle",
                  windSpeedKph: 5,
                })
              : weather({
                  condition: "rain",
                  intensity: 2,
                  isDay: false,
                  animationIntensity: "standard",
                  windSpeedKph: 30,
                })
          }
        >
          <WeatherBackdrop />
        </WeatherProvider>
      );
    }

    const { container, rerender } = render(<Harness snow={false} />);
    const backdrop = container.querySelector(".weather-backdrop")!;
    const scene = container.querySelector(".weather-scene")!;
    const ground = container.querySelector(".weather-ground-impacts")!;
    const glass = container.querySelector<HTMLElement>(".weather-rain-glass")!;
    expect(ground).toHaveAttribute("data-weather-force", "2");
    expect(ground).toHaveAttribute("data-day", "false");
    expect(ground).toHaveAttribute("data-intensity", "standard");
    expect(glass.style.getPropertyValue("--rain-angle")).toBe("22deg");

    rerender(<Harness snow={true} />);

    // 退出期间：场景根切到 snow（唯一 scene 节点不重建），ground/glass 暂留且仍是同一批节点。
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelector(".weather-scene")).toBe(scene);
    expect(scene).toHaveAttribute("data-weather-scene", "snow");
    const exitingGround = container.querySelector(".weather-ground-impacts");
    const exitingGlass = container.querySelector<HTMLElement>(
      ".weather-rain-glass",
    );
    expect(exitingGround).toBe(ground);
    expect(exitingGlass).toBe(glass);

    const assertOldAttrs = () => {
      expect(exitingGround).toHaveAttribute("data-weather-force", "2");
      expect(exitingGround).toHaveAttribute("data-day", "false");
      expect(exitingGround).toHaveAttribute("data-intensity", "standard");
      expect(exitingGround).toHaveAttribute("data-animated", "true");
      expect(exitingGlass).toHaveAttribute("data-weather-force", "2");
      expect(exitingGlass).toHaveAttribute("data-day", "false");
      expect(exitingGlass).toHaveAttribute("data-intensity", "standard");
      expect(exitingGlass!.style.getPropertyValue("--rain-angle")).toBe(
        "22deg",
      );
      expect(exitingGround!.parentElement).toBe(backdrop);
      expect(exitingGlass!.parentElement).toBe(backdrop);
      expect(backdrop.children).toHaveLength(3);
      expect(scene.nextElementSibling).toBe(exitingGround);
      expect(exitingGround!.nextElementSibling).toBe(exitingGlass);
    };
    assertOldAttrs();

    // 淡出中途（约 150ms，远小于 850ms）仍保留旧 data-*，不提前卸载或改写成雪天属性。
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(container.querySelector(".weather-ground-impacts")).toBe(
      exitingGround,
    );
    expect(container.querySelector(".weather-rain-glass")).toBe(exitingGlass);
    assertOldAttrs();

    await waitFor(
      () => {
        expect(container.querySelector(".weather-ground-impacts")).toBeNull();
        expect(container.querySelector(".weather-rain-glass")).toBeNull();
      },
      { timeout: 2000 },
    );
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(backdrop.children).toHaveLength(1);
  }, 10000);

  it("雨→雪→雨快速回切复用原 ground/glass 节点、无重复残留且不被迟到的退出清理移除", async () => {
    function Shell({ condition }: { condition: "rain" | "snow" }) {
      return (
        <WeatherProvider initialWeather={weather({ condition })}>
          <WeatherBackdrop />
        </WeatherProvider>
      );
    }

    const { container, rerender } = render(<Shell condition="rain" />);
    const ground = container.querySelector(".weather-ground-impacts")!;
    const glass = container.querySelector(".weather-rain-glass")!;

    rerender(<Shell condition="snow" />);
    expect(container.querySelector(".weather-ground-impacts")).toBe(ground);

    // 在 0.85s 退出完成前回切到雨：同一 DOM 节点取消退出，不产生第二份节点。
    rerender(<Shell condition="rain" />);
    expect(container.querySelector(".weather-ground-impacts")).toBe(ground);
    expect(container.querySelector(".weather-rain-glass")).toBe(glass);
    expect(container.querySelectorAll(".weather-ground-impacts")).toHaveLength(
      1,
    );
    expect(container.querySelectorAll(".weather-rain-glass")).toHaveLength(1);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(ground).not.toHaveAttribute("inert");

    // 再等过原退出周期（1.2s），节点仍常驻、opacity 回到 1 且无残留。
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(container.querySelector(".weather-ground-impacts")).toBe(ground);
    expect(container.querySelector(".weather-rain-glass")).toBe(glass);
    expect(container.querySelectorAll(".weather-ground-impacts")).toHaveLength(
      1,
    );
    expect(container.querySelectorAll(".weather-rain-glass")).toHaveLength(1);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    const backdrop = container.querySelector(".weather-backdrop")!;
    expect(backdrop.children).toHaveLength(3);
    expect(backdrop.children[1]).toBe(ground);
    expect(backdrop.children[2]).toBe(glass);
  }, 10000);

  it("退出完成后的后续非雨→雨激活重新挂载 ground/glass 并交叉淡入到 opacity=1", async () => {
    function Shell({ condition }: { condition: "rain" | "cloudy" }) {
      return (
        <WeatherProvider initialWeather={weather({ condition })}>
          <WeatherBackdrop />
        </WeatherProvider>
      );
    }
    const { container, rerender } = render(<Shell condition="rain" />);
    const firstGround = container.querySelector<HTMLElement>(
      ".weather-ground-impacts",
    )!;
    expect(firstGround.style.opacity).toBe("1");

    rerender(<Shell condition="cloudy" />);
    await waitFor(
      () =>
        expect(container.querySelector(".weather-ground-impacts")).toBeNull(),
      { timeout: 2000 },
    );
    expect(container.querySelector(".weather-rain-glass")).toBeNull();

    rerender(<Shell condition="rain" />);
    const nextGround = container.querySelector<HTMLElement>(
      ".weather-ground-impacts",
    )!;
    const nextGlass = container.querySelector<HTMLElement>(
      ".weather-rain-glass",
    )!;
    expect(nextGround).not.toBeNull();
    expect(nextGround).not.toBe(firstGround);
    expect(nextGlass).not.toBeNull();

    // 后续非雨→雨必须真实从 <1 淡入：先采样到 opacity<1，再等到收敛为 1。
    const groundFirst = Number(nextGround.style.opacity);
    const glassFirst = Number(nextGlass.style.opacity);
    expect(groundFirst).toBeGreaterThanOrEqual(0);
    expect(groundFirst).toBeLessThan(1);
    expect(glassFirst).toBeLessThan(1);

    const groundSamples: number[] = [groundFirst];
    await waitFor(
      () => {
        const current = Number(nextGround.style.opacity);
        groundSamples.push(current);
        expect(current).toBe(1);
      },
      { timeout: 2000 },
    );
    expect(groundSamples.some((value) => value < 1)).toBe(true);
    expect(groundSamples.at(-1)).toBe(1);
    await waitFor(() => expect(nextGlass.style.opacity).toBe("1"), {
      timeout: 2000,
    });
    expect(container.querySelectorAll(".weather-ground-impacts")).toHaveLength(
      1,
    );
    expect(container.querySelectorAll(".weather-rain-glass")).toHaveLength(1);
  }, 10000);
});

describe("WeatherBackdrop 阴天云影层挂载条件", () => {
  it("SSR/未水合即使阴天也不输出云影层（normal 与 reduce 一致）", () => {
    hydratedMock.mockReturnValue(false);
    const markup = renderToStaticMarkup(
      <WeatherProvider initialWeather={weather({ condition: "cloudy" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(markup).not.toContain("weather-cloud-shadow");
    reducedMotion.value = true;
    hydratedMock.mockReturnValue(true);
    const reducedMarkup = renderToStaticMarkup(
      <WeatherProvider initialWeather={weather({ condition: "cloudy" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(reducedMarkup).not.toContain("weather-cloud-shadow");
  });

  it("阴天且允许动态效果时在背景容器之后渲染唯一云影层：fixed、aria-hidden、data-animated/paused/force、风速风档、两条带", () => {
    const { container } = render(
      <WeatherProvider
        initialWeather={weather({
          condition: "cloudy",
          intensity: 3,
          windSpeedKph: 30,
        })}
      >
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    const backdrop = container.querySelector(".weather-backdrop")!;
    const layers = container.querySelectorAll<HTMLElement>(
      ".weather-cloud-shadow",
    );
    expect(layers).toHaveLength(1);
    const layer = layers[0]!;
    // 云影层在背景容器之外、之后（同 z-index 0，DOM 顺序决定压在天空之上）。
    expect(layer.parentElement).toBe(backdrop.parentElement);
    expect(
      backdrop.compareDocumentPosition(layer) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(backdrop.querySelector(".weather-cloud-shadow")).toBeNull();
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelector(".weather-ground-impacts")).toBeNull();
    expect(container.querySelector(".weather-rain-glass")).toBeNull();
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.getAttribute("data-animated")).toBe("true");
    expect(layer.getAttribute("data-paused")).toBe("false");
    expect(layer.getAttribute("data-weather-force")).toBe("3");
    expect(layer.classList.contains("fixed")).toBe(true);
    expect(layer.classList.contains("pointer-events-none")).toBe(true);
    // 复用 weather-scene 的 windVariables（恰好两个键），不自带第二套风档。
    expect(layer.style.getPropertyValue("--cloud-drift")).toBe("3.5rem");
    expect(layer.style.getPropertyValue("--rain-angle")).toBe("22deg");
    const belts = layer.querySelectorAll(".weather-cloud-shadow-belt");
    expect(belts).toHaveLength(2);
    expect(belts[0]!.classList.contains("weather-cloud-shadow-far")).toBe(true);
    expect(belts[1]!.classList.contains("weather-cloud-shadow-near")).toBe(
      true,
    );
    expect(belts[0]!.children).toHaveLength(0);
    expect(layer.textContent).toBe("");
  });

  it.each(["clear", "rain", "thunderstorm", "snow", "fog", "unknown"] as const)(
    "非阴天 condition=%s 不渲染云影层",
    (condition) => {
      const { container } = render(
        <WeatherProvider initialWeather={weather({ condition, intensity: 2 })}>
          <WeatherBackdrop />
        </WeatherProvider>,
      );
      expect(container.querySelector(".weather-cloud-shadow")).toBeNull();
    },
  );

  it("ambientEnabled=false 或减少动态效果时阴天也不渲染云影层", () => {
    const off = render(
      <WeatherProvider
        initialWeather={weather({ condition: "cloudy", ambientEnabled: false })}
      >
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(off.container.querySelector(".weather-cloud-shadow")).toBeNull();
    off.unmount();
    reducedMotion.value = true;
    const reduced = render(
      <WeatherProvider initialWeather={weather({ condition: "cloudy" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(reduced.container.querySelector(".weather-cloud-shadow")).toBeNull();
  });

  it("data-paused 跟随页面可见性暂停/恢复，且暂停不卸载云影层节点", async () => {
    const hiddenSpy = vi
      .spyOn(document, "hidden", "get")
      .mockReturnValue(false);
    const { container } = render(
      <WeatherProvider initialWeather={weather({ condition: "cloudy" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    const layer = container.querySelector<HTMLElement>(
      ".weather-cloud-shadow",
    )!;
    expect(layer).toHaveAttribute("data-paused", "false");
    hiddenSpy.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => {
      expect(layer).toHaveAttribute("data-paused", "true");
    });
    expect(layer.isConnected).toBe(true);
    hiddenSpy.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => {
      expect(layer).toHaveAttribute("data-paused", "false");
    });
    expect(container.querySelector<HTMLElement>(".weather-cloud-shadow")).toBe(
      layer,
    );
  });
});
