import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap, HomeWeatherData, WeatherData } from "@/lib/api-types";
import { ApiError } from "@/lib/api-error";

const { apiSend, apiGet, reducedMotion, bootstrapState } = vi.hoisted(() => {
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
    bootstrapState: { value: defaultBootstrap, defaultValue: defaultBootstrap },
  };
});

vi.mock("@/lib/client-api", () => ({ apiSend, apiGet }));
vi.mock("@/lib/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers")>();
  return { ...actual, useBootstrap: () => bootstrapState.value };
});
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  return { ...actual, useReducedMotion: () => reducedMotion.value };
});

import { WeatherExperience } from "./weather-experience";
import { WeatherBackdrop } from "./weather-backdrop";
import { WeatherProvider } from "./weather-context";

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

function bootstrapWith(
  overrides: {
    personalMode?: boolean;
    role?: "boy" | "girl";
    displayName?: string;
  } = {},
): Bootstrap {
  const role = overrides.role;
  return {
    ...bootstrapState.defaultValue,
    authenticated: role !== undefined,
    user: role
      ? {
          id: role === "girl" ? 2 : 1,
          userName: role,
          role,
          displayName:
            overrides.displayName ?? (role === "girl" ? "小予" : "阿明"),
        }
      : null,
    site: {
      ...bootstrapState.defaultValue.site,
      personalMode: overrides.personalMode ?? false,
    },
  };
}

type ProviderProps = {
  initialWeather?: WeatherData | null;
  initialHome?: HomeWeatherData;
  unavailable?: boolean;
};

function Tree({
  children,
  provider,
}: {
  children: React.ReactNode;
  provider: ProviderProps;
}) {
  return (
    <WeatherProvider
      initialWeather={provider.initialWeather}
      initialHome={provider.initialHome}
      unavailable={provider.unavailable}
    >
      {children}
    </WeatherProvider>
  );
}

function renderExperience(
  props: ProviderProps = {},
  options: { withBackdrop?: boolean } = {},
) {
  const withBackdrop = options.withBackdrop ?? false;
  return render(
    <Tree provider={props}>
      <WeatherExperience initialHome={props.initialHome} />
      {withBackdrop ? <WeatherBackdrop /> : null}
    </Tree>,
  );
}

function markupOf(node: React.ReactElement) {
  const markup = renderToStaticMarkup(node);
  const doc = new DOMParser().parseFromString(markup, "text/html");
  return { markup, doc };
}

function geolocation(
  getCurrentPosition: (
    success: (position: {
      coords: { latitude: number; longitude: number };
    }) => void,
    error: (error: { code: number; message: string }) => void,
    options?: PositionOptions,
  ) => void,
) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  reducedMotion.value = false;
  bootstrapState.value = bootstrapState.defaultValue;
  apiSend.mockReset();
  apiGet.mockReset();
  apiGet.mockResolvedValue(homeWeather());
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "geolocation");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("WeatherExperience 服务端输出", () => {
  it("卡片输出中文天气、站点时间与来源且两次渲染一致；装饰场景只在背景层", () => {
    const renderAll = () =>
      renderToStaticMarkup(
        <Tree provider={{ initialWeather: weather() }}>
          <WeatherExperience />
          <WeatherBackdrop />
        </Tree>,
      );
    const first = renderAll();
    const second = renderAll();

    expect(first).toBe(second);
    expect(first).toContain("上海");
    expect(first).toContain("小雨");
    const text = first.replace(/<[^>]+>/g, "");
    expect(text).toContain("9°");
    expect(text).toContain("更新于 07:20");
    expect(first).toContain("Weather data by Open-Meteo.com");
    expect(first).toContain('data-js-only=""');
    expect(first).toContain('data-weather-scene="rain"');
    expect(first).toContain('aria-hidden="true"');
    expect(first).not.toContain("latitude");
    expect(first).not.toContain("longitude");

    const doc = new DOMParser().parseFromString(first, "text/html");
    expect(doc.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(
      doc.querySelector(".weather-scene")?.getAttribute("data-animated"),
    ).toBe("false");
    expect(doc.querySelector(".weather-scene-still")).not.toBeNull();
    expect(doc.querySelector(".weather-ground-impacts")).toBeNull();
    expect(doc.querySelector(".weather-rain-glass")).toBeNull();
    expect(
      doc.querySelector(".weather-backdrop .weather-rain-impact"),
    ).toBeNull();
    // SSR/无 JavaScript 不输出卡片雨壳或顶缘粒子（卡片雨仅水合后由客户端壳挂载）。
    expect(doc.querySelector(".weather-card-rain-shell")).toBeNull();
    expect(doc.querySelector(".weather-card-rain")).toBeNull();
    expect(doc.querySelectorAll(".weather-card-rain-impact")).toHaveLength(0);
    expect(doc.querySelector(".weather-stage .weather-scene")).toBeNull();
    expect(doc.querySelector(".weather-stage [data-weather-scene]")).toBeNull();
    expect(doc.querySelectorAll(".weather-backdrop")).toHaveLength(1);
    expect(
      doc
        .querySelector(".weather-backdrop")
        ?.querySelectorAll(".weather-scene"),
    ).toHaveLength(1);

    const cardOnly = renderToStaticMarkup(
      <Tree provider={{ initialWeather: weather() }}>
        <WeatherExperience />
      </Tree>,
    );
    expect(cardOnly).toContain("小雨");
    expect(cardOnly).not.toContain("data-weather-scene");
    expect(cardOnly).not.toContain("weather-scene");
  });

  it("卡片图标、文字和温度有固定尺寸的微过渡容器", () => {
    const markup = renderToStaticMarkup(
      <Tree provider={{ initialWeather: weather() }}>
        <WeatherExperience />
      </Tree>,
    );

    expect(markup).toContain("weather-card-icon-frame");
    expect(markup).toContain("weather-card-copy-frame");
    expect(markup).toContain("weather-temperature-value");
  });

  it.each([
    ["clear", true],
    ["clear", false],
    ["cloudy", true],
    ["fog", true],
    ["rain", true],
    ["snow", false],
    ["thunderstorm", true],
    ["unknown", true],
  ])(
    "背景天气场景 %s / 白天=%s 都有稳定标记，卡片内无局部场景",
    (condition, isDay) => {
      const { doc } = markupOf(
        <Tree provider={{ initialWeather: weather({ condition, isDay }) }}>
          <WeatherExperience />
          <WeatherBackdrop />
        </Tree>,
      );
      const scene = doc.querySelector(".weather-scene");
      expect(scene).not.toBeNull();
      expect(scene?.getAttribute("data-weather-scene")).toBe(condition);
      expect(scene?.getAttribute("data-day")).toBe(String(isDay));
      expect(scene?.closest(".weather-backdrop")).not.toBeNull();
      expect(doc.querySelector(".weather-stage .weather-scene")).toBeNull();
    },
  );

  it("未配置时不留空壳，provider 失败时有静态降级", () => {
    expect(
      renderToStaticMarkup(
        <Tree provider={{ initialWeather: null }}>
          <WeatherExperience />
        </Tree>,
      ),
    ).toBe("");

    const { markup, doc } = markupOf(
      <Tree provider={{ initialWeather: null, unavailable: true }}>
        <WeatherExperience />
        <WeatherBackdrop />
      </Tree>,
    );
    expect(markup).toContain("天气暂时不可用");
    expect(markup).not.toContain("data-weather-scene");
    expect(doc.querySelectorAll(".weather-scene")).toHaveLength(0);
  });

  it("附近天气关闭时不显示按钮或启用 JavaScript 的定位提示", () => {
    const markup = renderToStaticMarkup(
      <Tree provider={{ initialWeather: weather({ nearbyEnabled: false }) }}>
        <WeatherExperience />
      </Tree>,
    );

    expect(markup).not.toContain("使用附近天气");
    expect(markup).not.toContain("启用 JavaScript 后可主动授权");
  });

  it("SSR 无卡片雨且输出确定；客户端雨天卡片内由壳承载顶缘雨点撞击且不改变原有内容与链接", () => {
    const renderCard = () =>
      renderToStaticMarkup(
        <Tree provider={{ initialWeather: weather() }}>
          <WeatherExperience />
        </Tree>,
      );
    const first = renderCard();
    expect(first).toBe(renderCard());

    const ssrDoc = new DOMParser().parseFromString(first, "text/html");
    expect(ssrDoc.querySelector(".weather-card")).not.toBeNull();
    expect(ssrDoc.querySelector(".weather-card-rain-shell")).toBeNull();
    expect(ssrDoc.querySelector(".weather-card-rain")).toBeNull();

    const { container } = renderExperience({
      initialWeather: weather({
        intensity: 2,
        isDay: false,
        animationIntensity: "standard",
      }),
    });
    const card = screen.getByRole("region", { name: "当前天气" });
    expect(card.className).toBe("weather-card");

    const shells = card.querySelectorAll<HTMLElement>(
      ".weather-card-rain-shell",
    );
    expect(shells).toHaveLength(1);
    const shell = shells[0]!;
    expect(shell.parentElement).toBe(card);
    expect(card.lastElementChild).toBe(shell);
    expect(shell.getAttribute("aria-hidden")).toBe("true");
    expect(shell).toHaveAttribute("data-weather-force", "2");
    expect(shell).toHaveAttribute("data-day", "false");
    expect(shell).toHaveAttribute("data-intensity", "standard");
    expect(shell).toHaveAttribute("data-animated", "true");
    expect(shell).toHaveAttribute("data-paused", "false");

    const rains = shell.querySelectorAll(".weather-card-rain");
    expect(rains).toHaveLength(1);
    const rain = rains[0]!;
    expect(rain.parentElement).toBe(shell);
    expect(rain.getAttribute("aria-hidden")).toBe("true");
    expect(rain.textContent).toBe("");
    expect(rain.querySelectorAll(".weather-card-rain-wetness")).toHaveLength(1);
    expect(rain.querySelectorAll(".weather-card-rain-striker")).toHaveLength(6);
    expect(rain.querySelectorAll(".weather-card-rain-impact")).toHaveLength(6);
    expect(rain.querySelectorAll(".weather-card-rain-runoff")).toHaveLength(2);

    // 卡片内依然只有天气自身的一个场景外装饰壳，不引入局部场景。
    expect(card.querySelector(".weather-scene")).toBeNull();
    expect(card.querySelector(".weather-particle")).toBeNull();
    expect(card.textContent).toContain("上海");
    expect(card.textContent).toContain("小雨");
    expect(card.querySelector("a.weather-source")?.textContent).toBe(
      "Weather data by Open-Meteo.com",
    );
    expect(
      card.querySelector('a[href="https://open-meteo.com/"]'),
    ).not.toBeNull();
    expect(container.querySelectorAll(".weather-card-rain-shell")).toHaveLength(
      1,
    );
  });

  it("客户端雨天正常态含壳与顶缘雨点撞击；非雨/ambient关闭/reduce 及空态不含壳与装饰", () => {
    const normal = renderExperience({ initialWeather: weather() });
    const card = screen.getByRole("region", { name: "当前天气" });
    expect(card).toHaveClass("weather-card");
    expect(card.querySelectorAll(".weather-card-rain-shell")).toHaveLength(1);
    expect(card.querySelectorAll(".weather-card-rain")).toHaveLength(1);
    expect(card.querySelectorAll(".weather-card-rain-impact")).toHaveLength(6);
    normal.unmount();

    for (const w of [
      weather({ condition: "snow", conditionText: "中雪" }),
      weather({ condition: "rain", ambientEnabled: false }),
    ]) {
      const off = renderExperience({ initialWeather: w });
      expect(
        off.container.querySelector(".weather-card-rain-shell"),
      ).toBeNull();
      expect(off.container.querySelector(".weather-card-rain")).toBeNull();
      off.unmount();
    }

    reducedMotion.value = true;
    const reduceView = renderExperience({ initialWeather: weather() });
    expect(
      reduceView.container.querySelector(".weather-card-rain-shell"),
    ).toBeNull();
    expect(reduceView.container.querySelector(".weather-card-rain")).toBeNull();
    reduceView.unmount();
    reducedMotion.value = false;

    const empty = renderExperience({
      initialWeather: null,
      unavailable: true,
    });
    const emptyCard = screen.getByRole("region", { name: "当前天气" });
    expect(emptyCard).toHaveClass("weather-card-empty");
    expect(emptyCard).toHaveTextContent("天气暂时不可用");
    expect(emptyCard.querySelector(".weather-card-rain-shell")).toBeNull();
    expect(emptyCard.querySelector(".weather-card-rain")).toBeNull();
    expect(
      empty.container.querySelector(".weather-card-rain-shell"),
    ).toBeNull();
    expect(empty.container.querySelector(".weather-card-rain")).toBeNull();
    expect(empty.container.querySelector(".weather-scene")).toBeNull();
    empty.unmount();

    const ssrEmpty = renderToStaticMarkup(
      <Tree provider={{ initialWeather: null, unavailable: true }}>
        <WeatherExperience />
      </Tree>,
    );
    expect(ssrEmpty).toContain("weather-card-empty");
    expect(ssrEmpty).not.toContain("weather-card-rain");
  });

  it("减少动态效果时保留背景场景语义但不渲染循环粒子，卡片仍正常显示", async () => {
    reducedMotion.value = true;
    renderExperience(
      { initialWeather: weather({ condition: "snow", conditionText: "中雪" }) },
      { withBackdrop: true },
    );

    await waitFor(() =>
      expect(document.querySelector(".weather-scene")).toHaveAttribute(
        "data-reduced-motion",
        "true",
      ),
    );
    expect(document.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(document.querySelector(".weather-particle")).toBeNull();
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "中雪",
    );
  });
});

describe("WeatherExperience 附近定位", () => {
  it("只在点击后定位，浏览器先粗化坐标再发给本站", async () => {
    const user = userEvent.setup();
    let options: PositionOptions | undefined;
    geolocation((success, _error, given) => {
      options = given;
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } });
    });
    apiSend.mockResolvedValue(
      weather({
        locationLabel: "附近",
        temperatureC: 20,
        conditionText: "多云",
        condition: "cloudy",
      }),
    );
    renderExperience({ initialWeather: weather() }, { withBackdrop: true });

    expect(apiSend).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "使用附近天气" }));

    expect(options).toEqual({
      enableHighAccuracy: false,
      timeout: 8000,
      maximumAge: 900000,
    });
    expect(apiSend).toHaveBeenCalledWith(
      "/api/v1/weather/nearby",
      { latitude: 31.2, longitude: 121.5 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    const card = screen.getByRole("region", { name: "当前天气" });
    await waitFor(() => expect(card).toHaveTextContent("附近"));
    expect(card.querySelector(".weather-card-place")).toHaveTextContent("多云");
    expect(card.querySelector(".weather-temperature-value")).toHaveTextContent(
      "20°",
    );
    expect(screen.queryByText("31.230416")).not.toBeInTheDocument();
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
  });

  it("拒绝定位保留默认天气，也不发附近请求", async () => {
    const user = userEvent.setup();
    geolocation((_success, error) => error({ code: 1, message: "denied" }));
    renderExperience({ initialWeather: weather() }, { withBackdrop: true });

    await user.click(screen.getByRole("button", { name: "使用附近天气" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "没有获得定位权限，继续显示当前城市。",
    );
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "上海",
    );
    expect(apiSend).not.toHaveBeenCalled();
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
  });

  it("附近请求失败保留原天气并恢复按钮", async () => {
    const user = userEvent.setup();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockRejectedValue(new Error("offline"));
    renderExperience({ initialWeather: weather() });

    const button = screen.getByRole("button", { name: "使用附近天气" });
    await user.click(button);

    expect(await screen.findByRole("status")).toHaveTextContent(
      "附近天气暂时不可用，继续显示当前城市。",
    );
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "上海",
    );
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent("使用附近天气");
  });

  it("管理员关闭附近天气后，先进入 nearby 再遇 404 会回退默认城市卡片与背景场景", async () => {
    const user = userEvent.setup();
    const defaultWeather = weather({
      locationLabel: "上海",
      temperatureC: 8.5,
      condition: "rain",
      conditionText: "小雨",
    });
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend
      .mockResolvedValueOnce(
        weather({
          locationLabel: "附近",
          temperatureC: 20,
          condition: "clear",
          conditionText: "晴",
        }),
      )
      .mockRejectedValueOnce(new ApiError(404, "附近天气当前未开启。"));
    renderExperience(
      { initialWeather: defaultWeather },
      { withBackdrop: true },
    );

    await user.click(screen.getByRole("button", { name: "使用附近天气" }));

    const card = screen.getByRole("region", { name: "当前天气" });
    await waitFor(() =>
      expect(card.querySelector(".weather-card-place")).toHaveTextContent(
        "附近",
      ),
    );
    const backdrop = document.querySelector(".weather-backdrop");
    expect(backdrop).toHaveAttribute("data-weather-source", "nearby");
    expect(document.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "clear",
    );
    expect(
      screen.getByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeInTheDocument();

    // 已真实进入 nearby：再次请求附近天气返回 404，只退出附近，不清空默认卡片与场景。
    await user.click(screen.getByRole("button", { name: "使用附近天气" }));

    await waitFor(() =>
      expect(card.querySelector(".weather-card-place")).toHaveTextContent(
        "上海",
      ),
    );
    expect(screen.getByRole("region", { name: "当前天气" })).toBe(card);
    expect(card).toHaveTextContent("小雨");
    expect(card).toHaveTextContent("9°");
    expect(backdrop).toHaveAttribute("data-weather-source", "default");
    expect(document.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "rain",
    );
    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "使用附近天气" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "附近天气当前未开启，已返回默认城市。",
    );
  });

  it("较慢的自动刷新不能覆盖用户刚选择的附近天气", async () => {
    const user = userEvent.setup();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    let finishRefresh: ((value: HomeWeatherData) => void) | undefined;
    apiGet.mockReturnValue(
      new Promise<HomeWeatherData>((resolve) => {
        finishRefresh = resolve;
      }),
    );
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(
      weather({ locationLabel: "附近", temperatureC: 20 }),
    );
    renderExperience({ initialWeather: weather() }, { withBackdrop: true });

    now = 15 * 60 * 1000;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() =>
      expect(apiGet).toHaveBeenCalledWith(
        "/api/v1/weather",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "使用附近天气" }));
    const card = screen.getByRole("region", { name: "当前天气" });
    await waitFor(() => expect(card).toHaveTextContent("附近"));

    await act(async () => {
      finishRefresh?.(
        homeWeather(
          weather({ locationLabel: "旧默认城市", temperatureC: -10 }),
        ),
      );
      await Promise.resolve();
    });

    expect(card).toHaveTextContent("附近");
    expect(screen.queryByText("旧默认城市")).not.toBeInTheDocument();
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
  });

  it("取整后相同的温度刷新不会重建温度节点", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    apiGet.mockResolvedValue(homeWeather(weather({ temperatureC: 8.2 })));
    renderExperience({ initialWeather: weather({ temperatureC: 8.1 }) });
    const before = document.querySelector(".weather-temperature-value");
    expect(before).toHaveTextContent("8°");

    now = 15 * 60 * 1000;
    await act(async () => {
      fireEvent(document, new Event("visibilitychange"));
      await new Promise((resolve) => setTimeout(resolve, 450));
    });

    expect(apiGet).toHaveBeenCalled();
    expect(document.querySelector(".weather-temperature-value")).toBe(before);
    expect(before).toHaveTextContent("8°");
  });

  it("Provider 与固定 Backdrop（scene/ground/glass）不创建 IO；卡片雨壳按可见性创建且只观察壳自身，卡片内也不放场景", () => {
    const observed: Element[] = [];
    const disconnect = vi.fn();
    const Ctor = vi.fn(function () {
      return {
        observe: vi.fn((el: Element) => observed.push(el)),
        unobserve: vi.fn(),
        disconnect,
      };
    });
    vi.stubGlobal("IntersectionObserver", Ctor);

    // 1) 只有 Provider + 固定 Backdrop（无卡片壳）时，雨天也不创建任何 IO。
    const backdropOnly = render(
      <WeatherProvider initialWeather={weather()}>
        <WeatherBackdrop />
      </WeatherProvider>,
    );
    expect(
      backdropOnly.container.querySelector(".weather-backdrop"),
    ).not.toBeNull();
    expect(
      backdropOnly.container.querySelector(".weather-scene"),
    ).not.toBeNull();
    expect(
      backdropOnly.container.querySelector(".weather-ground-impacts"),
    ).not.toBeNull();
    expect(Ctor).not.toHaveBeenCalled();
    backdropOnly.unmount();

    // 2) 非雨卡片即使挂载 WeatherExperience 也不创建 IO。
    const snowView = render(
      <WeatherProvider initialWeather={weather({ condition: "snow" })}>
        <WeatherExperience />
      </WeatherProvider>,
    );
    expect(
      snowView.container.querySelector(".weather-card-rain-shell"),
    ).toBeNull();
    expect(Ctor).not.toHaveBeenCalled();
    snowView.unmount();

    // 3) 雨天挂载卡片壳：只为壳创建 IO，observe 目标只有 .weather-card-rain-shell。
    const { container } = render(
      <WeatherProvider initialWeather={weather()}>
        <WeatherExperience />
        <WeatherBackdrop />
      </WeatherProvider>,
    );

    expect(container.querySelector(".weather-stage")).not.toBeNull();
    expect(container.querySelector(".weather-card")).not.toBeNull();
    expect(container.querySelector(".weather-scene")).not.toBeNull();
    expect(container.querySelector(".weather-stage .weather-scene")).toBeNull();
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(Ctor).toHaveBeenCalledTimes(1);
    expect(observed).toHaveLength(1);
    const shell = container.querySelector(".weather-card-rain-shell")!;
    expect(observed[0]).toBe(shell);
    expect(shell.closest(".weather-card")).not.toBeNull();
    expect(shell.querySelector(".weather-card-rain")).not.toBeNull();
    expect(apiGet).not.toHaveBeenCalled();
  });

  it("默认天气被管理员关闭并返回 204 时清除旧天气与背景场景", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    apiGet.mockResolvedValue(undefined);
    renderExperience({ initialWeather: weather() }, { withBackdrop: true });
    expect(document.querySelector(".weather-scene")).not.toBeNull();

    now = 15 * 60 * 1000;
    act(() => fireEvent(document, new Event("visibilitychange")));

    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: "当前天气" }),
      ).not.toBeInTheDocument(),
    );
    expect(document.querySelector(".weather-scene")).toBeNull();
  });

  it("页面转入后台时暂停背景环境动画", () => {
    renderExperience({ initialWeather: weather() }, { withBackdrop: true });
    const scene = document.querySelector(".weather-scene");
    expect(scene).toHaveAttribute("data-paused", "false");

    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => document.dispatchEvent(new Event("visibilitychange")));

    expect(scene).toHaveAttribute("data-paused", "true");
  });
});

describe("WeatherExperience 双城", () => {
  const boy = weather({ locationLabel: "上海", conditionText: "小雨" });
  const girl = weather({
    locationLabel: "哈尔滨",
    temperatureC: -8,
    condition: "snow",
    conditionText: "中雪",
    isDay: false,
  });

  function renderDual(
    props: Partial<{
      initialSlot: "boy" | "girl";
      personalMode: boolean;
      home: HomeWeatherData;
    }> = {},
    options: { withBackdrop?: boolean } = {},
  ) {
    const home = props.home ?? homeWeather(boy, girl);
    bootstrapState.value = bootstrapWith({
      personalMode: props.personalMode ?? false,
      role: props.personalMode ? undefined : props.initialSlot,
    });
    return renderExperience(
      { initialWeather: home.boy ?? home.girl ?? null, initialHome: home },
      options,
    );
  }

  function cityButton(city: string) {
    const group = screen.getByRole("group", { name: "切换城市天气" });
    return within(group).getByRole("button", { name: new RegExp(city) });
  }

  it("匿名先显示男生城市，切换女生城市只更新卡片与唯一背景场景，不重新请求", async () => {
    const { container } = renderDual({}, { withBackdrop: true });
    const card = screen.getByRole("region", { name: "当前天气" });
    expect(card).toHaveTextContent("上海");
    expect(card).toHaveTextContent("小雨");

    const girlButton = cityButton("哈尔滨");
    expect(girlButton).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(girlButton);

    expect(card).toHaveTextContent("哈尔滨");
    await waitFor(() => expect(card).toHaveTextContent("中雪"));
    expect(girlButton).toHaveAttribute("aria-pressed", "true");
    expect(cityButton("上海")).toHaveAttribute("aria-pressed", "false");
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelector(".weather-stage .weather-scene")).toBeNull();
    expect(
      container.querySelector(".weather-backdrop .weather-scene"),
    ).toHaveAttribute("data-weather-scene", "snow");
    expect(apiGet).not.toHaveBeenCalled();
  });

  it("登录的女生先看到自己的城市；个人模式不出现双城切换", () => {
    const dual = renderDual({ initialSlot: "girl" });
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "哈尔滨",
    );
    dual.unmount();

    const personal = renderDual({ personalMode: true });
    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "上海",
    );
    personal.unmount();

    // 即使旧数据只有 girl 槽位，个人模式也会落到唯一有天气的一侧。
    renderDual({
      personalMode: true,
      home: { ...homeWeather(null, girl), girlCity: "哈尔滨" },
    });
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "哈尔滨",
    );
  });

  it("一座城市不可用时可以切换，返回后另一城的数据仍在", async () => {
    renderDual(
      { home: { ...homeWeather(boy, null), girlCity: "哈尔滨" } },
      { withBackdrop: true },
    );

    await userEvent.click(cityButton("哈尔滨"));
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "哈尔滨天气暂时不可用",
    );
    expect(document.querySelector(".weather-scene")).toBeNull();

    await userEvent.click(cityButton("上海"));
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "小雨",
    );
    expect(document.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(document.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "rain",
    );
  });

  it("附近天气覆盖当前选择，点击另一城直接返回该城", async () => {
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));
    renderDual({}, { withBackdrop: true });

    await userEvent.click(screen.getByRole("button", { name: "使用附近天气" }));
    await waitFor(() =>
      expect(
        screen
          .getByRole("region", { name: "当前天气" })
          .querySelector(".weather-card-place"),
      ).toHaveTextContent("附近"),
    );
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "nearby",
    );
    await userEvent.click(cityButton("哈尔滨"));

    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: "当前天气" }),
      ).toHaveTextContent("中雪"),
    );
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    expect(apiSend).toHaveBeenCalledTimes(1);
  });

  it("无 JavaScript 的服务端输出保留两城静态摘要，不输出场景", () => {
    bootstrapState.value = bootstrapWith({});
    const { markup, doc } = markupOf(
      <Tree provider={{ initialHome: homeWeather(boy, girl) }}>
        <WeatherExperience initialHome={homeWeather(boy, girl)} />
        <WeatherBackdrop />
      </Tree>,
    );

    expect(markup).toContain("weather-static-pair");
    expect(doc.querySelector(".weather-static-pair")).not.toBeNull();
    const summary = doc.querySelector(".weather-static-pair");
    expect(summary?.textContent).toContain("上海");
    expect(summary?.textContent).toContain("哈尔滨");
    expect(summary?.textContent).toContain("小雨");
    expect(summary?.textContent).toContain("中雪");
    expect(summary?.textContent).toContain("男生");
    expect(summary?.textContent).toContain("女生");
    // 静态摘要只存在于 noscript 内。
    expect(markup).toContain('<noscript><div class="weather-static-pair">');
  });

  it("较慢的旧刷新不能覆盖刚切换的城市", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    let finish!: (value: HomeWeatherData) => void;
    apiGet.mockReturnValue(
      new Promise<HomeWeatherData>((resolve) => (finish = resolve)),
    );
    renderDual();

    now = 15 * 60 * 1000;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    await userEvent.click(cityButton("哈尔滨"));
    await act(async () => {
      finish(
        homeWeather(
          weather({ locationLabel: "旧南方" }),
          weather({ locationLabel: "旧北方" }),
        ),
      );
      await Promise.resolve();
    });

    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "哈尔滨",
    );
    expect(screen.queryByText("旧北方")).toBeNull();
  });

  it("只有旧 initialWeather 时保持单城无切换器，定时 refresh 拿到聚合数据后才恢复双城切换器", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    bootstrapState.value = bootstrapWith({});
    apiGet.mockResolvedValueOnce(homeWeather(boy, girl));

    renderExperience({ initialWeather: boy });

    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "上海",
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("group", { name: "切换城市天气" }),
    ).toBeInTheDocument();
    expect(cityButton("上海")).toHaveAttribute("aria-pressed", "true");
    expect(cityButton("哈尔滨")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "上海",
    );
  });

  it("默认刷新后当前 boy 变 null 而 girl 可用时，卡片、切换器与背景一起回退到 girl", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { container } = renderDual({}, { withBackdrop: true });
    const card = screen.getByRole("region", { name: "当前天气" });
    expect(card).toHaveTextContent("上海");

    apiGet.mockResolvedValueOnce({
      ...homeWeather(null, girl),
      boyCity: "上海",
      girlCity: "哈尔滨",
    });
    now = 15 * 60 * 1000;
    act(() => fireEvent(document, new Event("visibilitychange")));

    await waitFor(() => expect(card).toHaveTextContent("哈尔滨"));
    expect(card).toHaveTextContent("中雪");
    expect(cityButton("哈尔滨")).toHaveAttribute("aria-pressed", "true");
    expect(cityButton("上海")).toHaveAttribute("aria-pressed", "false");
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "snow",
    );
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
  });
});

describe("WeatherExperience 观景窗与交互一致性", () => {
  const boy = weather({
    locationLabel: "上海",
    temperatureC: 8.5,
    apparentTemperatureC: 6.2,
    humidityPercent: 72,
    windSpeedKph: 12.4,
    condition: "rain",
    conditionText: "小雨",
  });
  const girl = weather({
    locationLabel: "哈尔滨",
    temperatureC: -8,
    apparentTemperatureC: -12.4,
    humidityPercent: 41,
    windSpeedKph: 21.2,
    condition: "snow",
    conditionText: "中雪",
    isDay: false,
  });

  function renderPair(
    home: HomeWeatherData = homeWeather(boy, girl),
    props: { reduced?: boolean } = {},
  ) {
    if (props.reduced !== undefined) reducedMotion.value = props.reduced;
    bootstrapState.value = bootstrapWith({});
    return render(
      <WeatherProvider initialHome={home}>
        <WeatherBackdrop />
        <WeatherExperience initialHome={home} />
      </WeatherProvider>,
    );
  }

  it("SSR 的正常态与降级空态都包在 weather-stage 中，未配置仍不输出空壳，卡片不含场景", () => {
    bootstrapState.value = bootstrapWith({});
    const normal = renderToStaticMarkup(
      <WeatherProvider initialWeather={boy}>
        <WeatherExperience />
      </WeatherProvider>,
    );
    expect(normal).toContain('class="weather-stage"');
    expect(normal).toContain("weather-card-group");
    expect(normal).not.toMatch(/weather-card-group[^>]*opacity:0/);
    expect(normal).not.toContain("weather-scene");

    const empty = renderToStaticMarkup(
      <WeatherProvider initialWeather={null} unavailable>
        <WeatherExperience />
      </WeatherProvider>,
    );
    expect(empty).toContain('class="weather-stage"');
    expect(empty).toContain("weather-card-empty");
    expect(empty).not.toContain("data-weather-scene");
    expect(empty.indexOf("weather-stage")).toBeLessThan(
      empty.indexOf("weather-card"),
    );

    expect(
      renderToStaticMarkup(
        <WeatherProvider initialWeather={null}>
          <WeatherExperience />
        </WeatherProvider>,
      ),
    ).toBe("");
  });

  it("切城时地点、天气、温度与详情在同一渲染批次替换，卡片与按钮/链接/舞台/背景不重建", async () => {
    const user = userEvent.setup();
    const { container } = renderPair();

    const stage = container.querySelector<HTMLElement>(".weather-stage");
    const backdrop = container.querySelector<HTMLElement>(".weather-backdrop");
    const card = screen.getByRole("region", { name: "当前天气" });
    const scene = container.querySelector<HTMLElement>(".weather-scene");
    const link = screen.getByRole("link", {
      name: "Weather data by Open-Meteo.com",
    });
    const nearbyButton = screen.getByRole("button", { name: "使用附近天气" });
    const group = screen.getByRole("group", { name: "切换城市天气" });
    const boyButton = within(group).getByRole("button", { name: /上海/ });
    const girlButton = within(group).getByRole("button", { name: /哈尔滨/ });

    expect(stage).not.toBeNull();
    expect(backdrop).not.toBeNull();
    expect(stage).toContainElement(card);
    expect(stage).not.toContainElement(scene);
    expect(backdrop).toContainElement(scene);
    expect(stage).toContainElement(boyButton);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);

    await user.click(girlButton);

    // 不使用 waitFor：同一提交里不能出现“新地点 + 旧温度/天气”的中间态。
    expect(screen.getByRole("region", { name: "当前天气" })).toBe(card);
    expect(card).toHaveTextContent("哈尔滨");
    expect(card).toHaveTextContent("中雪");
    expect(card).toHaveTextContent("体感 -12°");
    expect(card).toHaveTextContent("湿度 41%");
    expect(card).toHaveTextContent("风 21 km/h");
    expect(card.querySelector(".weather-temperature-value")).toHaveTextContent(
      "-8°",
    );
    expect(card).not.toHaveTextContent("上海");
    expect(card).not.toHaveTextContent("小雨");
    // 背景场景同步切到雪天，仍是同一个场景节点且全站唯一。
    expect(container.querySelector(".weather-scene")).toBe(scene);
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "snow",
    );
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(stage?.querySelector(".weather-scene")).toBeNull();
    expect(container.querySelectorAll(".weather-card")).toHaveLength(1);

    // 常驻节点不重建；按钮与来源链接都留在成组过渡容器之外。
    expect(container.querySelector(".weather-stage")).toBe(stage);
    expect(container.querySelector(".weather-backdrop")).toBe(backdrop);
    expect(
      screen.getByRole("link", { name: "Weather data by Open-Meteo.com" }),
    ).toBe(link);
    expect(screen.getByRole("button", { name: "使用附近天气" })).toBe(
      nearbyButton,
    );
    expect(
      within(screen.getByRole("group", { name: "切换城市天气" })).getByRole(
        "button",
        {
          name: /上海/,
        },
      ),
    ).toBe(boyButton);
    expect(
      within(screen.getByRole("group", { name: "切换城市天气" })).getByRole(
        "button",
        {
          name: /哈尔滨/,
        },
      ),
    ).toBe(girlButton);
    expect(girlButton).toHaveAttribute("aria-pressed", "true");
    expect(boyButton).toHaveAttribute("aria-pressed", "false");
  });

  it("减少动态效果时切城直接静态替换，不播放位移或淡入", async () => {
    const user = userEvent.setup();
    const { container } = renderPair(homeWeather(boy, girl), { reduced: true });
    await waitFor(() =>
      expect(container.querySelector(".weather-scene")).toHaveAttribute(
        "data-reduced-motion",
        "true",
      ),
    );

    const group = container.querySelector(".weather-card-group");
    await user.click(
      within(screen.getByRole("group", { name: "切换城市天气" })).getByRole(
        "button",
        { name: /哈尔滨/ },
      ),
    );

    const nextGroup = container.querySelector(".weather-card-group");
    expect(nextGroup).toBe(group);
    expect(nextGroup?.getAttribute("style") ?? "").not.toContain("opacity");
    expect(nextGroup?.getAttribute("style") ?? "").not.toContain("transform");
    expect(nextGroup).toHaveTextContent("哈尔滨");
    expect(nextGroup).toHaveTextContent("中雪");
    expect(nextGroup).toHaveTextContent("-8°");
  });

  it("default 下重复点击当前城市跳过且不作废在途刷新；nearby 下同城市点击仍返回默认城市", async () => {
    const user = userEvent.setup();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const pending = deferred<HomeWeatherData>();
    let refreshSignal: AbortSignal | undefined;
    apiGet.mockImplementationOnce((_path, init) => {
      refreshSignal = init?.signal as AbortSignal;
      return pending.promise;
    });
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(
      weather({
        locationLabel: "附近",
        temperatureC: 20,
        condition: "cloudy",
        conditionText: "多云",
      }),
    );
    renderPair();

    now = 15 * 60 * 1000;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));

    const boyButton = screen.getByRole("button", { name: /上海/ });
    await user.click(boyButton);

    // 重复点击被跳过：旧刷新既没被取消，也仍能写回结果。
    expect(refreshSignal?.aborted).toBe(false);
    await act(async () => {
      pending.resolve(homeWeather(weather({ temperatureC: 10.2 }), girl));
      await Promise.resolve();
    });
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "10°",
    );

    const nearbyButton = screen.getByRole("button", { name: "使用附近天气" });
    await user.click(nearbyButton);
    const card = screen.getByRole("region", { name: "当前天气" });
    await waitFor(() =>
      expect(card.querySelector(".weather-card-place")).toHaveTextContent(
        "附近",
      ),
    );
    expect(screen.getByRole("button", { name: "使用附近天气" })).toBe(
      nearbyButton,
    );
    expect(screen.getByRole("button", { name: /上海/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // nearby 下 slot 仍是 boy，点击同一个 boy 按钮不能跳过，必须回到上海。
    await user.click(screen.getByRole("button", { name: /上海/ }));
    expect(card).toHaveTextContent("上海");
    expect(card).toHaveTextContent("小雨");
    expect(card).toHaveTextContent("10°");
    expect(card.querySelector(".weather-card-place")).not.toHaveTextContent(
      "附近",
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
  });

  it("个人模式不出现切换器或双人摘要，附近天气覆盖、粗化坐标与附近刷新仍正常，且能退出附近", async () => {
    const user = userEvent.setup();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend
      .mockResolvedValueOnce(
        weather({
          locationLabel: "附近",
          temperatureC: 19,
          conditionText: "晴",
        }),
      )
      .mockResolvedValueOnce(
        weather({
          locationLabel: "附近",
          temperatureC: 22,
          conditionText: "晴",
        }),
      );
    bootstrapState.value = bootstrapWith({ personalMode: true });
    const home = homeWeather(boy, girl);
    const { container } = render(
      <WeatherProvider initialWeather={boy} initialHome={home}>
        <WeatherBackdrop />
        <WeatherExperience initialHome={home} />
      </WeatherProvider>,
    );

    const stage = container.querySelector(".weather-stage");
    expect(stage).not.toBeNull();
    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();
    expect(container.querySelectorAll(".weather-card")).toHaveLength(1);
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "上海",
    );

    await user.click(screen.getByRole("button", { name: "使用附近天气" }));
    const card = screen.getByRole("region", { name: "当前天气" });
    await waitFor(() =>
      expect(card.querySelector(".weather-card-place")).toHaveTextContent(
        "附近",
      ),
    );
    expect(apiSend).toHaveBeenNthCalledWith(
      1,
      "/api/v1/weather/nearby",
      { latitude: 31.2, longitude: 121.5 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();

    // 附近模式下回前台自动刷新继续请求 nearby 坐标网格，不请求聚合天气也不出现切换器。
    now = 15 * 60 * 1000;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() => expect(card).toHaveTextContent("22°"));
    expect(apiSend).toHaveBeenNthCalledWith(
      2,
      "/api/v1/weather/nearby",
      { latitude: 31.2, longitude: 121.5 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(apiGet).not.toHaveBeenCalled();
    expect(
      stage?.contains(screen.getByRole("region", { name: "当前天气" })),
    ).toBe(true);

    // 个人模式没有切城按钮，附近返回入口同样可以退出附近天气。
    const exit = screen.getByRole("button", { name: "附近天气 · 返回城市" });
    await user.click(exit);
    expect(
      await screen.findByRole("region", { name: "当前天气" }),
    ).toHaveTextContent("上海");
    expect(card.querySelector(".weather-card-place")).not.toHaveTextContent(
      "附近",
    );
    expect(
      screen.queryByRole("button", { name: "附近天气 · 返回城市" }),
    ).toBeNull();
    expect(document.querySelector(".weather-backdrop")).toHaveAttribute(
      "data-weather-source",
      "default",
    );
    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();
  });
});

describe("WeatherExperience 暂停同步与 unavailable 恢复", () => {
  const REFRESH_MS = 15 * 60 * 1000;

  it("后台暂停与回前台恢复同步到背景场景，不中断在途刷新请求", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const pending = deferred<HomeWeatherData>();
    let signal: AbortSignal | undefined;
    apiGet.mockImplementationOnce((_path, init) => {
      signal = init?.signal as AbortSignal;
      return pending.promise;
    });
    const { container } = renderExperience(
      { initialWeather: weather() },
      { withBackdrop: true },
    );

    const scene = container.querySelector(".weather-scene");
    expect(scene).not.toBeNull();
    expect(container.querySelector(".weather-stage .weather-scene")).toBeNull();
    expect(scene).toHaveAttribute("data-paused", "false");

    const hiddenSpy = vi
      .spyOn(document, "hidden", "get")
      .mockReturnValue(false);

    // 未达到刷新间隔的后台/前台切换只改变 paused，不触发请求。
    hiddenSpy.mockReturnValue(true);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(scene).toHaveAttribute("data-paused", "true");

    hiddenSpy.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(scene).toHaveAttribute("data-paused", "false");
    expect(apiGet).not.toHaveBeenCalled();

    // 超过刷新间隔后回前台触发刷新；刷新在途时再切后台暂停不会 abort 该请求。
    now = REFRESH_MS;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    expect(signal?.aborted).toBe(false);

    hiddenSpy.mockReturnValue(true);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(scene).toHaveAttribute("data-paused", "true");
    expect(signal?.aborted).toBe(false);

    await act(async () => {
      pending.resolve(homeWeather(weather({ temperatureC: 21.2 })));
      await Promise.resolve();
    });
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "21°",
    );
    expect(signal?.aborted).toBe(false);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);

    hiddenSpy.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(scene).toHaveAttribute("data-paused", "false");
  });

  it("空态切换与恢复期间舞台常驻；后台暂停不取消在途请求，卸载时才取消", async () => {
    const user = userEvent.setup();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const recovery = deferred<HomeWeatherData>();
    let recoverySignal: AbortSignal | undefined;
    apiGet.mockImplementationOnce((_path, init) => {
      recoverySignal = init?.signal as AbortSignal;
      return recovery.promise;
    });
    const home = {
      ...homeWeather(
        weather({ locationLabel: "上海", conditionText: "小雨" }),
        null,
      ),
      girlCity: "哈尔滨",
    };
    const { container, unmount } = render(
      <WeatherProvider initialHome={home}>
        <WeatherBackdrop />
        <WeatherExperience initialHome={home} />
      </WeatherProvider>,
    );

    const stage = container.querySelector(".weather-stage");
    const card = screen.getByRole("region", { name: "当前天气" });
    const firstScene = container.querySelector(".weather-scene");
    expect(firstScene).not.toBeNull();
    expect(stage?.querySelector(".weather-scene")).toBeNull();
    expect(card).toBeInTheDocument();

    // 有天气 -> 该城不可用空态：卡片内始终没有场景，背景场景随空态移除，舞台不变。
    await user.click(
      within(screen.getByRole("group", { name: "切换城市天气" })).getByRole(
        "button",
        { name: /哈尔滨/ },
      ),
    );
    expect(container.querySelector(".weather-scene")).toBeNull();
    expect(container.querySelector(".weather-stage")).toBe(stage);
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "哈尔滨天气暂时不可用",
    );

    // 空态下发起自动恢复请求（仍在途时切后台暂停不会 abort）。
    now = REFRESH_MS;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    expect(recoverySignal?.aborted).toBe(false);

    const hiddenSpy = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(container.querySelector(".weather-scene")).toBeNull();
    expect(recoverySignal?.aborted).toBe(false);

    await act(async () => {
      recovery.resolve(
        homeWeather(
          weather({ locationLabel: "上海", conditionText: "小雨" }),
          weather({
            locationLabel: "哈尔滨",
            temperatureC: -6.2,
            condition: "snow",
            conditionText: "中雪",
          }),
        ),
      );
      await Promise.resolve();
    });

    // 恢复后：背景层重新渲染唯一的场景，卡片仍不内嵌场景，舞台节点不变。
    const newScene = container.querySelector(".weather-scene");
    expect(newScene).not.toBeNull();
    expect(newScene).not.toBe(firstScene);
    expect(newScene?.closest(".weather-backdrop")).not.toBeNull();
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelector(".weather-stage .weather-scene")).toBeNull();
    expect(recoverySignal?.aborted).toBe(false);
    expect(container.querySelector(".weather-stage")).toBe(stage);
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "哈尔滨",
    );
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "中雪",
    );

    // 另起一个仍在途的刷新：保持后台状态不 abort，真正卸载时才 abort。
    hiddenSpy.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    const inFlight = deferred<HomeWeatherData>();
    let inFlightSignal: AbortSignal | undefined;
    apiGet.mockImplementationOnce((_path, init) => {
      inFlightSignal = init?.signal as AbortSignal;
      return inFlight.promise;
    });
    now = REFRESH_MS * 2;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));

    hiddenSpy.mockReturnValue(true);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(newScene).toHaveAttribute("data-paused", "true");
    expect(inFlightSignal?.aborted).toBe(false);

    unmount();
    expect(inFlightSignal?.aborted).toBe(true);
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();
  });

  it("SSR unavailable 单城通过定时器恢复，收到 204 后清空并停止定时与前台重试", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    apiGet
      .mockResolvedValueOnce(homeWeather(weather({ temperatureC: 12.2 })))
      .mockResolvedValueOnce(undefined);
    const { container } = render(
      <WeatherProvider initialWeather={null} unavailable>
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );

    const stage = container.querySelector(".weather-stage");
    expect(stage).not.toBeNull();
    expect(
      stage?.contains(screen.getByRole("region", { name: "当前天气" })),
    ).toBe(true);
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "天气暂时不可用",
    );
    expect(container.querySelector(".weather-scene")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    const card = screen.getByRole("region", { name: "当前天气" });
    expect(container.querySelector(".weather-stage")).toBe(stage);
    expect(stage).toContainElement(card);
    expect(card).not.toHaveClass("weather-card-empty");
    expect(card).toHaveTextContent("上海");
    expect(card).toHaveTextContent("12°");
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(stage?.querySelector(".weather-scene")).toBeNull();
    expect(
      container
        .querySelector(".weather-backdrop")
        ?.querySelector(".weather-scene"),
    ).not.toBeNull();

    // 下一次定时刷新返回 204：清空卡片与背景场景并移除定时器与 visibilitychange 监听，不再重试。
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(container.querySelector(".weather-stage")).toBeNull();
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();
    expect(container.querySelector(".weather-scene")).toBeNull();

    act(() => fireEvent(document, new Event("visibilitychange")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS * 3);
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("SSR unavailable 单城在暂时失败后仍监听回前台，并能在后续回前台恢复", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    apiGet
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(homeWeather(weather({ temperatureC: 18.4 })));
    render(
      <WeatherProvider initialWeather={null} unavailable>
        <WeatherBackdrop />
        <WeatherExperience />
      </WeatherProvider>,
    );

    expect(screen.getByText("天气暂时不可用")).toBeInTheDocument();

    now = REFRESH_MS;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    // 短暂失败不隐藏降级卡，也不移除前台恢复监听。
    expect(screen.getByText("天气暂时不可用")).toBeInTheDocument();

    now = REFRESH_MS * 2;
    act(() => fireEvent(document, new Event("visibilitychange")));
    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: "当前天气" }),
      ).toHaveTextContent("18°"),
    );
    expect(apiGet).toHaveBeenCalledTimes(2);
  });
});
