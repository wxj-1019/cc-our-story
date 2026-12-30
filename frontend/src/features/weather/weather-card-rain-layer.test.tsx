import { act, render, waitFor } from "@testing-library/react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap, WeatherData } from "@/lib/api-types";

const {
  apiSend,
  apiGet,
  reducedMotion,
  hydratedMock,
  bootstrapState,
  cardRainSpy,
} = vi.hoisted(() => {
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
    reducedMotion: { value: false as boolean | null },
    hydratedMock: vi.fn(() => true),
    bootstrapState: { value: defaultBootstrap, defaultValue: defaultBootstrap },
    cardRainSpy: vi.fn(),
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
vi.mock("./weather-card-rain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./weather-card-rain")>();
  const Original = actual.WeatherCardRain;
  return {
    ...actual,
    WeatherCardRain: function CountedWeatherCardRain() {
      cardRainSpy();
      return Original();
    },
  };
});

import { WeatherBackdrop } from "./weather-backdrop";
import { WeatherCardRainLayer } from "./weather-card-rain-layer";
import {
  WeatherProvider,
  useOptionalWeather,
  useWeather,
} from "./weather-context";
import { RAIN_LAYER_FADE } from "./weather-motion";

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

type MockObserverInstance = {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  observe: ReturnType<typeof vi.fn>;
  unobserve: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  targets: Element[];
};

function installMockIO() {
  const instances: MockObserverInstance[] = [];
  const Ctor = vi.fn(function (
    this: unknown,
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    const instance: MockObserverInstance = {
      callback,
      options,
      observe: vi.fn((el: Element) => {
        instance.targets.push(el);
      }),
      unobserve: vi.fn(),
      disconnect: vi.fn(() => {
        instance.targets.length = 0;
      }),
      targets: [],
    };
    instances.push(instance);
    return instance;
  });
  vi.stubGlobal("IntersectionObserver", Ctor);

  const emit = (index: number, isIntersecting: boolean) => {
    const instance = instances[index]!;
    const target =
      instance.targets[0] ??
      document.querySelector(".weather-card-rain-shell")!;
    act(() => {
      instance.callback(
        [
          {
            isIntersecting,
            target,
            intersectionRatio: isIntersecting ? 1 : 0,
          } as IntersectionObserverEntry,
        ],
        instance as unknown as IntersectionObserver,
      );
    });
  };

  return { Ctor, instances, emit };
}

function mockDocumentHidden(initial = false) {
  let hidden = initial;
  const spy = vi
    .spyOn(document, "hidden", "get")
    .mockImplementation(() => hidden);
  return {
    set(value: boolean) {
      hidden = value;
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    },
    restore() {
      spy.mockRestore();
    },
  };
}

function tree(initialWeather: WeatherData | null, extra?: React.ReactNode) {
  return (
    <WeatherProvider initialWeather={initialWeather}>
      {extra}
      <div className="host-card">
        <WeatherCardRainLayer />
      </div>
    </WeatherProvider>
  );
}

beforeEach(() => {
  reducedMotion.value = false;
  hydratedMock.mockReset();
  hydratedMock.mockReturnValue(true);
  bootstrapState.value = bootstrapState.defaultValue;
  cardRainSpy.mockClear();
  apiSend.mockReset();
  apiGet.mockReset();
  apiGet.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useOptionalWeather", () => {
  it("无 Provider 返回 null 不抛错；有 Provider 返回上下文；useWeather 仍要求 Provider", () => {
    let optionalInside: ReturnType<typeof useOptionalWeather> = null;
    function OptionalProbe() {
      optionalInside = useOptionalWeather();
      return null;
    }
    function StrictProbe() {
      useWeather();
      return null;
    }

    expect(() => render(<OptionalProbe />)).not.toThrow();
    expect(optionalInside).toBeNull();

    let inContextPaused: boolean | undefined;
    function InnerProbe() {
      const ctx = useOptionalWeather();
      const strict = useWeather();
      inContextPaused = ctx?.paused;
      expect(ctx).toBe(strict);
      return null;
    }
    render(
      <WeatherProvider initialWeather={weather()}>
        <InnerProbe />
      </WeatherProvider>,
    );
    expect(inContextPaused).toBe(false);

    expect(() => render(<StrictProbe />)).toThrow();
  });
});

describe("WeatherCardRainLayer 挂载门控与 SSR", () => {
  it("无 Provider 不抛错、不渲染壳也不渲染 .weather-card-rain、不创建 IO", () => {
    const io = installMockIO();
    const { container } = render(<WeatherCardRainLayer />);
    expect(container.innerHTML).toBe("");
    expect(container.querySelector(".weather-card-rain-shell")).toBeNull();
    expect(container.querySelector(".weather-card-rain")).toBeNull();
    expect(io.Ctor).not.toHaveBeenCalled();
  });

  it("SSR（renderToStaticMarkup 与 renderToString）即使雨天也不输出壳或卡片雨", () => {
    hydratedMock.mockReturnValue(false);
    const node = (
      <WeatherProvider initialWeather={weather({ condition: "thunderstorm" })}>
        <WeatherCardRainLayer />
      </WeatherProvider>
    );
    const staticHtml = renderToStaticMarkup(node);
    const stringHtml = renderToString(node);
    expect(staticHtml).toBe("");
    expect(stringHtml).toBe("");
    expect(staticHtml).not.toContain("weather-card-rain");
  });

  it("未水合（hydrated=false）不渲染壳也不建 IO；水合首次激活直接 opacity=1 显示", () => {
    const io = installMockIO();
    hydratedMock.mockReturnValue(false);
    const { container, rerender } = render(tree(weather()));
    expect(container.querySelector(".weather-card-rain-shell")).toBeNull();
    expect(io.Ctor).not.toHaveBeenCalled();

    hydratedMock.mockReturnValue(true);
    rerender(tree(weather()));
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    expect(shell).not.toBeNull();
    // 首次水合激活不做 0 -> 1 淡入。
    expect(shell.style.opacity).toBe("1");
    expect(shell).toHaveAttribute("data-animated", "true");
  });

  it.each(["rain", "thunderstorm"] as const)(
    "%s 雨天渲染壳与 6 striker + 6 impact + 2 runoff + 1 湿痕，data-* 齐全",
    (condition) => {
      installMockIO();
      const { container } = render(
        tree(
          weather({
            condition,
            intensity: 3,
            isDay: false,
            animationIntensity: "standard",
          }),
        ),
      );
      const shell = container.querySelector<HTMLElement>(
        ".weather-card-rain-shell",
      )!;
      expect(shell).not.toBeNull();
      expect(shell.parentElement).toBe(container.querySelector(".host-card"));
      expect(shell).toHaveAttribute("aria-hidden", "true");
      expect(shell).toHaveAttribute("data-animated", "true");
      expect(shell).toHaveAttribute("data-paused", "false");
      expect(shell).toHaveAttribute("data-weather-force", "3");
      expect(shell).toHaveAttribute("data-day", "false");
      expect(shell).toHaveAttribute("data-intensity", "standard");
      expect(shell.classList.contains("weather-card-rain")).toBe(false);

      const rains = shell.querySelectorAll(".weather-card-rain");
      expect(rains).toHaveLength(1);
      const rain = rains[0]!;
      expect(rain.parentElement).toBe(shell);
      expect(rain).toHaveAttribute("aria-hidden", "true");
      expect(rain).not.toHaveAttribute("data-paused");
      expect(rain.querySelectorAll(".weather-card-rain-wetness")).toHaveLength(
        1,
      );
      expect(rain.querySelectorAll(".weather-card-rain-striker")).toHaveLength(
        6,
      );
      expect(rain.querySelectorAll(".weather-card-rain-impact")).toHaveLength(
        6,
      );
      expect(rain.querySelectorAll(".weather-card-rain-runoff")).toHaveLength(
        2,
      );
      expect(rain.querySelectorAll(".weather-particle")).toHaveLength(0);
    },
  );

  it.each(["clear", "cloudy", "snow", "fog", "unknown"])(
    "非雨 condition=%s 不渲染壳/卡片雨也不创建 IO",
    (condition) => {
      const io = installMockIO();
      const { container } = render(tree(weather({ condition })));
      expect(container.querySelector(".weather-card-rain-shell")).toBeNull();
      expect(container.querySelector(".weather-card-rain")).toBeNull();
      expect(io.Ctor).not.toHaveBeenCalled();
    },
  );

  it.each(["rain", "thunderstorm"])(
    "ambientEnabled=false 时 %s 不渲染壳也不创建 IO",
    (condition) => {
      const io = installMockIO();
      const { container } = render(
        tree(weather({ condition, ambientEnabled: false })),
      );
      expect(container.querySelector(".weather-card-rain-shell")).toBeNull();
      expect(io.Ctor).not.toHaveBeenCalled();
    },
  );

  it.each(["rain", "thunderstorm"])(
    "已水合减少动态效果时 %s 不渲染壳也不创建 IO",
    (condition) => {
      const io = installMockIO();
      reducedMotion.value = true;
      const { container } = render(tree(weather({ condition })));
      expect(container.querySelector(".weather-card-rain-shell")).toBeNull();
      expect(container.querySelector(".weather-card-rain")).toBeNull();
      expect(io.Ctor).not.toHaveBeenCalled();
    },
  );

  it("无 weather（null）不渲染壳也不创建 IO", () => {
    const io = installMockIO();
    const { container } = render(tree(null));
    expect(container.querySelector(".weather-card-rain-shell")).toBeNull();
    expect(io.Ctor).not.toHaveBeenCalled();
  });
});

describe("WeatherCardRainLayer 的 IntersectionObserver 与暂停", () => {
  it("IO 只 observe 壳元素、threshold 0，重渲染不重复 observe，卸载 disconnect", () => {
    const io = installMockIO();
    const { container, unmount } = render(tree(weather()));
    const shell = container.querySelector(".weather-card-rain-shell")!;
    const inner = container.querySelector(".weather-card-rain")!;

    expect(io.Ctor).toHaveBeenCalledTimes(1);
    expect(io.instances).toHaveLength(1);
    const obs = io.instances[0]!;
    expect(obs.options).toEqual({ threshold: 0 });
    expect(obs.observe).toHaveBeenCalledTimes(1);
    expect(obs.observe).toHaveBeenCalledWith(shell);
    expect(obs.observe).not.toHaveBeenCalledWith(inner);
    expect(obs.disconnect).not.toHaveBeenCalled();

    // 触发 offscreen 更新后再重渲染，effect [shellEl] 不重建 IO。
    io.emit(0, false);
    expect(obs.observe).toHaveBeenCalledTimes(1);
    expect(obs.disconnect).not.toHaveBeenCalled();

    unmount();
    expect(obs.disconnect).toHaveBeenCalledTimes(1);
  });

  it("非雨/reduce 切换退出完成后卸载壳并 disconnect IO", async () => {
    const io = installMockIO();
    function Shell({ w }: { w: WeatherData }) {
      return (
        <WeatherProvider initialWeather={w}>
          <WeatherCardRainLayer />
        </WeatherProvider>
      );
    }
    const { container, rerender } = render(<Shell w={weather()} />);
    expect(container.querySelectorAll(".weather-card-rain-shell")).toHaveLength(
      1,
    );
    expect(io.instances).toHaveLength(1);

    rerender(<Shell w={weather({ condition: "snow" })} />);
    // 退出动画期间壳仍在 DOM，IO 尚未断开，无第二份节点。
    expect(container.querySelectorAll(".weather-card-rain-shell")).toHaveLength(
      1,
    );
    expect(io.instances[0]!.disconnect).not.toHaveBeenCalled();

    await waitFor(
      () =>
        expect(container.querySelector(".weather-card-rain-shell")).toBeNull(),
      { timeout: 2000 },
    );
    expect(container.querySelector(".weather-card-rain")).toBeNull();
    expect(io.instances[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(io.instances).toHaveLength(1);
  }, 10000);

  it("offscreen true/false 只改壳 data-paused，不改 data-animated/display，也不改内层任何 DOM 引用或重建粒子", () => {
    const io = installMockIO();
    const { container } = render(tree(weather()));
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    const innerBefore = shell.querySelector(".weather-card-rain")!;
    const descendantsBefore = Array.from(innerBefore.querySelectorAll("*"));
    const spyCallsAfterMount = cardRainSpy.mock.calls.length;
    expect(spyCallsAfterMount).toBe(1);

    io.emit(0, false);
    expect(shell).toHaveAttribute("data-paused", "true");
    expect(shell).toHaveAttribute("data-animated", "true");
    expect(shell.style.display).not.toBe("none");
    expect(shell.isConnected).toBe(true);
    expect(shell.querySelector(".weather-card-rain")).toBe(innerBefore);
    const descendantsAfterPause = Array.from(innerBefore.querySelectorAll("*"));
    expect(descendantsAfterPause).toHaveLength(descendantsBefore.length);
    descendantsBefore.forEach((node, index) => {
      expect(descendantsAfterPause[index]).toBe(node);
    });

    io.emit(0, true);
    expect(shell).toHaveAttribute("data-paused", "false");
    expect(shell.querySelector(".weather-card-rain")).toBe(innerBefore);
    descendantsBefore.forEach((node, index) => {
      expect(innerBefore.querySelectorAll("*")[index]).toBe(node);
    });
    // useMemo 固定 <WeatherCardRain /> 元素引用：offscreen 重渲染不重跑 WeatherCardRain。
    expect(cardRainSpy).toHaveBeenCalledTimes(spyCallsAfterMount);
  });

  it("context.paused 与 offscreen 逻辑 OR；IO 不改 context.paused 状态机也不触发 Provider 重渲染", () => {
    const io = installMockIO();
    const hidden = mockDocumentHidden(false);
    const contextRef: { current: ReturnType<typeof useWeather> | null } = {
      current: null,
    };
    let probeRenders = 0;
    function PausedProbe() {
      contextRef.current = useWeather();
      probeRenders += 1;
      return null;
    }
    const { container } = render(tree(weather(), <PausedProbe />));
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    const rendersBeforeOffscreen = probeRenders;
    expect(shell).toHaveAttribute("data-paused", "false");

    // 仅 offscreen=true：壳暂停，但 context.paused 仍是 false，Provider 与其订阅者未因 IO 重渲染。
    io.emit(0, false);
    expect(shell).toHaveAttribute("data-paused", "true");
    expect(contextRef.current?.paused).toBe(false);
    expect(probeRenders).toBe(rendersBeforeOffscreen);

    // offscreen=true 且 document.hidden=true：仍 true。
    hidden.set(true);
    expect(contextRef.current?.paused).toBe(true);
    expect(shell).toHaveAttribute("data-paused", "true");

    // offscreen 恢复 false（相交）、hidden 仍 true：context.paused 让壳保持暂停。
    io.emit(0, true);
    expect(shell).toHaveAttribute("data-paused", "true");

    // 回到前台且相交：恢复 false。
    hidden.set(false);
    expect(contextRef.current?.paused).toBe(false);
    expect(shell).toHaveAttribute("data-paused", "false");
    hidden.restore();
  });

  it("context.paused=true（页面隐藏）时即使 offscreen=false（相交）壳也 data-paused=true", () => {
    const io = installMockIO();
    const hidden = mockDocumentHidden(false);
    const { container } = render(tree(weather()));
    const shell = container.querySelector(".weather-card-rain-shell")!;
    expect(shell).toHaveAttribute("data-paused", "false");
    hidden.set(true);
    expect(shell).toHaveAttribute("data-paused", "true");
    io.emit(0, true);
    expect(shell).toHaveAttribute("data-paused", "true");
    hidden.restore();
  });

  it("无 IntersectionObserver 环境正常渲染壳且 offscreen=false（data-paused 只跟 context.paused）", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { container } = render(tree(weather()));
    const shell = container.querySelector(".weather-card-rain-shell");
    expect(shell).not.toBeNull();
    expect(shell).toHaveAttribute("data-paused", "false");
    expect(shell).toHaveAttribute("data-animated", "true");
  });

  it("Provider、固定 Backdrop（scene/ground/glass）都不接 IO；多个壳各自只观察自己", () => {
    const io = installMockIO();
    const { container, unmount } = render(
      <WeatherProvider initialWeather={weather({ condition: "rain" })}>
        <WeatherBackdrop />
        <WeatherCardRainLayer />
        <div className="second-card">
          <WeatherCardRainLayer />
        </div>
      </WeatherProvider>,
    );

    const shells = Array.from(
      container.querySelectorAll(".weather-card-rain-shell"),
    );
    expect(shells).toHaveLength(2);
    expect(container.querySelectorAll(".weather-card-rain")).toHaveLength(2);

    // 每个壳各一个 observer（组件实例 effect 各自建立），observe 目标全是壳。
    const observedTargets = io.instances.flatMap((instance) =>
      instance.observe.mock.calls.map(([el]) => el as Element),
    );
    expect(observedTargets).toHaveLength(2);
    for (const target of observedTargets) {
      expect(target.classList.contains("weather-card-rain-shell")).toBe(true);
      expect(shells).toContain(target);
    }
    expect(io.Ctor.mock.calls.length).toBeLessThanOrEqual(2);
    expect(
      io.instances.every((instance) =>
        instance.observe.mock.calls.every(([el]) =>
          (el as Element).classList.contains("weather-card-rain-shell"),
        ),
      ),
    ).toBe(true);

    unmount();
    for (const instance of io.instances) {
      expect(instance.disconnect).toHaveBeenCalled();
    }
  });

  it("纯 Backdrop + Provider（无任何卡片壳）在雨天也不创建 IO", () => {
    const io = installMockIO();
    const { container } = render(
      <WeatherProvider initialWeather={weather({ condition: "rain" })}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(container.querySelector(".weather-backdrop")).not.toBeNull();
    expect(container.querySelector(".weather-scene")).not.toBeNull();
    expect(container.querySelector(".weather-ground-impacts")).not.toBeNull();
    expect(container.querySelector(".weather-rain-glass")).not.toBeNull();
    expect(io.Ctor).not.toHaveBeenCalled();
  });
});

describe("WeatherCardRainLayer 交叉淡化与 rainCycle", () => {
  it("共享 RAIN_LAYER_FADE 为 0.85s", () => {
    expect(RAIN_LAYER_FADE.duration).toBe(0.85);
  });

  it("雨→非雨退出暂留旧 data-* 与同一 DOM，0.85s 淡出后在 2s 内移除", async () => {
    installMockIO();
    function Shell({ snow }: { snow: boolean }) {
      return (
        <WeatherProvider
          initialWeather={
            snow
              ? weather({
                  condition: "snow",
                  intensity: 3,
                  isDay: true,
                  animationIntensity: "subtle",
                })
              : weather({
                  condition: "rain",
                  intensity: 2,
                  isDay: false,
                  animationIntensity: "standard",
                })
          }
        >
          <WeatherCardRainLayer />
        </WeatherProvider>
      );
    }

    const { container, rerender } = render(<Shell snow={false} />);
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    const inner = shell.querySelector(".weather-card-rain")!;
    expect(shell).toHaveAttribute("data-weather-force", "2");
    expect(shell).toHaveAttribute("data-day", "false");
    expect(shell).toHaveAttribute("data-intensity", "standard");

    rerender(<Shell snow={true} />);
    const exiting = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    );
    expect(exiting).toBe(shell);
    expect(exiting!.querySelector(".weather-card-rain")).toBe(inner);
    expect(exiting).toHaveAttribute("data-weather-force", "2");
    expect(exiting).toHaveAttribute("data-day", "false");
    expect(exiting).toHaveAttribute("data-intensity", "standard");
    expect(exiting).toHaveAttribute("data-animated", "true");

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(container.querySelector(".weather-card-rain-shell")).toBe(shell);
    expect(shell).toHaveAttribute("data-weather-force", "2");
    expect(shell).toHaveAttribute("data-day", "false");
    expect(shell).toHaveAttribute("data-intensity", "standard");

    await waitFor(
      () =>
        expect(container.querySelector(".weather-card-rain-shell")).toBeNull(),
      { timeout: 2000 },
    );
    expect(container.querySelector(".weather-card-rain")).toBeNull();
  }, 10000);

  it("雨→雪→雨快速回切复用原壳与内层节点、无重复残留、不被迟到退出清理移除且不重建 IO", async () => {
    const io = installMockIO();
    function Shell({ condition }: { condition: "rain" | "snow" }) {
      return (
        <WeatherProvider initialWeather={weather({ condition })}>
          <WeatherCardRainLayer />
        </WeatherProvider>
      );
    }

    const { container, rerender } = render(<Shell condition="rain" />);
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    const inner = shell.querySelector(".weather-card-rain")!;
    expect(cardRainSpy).toHaveBeenCalledTimes(1);

    rerender(<Shell condition="snow" />);
    expect(container.querySelector(".weather-card-rain-shell")).toBe(shell);

    // 在 0.85s 退出完成前回切到雨：同一 DOM 节点取消退出。
    rerender(<Shell condition="rain" />);
    expect(container.querySelector(".weather-card-rain-shell")).toBe(shell);
    expect(container.querySelector(".weather-card-rain")).toBe(inner);
    expect(container.querySelectorAll(".weather-card-rain-shell")).toHaveLength(
      1,
    );
    expect(container.querySelectorAll(".weather-card-rain")).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(container.querySelector(".weather-card-rain-shell")).toBe(shell);
    expect(container.querySelector(".weather-card-rain")).toBe(inner);
    expect(container.querySelectorAll(".weather-card-rain-shell")).toHaveLength(
      1,
    );
    expect(container.querySelectorAll(".weather-card-rain")).toHaveLength(1);
    expect(shell.style.opacity).toBe("1");
    expect(shell).toHaveAttribute("data-animated", "true");
    // 同一个壳节点持续挂载：IO 不重建、不重复 observe、不 disconnect；内层未重渲染。
    expect(io.instances).toHaveLength(1);
    expect(io.instances[0]!.observe).toHaveBeenCalledTimes(1);
    expect(io.instances[0]!.disconnect).not.toHaveBeenCalled();
    expect(cardRainSpy).toHaveBeenCalledTimes(1);
  }, 10000);

  it("雨→雨（雷暴/日夜/强度变化）不重建壳与内层粒子但同步壳 data-*", () => {
    installMockIO();
    function Shell({ w }: { w: WeatherData }) {
      return (
        <WeatherProvider initialWeather={w}>
          <WeatherCardRainLayer />
        </WeatherProvider>
      );
    }
    const { container, rerender } = render(
      <Shell w={weather({ condition: "rain", intensity: 1, isDay: true })} />,
    );
    const shell = container.querySelector(".weather-card-rain-shell")!;
    const inner = shell.querySelector(".weather-card-rain")!;
    expect(shell).toHaveAttribute("data-weather-force", "1");
    expect(shell).toHaveAttribute("data-day", "true");
    expect(shell).toHaveAttribute("data-intensity", "subtle");

    rerender(
      <Shell
        w={weather({
          condition: "thunderstorm",
          intensity: 3,
          isDay: false,
          animationIntensity: "standard",
        })}
      />,
    );
    expect(container.querySelector(".weather-card-rain-shell")).toBe(shell);
    expect(shell.querySelector(".weather-card-rain")).toBe(inner);
    expect(shell).toHaveAttribute("data-weather-force", "3");
    expect(shell).toHaveAttribute("data-day", "false");
    expect(shell).toHaveAttribute("data-intensity", "standard");
    expect(cardRainSpy).toHaveBeenCalledTimes(1);
  });

  it("退出完成后的后续非雨→雨新激活从 opacity<1 淡入到 1，且为新节点", async () => {
    installMockIO();
    function Shell({ condition }: { condition: "rain" | "cloudy" }) {
      return (
        <WeatherProvider initialWeather={weather({ condition })}>
          <WeatherCardRainLayer />
        </WeatherProvider>
      );
    }
    const { container, rerender } = render(<Shell condition="rain" />);
    const firstShell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    expect(firstShell.style.opacity).toBe("1");

    rerender(<Shell condition="cloudy" />);
    await waitFor(
      () =>
        expect(container.querySelector(".weather-card-rain-shell")).toBeNull(),
      { timeout: 2000 },
    );

    rerender(<Shell condition="rain" />);
    const nextShell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    expect(nextShell).not.toBeNull();
    expect(nextShell).not.toBe(firstShell);

    const firstOpacity = Number(nextShell.style.opacity);
    expect(firstOpacity).toBeGreaterThanOrEqual(0);
    expect(firstOpacity).toBeLessThan(1);

    const samples = [firstOpacity];
    await waitFor(
      () => {
        const current = Number(nextShell.style.opacity);
        samples.push(current);
        expect(current).toBe(1);
      },
      { timeout: 2000 },
    );
    expect(samples.some((value) => value < 1)).toBe(true);
    expect(samples.at(-1)).toBe(1);
    expect(container.querySelectorAll(".weather-card-rain-shell")).toHaveLength(
      1,
    );
  }, 10000);
});

describe("WeatherCardRainLayer 面上雨滴与悬停加速", () => {
  function finePointer(matches: boolean) {
    const matchMedia = vi.fn(() => ({
      matches,
      media: "",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn(),
    }));
    vi.stubGlobal("matchMedia", matchMedia);
    return matchMedia;
  }

  it("壳内同时包含顶缘带与面上雨滴：面上雨滴 1 个根、4 个落点，各 1 来滴 + 1 水花 + 1 水珠；壳带 data-hovered=false", () => {
    installMockIO();
    finePointer(true);
    const { container } = render(tree(weather({ intensity: 3 })));
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    expect(shell.children).toHaveLength(2);
    expect(shell.children[0]).toBe(shell.querySelector(".weather-card-rain"));
    const face = shell.querySelector(".weather-rain-face");
    expect(shell.children[1]).toBe(face);
    expect(face).toHaveAttribute("aria-hidden", "true");
    expect(face!.parentElement).toBe(shell);
    expect(face!.querySelectorAll(".weather-rain-face-drop")).toHaveLength(4);
    expect(face!.querySelectorAll(".weather-rain-face-striker")).toHaveLength(
      4,
    );
    expect(face!.querySelectorAll(".weather-rain-face-impact")).toHaveLength(4);
    expect(face!.querySelectorAll(".weather-rain-face-bead")).toHaveLength(4);
    expect(face!.querySelectorAll(".weather-card-rain")).toHaveLength(0);
    expect(shell).toHaveAttribute("data-hovered", "false");
  });

  it("精确指针：指针进入 / 离开宿主卡片切换 data-hovered，键盘焦点进出同样生效，且不重建粒子 DOM", () => {
    installMockIO();
    finePointer(true);
    const { container } = render(tree(weather()));
    const host = container.querySelector<HTMLElement>(".host-card")!;
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    const bead = shell.querySelector(".weather-rain-face-bead");
    expect(shell).toHaveAttribute("data-hovered", "false");

    act(() => {
      host.dispatchEvent(new Event("pointerenter"));
    });
    expect(shell).toHaveAttribute("data-hovered", "true");

    act(() => {
      host.dispatchEvent(new Event("pointerleave"));
    });
    expect(shell).toHaveAttribute("data-hovered", "false");

    act(() => {
      host.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(shell).toHaveAttribute("data-hovered", "true");
    act(() => {
      host.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(shell).toHaveAttribute("data-hovered", "false");

    // 悬停状态只改属性：壳与粒子节点复用，不触发粒子重渲染。
    expect(container.querySelector(".weather-card-rain-shell")).toBe(shell);
    expect(shell.querySelector(".weather-rain-face-bead")).toBe(bead);
    expect(shell).toHaveAttribute("data-paused", "false");
    expect(shell).toHaveAttribute("data-animated", "true");
  });

  it("触控 / 粗指针：不挂监听，指针事件不改变 data-hovered；无 matchMedia 时也不抛错", () => {
    installMockIO();
    const matchMedia = finePointer(false);
    const { container, unmount } = render(tree(weather()));
    const host = container.querySelector<HTMLElement>(".host-card")!;
    act(() => {
      host.dispatchEvent(new Event("pointerenter"));
      host.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(container.querySelector(".weather-card-rain-shell")).toHaveAttribute(
      "data-hovered",
      "false",
    );
    expect(matchMedia).toHaveBeenCalled();
    unmount();

    vi.stubGlobal("matchMedia", undefined);
    const coarse = render(tree(weather()));
    const coarseHost =
      coarse.container.querySelector<HTMLElement>(".host-card")!;
    expect(() => {
      act(() => {
        coarseHost.dispatchEvent(new Event("pointerenter"));
      });
    }).not.toThrow();
    expect(
      coarse.container.querySelector(".weather-card-rain-shell"),
    ).toHaveAttribute("data-hovered", "false");
  });

  it("卸载时移除宿主监听：卸载后再触发宿主事件不影响新壳", () => {
    installMockIO();
    finePointer(true);
    const { container, unmount } = render(tree(weather()));
    const host = container.querySelector<HTMLElement>(".host-card")!;
    act(() => {
      host.dispatchEvent(new Event("pointerenter"));
    });
    expect(container.querySelector(".weather-card-rain-shell")).toHaveAttribute(
      "data-hovered",
      "true",
    );
    unmount();
    const second = render(tree(weather()));
    const secondHost =
      second.container.querySelector<HTMLElement>(".host-card")!;
    act(() => {
      host.dispatchEvent(new Event("pointerleave"));
      secondHost.dispatchEvent(new Event("pointerenter"));
    });
    expect(
      second.container.querySelector(".weather-card-rain-shell"),
    ).toHaveAttribute("data-hovered", "true");
    act(() => {
      secondHost.dispatchEvent(new Event("pointerleave"));
    });
    expect(
      second.container.querySelector(".weather-card-rain-shell"),
    ).toHaveAttribute("data-hovered", "false");
  });
});

describe("WeatherCardRainLayer 悬停加速的逐滴边界同步", () => {
  function pointer(matches: boolean) {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches,
        media: "",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        onchange: null,
        dispatchEvent: vi.fn(),
      })),
    );
  }

  function iteration(target: Element, animationName: string) {
    const event = new Event("animationiteration", { bubbles: true });
    Object.defineProperty(event, "animationName", { value: animationName });
    act(() => {
      target.dispatchEvent(event);
    });
  }

  function stubAnimations(bead: HTMLElement) {
    const first = { currentTime: 111.5 };
    const second = { currentTime: 999 };
    let calls = 0;
    bead.getAnimations = () => {
      calls += 1;
      // 第一次读到的是旧动画（记录相位），之后读到的是换关键帧后的新动画。
      return (calls === 1
        ? [first]
        : [first, second]) as unknown as Animation[];
    };
    return { first, second };
  }

  it("每滴只在自己的循环边界切换 data-fast，并把旧相位写回新动画；未悬停时不切换", () => {
    installMockIO();
    pointer(true);
    const { container } = render(tree(weather({ intensity: 3 })));
    const host = container.querySelector<HTMLElement>(".host-card")!;
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    const drops = [
      ...shell.querySelectorAll<HTMLElement>(".weather-rain-face-drop"),
    ];
    expect(drops).toHaveLength(4);
    const bead = drops[0]!.querySelector<HTMLElement>(
      ".weather-rain-face-bead",
    )!;
    const otherBead = drops[1]!.querySelector<HTMLElement>(
      ".weather-rain-face-bead",
    )!;
    const { first, second } = stubAnimations(bead);
    expect(shell).toHaveAttribute("data-hovered", "false");
    expect(drops[0]!.dataset.fast).toBeUndefined();

    act(() => {
      host.dispatchEvent(new Event("pointerenter"));
    });
    // 顶缘水痕立刻加速；这一滴水珠不瞬移。
    expect(shell).toHaveAttribute("data-hovered", "true");
    expect(drops[0]!.dataset.fast).toBeUndefined();

    iteration(bead, "weather-card-runoff");
    expect(drops[0]!.dataset.fast).toBeUndefined();

    iteration(bead, "weather-rain-face-bead");
    expect(drops[0]!.dataset.fast).toBe("true");
    // 新动画的相位被写回旧值，不会跳成负延迟相位。
    expect(first.currentTime).toBe(111.5);
    expect(second.currentTime).toBe(111.5);
    // 其它滴等自己的边界。
    expect(drops[1]!.dataset.fast).toBeUndefined();

    act(() => {
      host.dispatchEvent(new Event("pointerleave"));
    });
    expect(shell).toHaveAttribute("data-hovered", "false");
    expect(drops[0]!.dataset.fast).toBe("true");
    iteration(bead, "weather-rain-face-bead");
    expect(drops[0]!.dataset.fast).toBe("false");
    // 未悬停时其它滴保持常态。
    iteration(otherBead, "weather-rain-face-bead");
    expect(drops[1]!.dataset.fast).toBeUndefined();
  });

  it("粗指针下即使有水珠循环事件也不进入加速；无 getAnimations 的环境安全跳过", () => {
    installMockIO();
    pointer(false);
    const { container } = render(tree(weather()));
    const shell = container.querySelector<HTMLElement>(
      ".weather-card-rain-shell",
    )!;
    const drop = shell.querySelector<HTMLElement>(".weather-rain-face-drop")!;
    const bead = drop.querySelector<HTMLElement>(".weather-rain-face-bead")!;
    // jsdom 没有 getAnimations：不应抛错，也不应置位。
    expect(() => iteration(bead, "weather-rain-face-bead")).not.toThrow();
    expect(drop.dataset.fast).toBeUndefined();
    expect(shell).toHaveAttribute("data-hovered", "false");
  });
});
