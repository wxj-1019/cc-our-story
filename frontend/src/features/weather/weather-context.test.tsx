import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap, HomeWeatherData, WeatherData } from "@/lib/api-types";
import { ApiError } from "@/lib/api-error";
import {
  WeatherProvider,
  useWeather,
  type WeatherContextValue,
} from "./weather-context";
import { WeatherExperience } from "./weather-experience";
import { Providers } from "@/lib/providers";

const { apiSend, apiGet, bootstrapOverride } = vi.hoisted(() => ({
  apiSend: vi.fn(),
  apiGet: vi.fn(),
  bootstrapOverride: { current: null as Bootstrap | null },
}));

vi.mock("@/lib/client-api", () => ({ apiSend, apiGet }));
vi.mock("@/lib/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers")>();
  return {
    ...actual,
    useBootstrap: () => bootstrapOverride.current ?? actual.useBootstrap(),
  };
});

const REFRESH_MS = 15 * 60 * 1000;

type WeatherProviderProps = {
  initialWeather?: WeatherData | null;
  initialHome?: HomeWeatherData;
  unavailable?: boolean;
};

type RenderWeatherOptions = {
  bootstrap?: Bootstrap;
  providerProps?: WeatherProviderProps;
  children?: ReactNode;
};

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
  girl: WeatherData | null = weather({
    locationLabel: "哈尔滨",
    temperatureC: -8,
    condition: "snow",
    conditionText: "中雪",
    isDay: false,
  }),
  cities: Partial<Pick<HomeWeatherData, "boyCity" | "girlCity">> = {},
): HomeWeatherData {
  return {
    ok: true,
    boyCity: boy?.locationLabel ?? "上海",
    girlCity: girl?.locationLabel ?? "哈尔滨",
    boy,
    girl,
    ...cities,
  };
}

function makeBootstrap(
  options: {
    authenticated?: boolean;
    role?: string;
    userId?: number;
    personalMode?: boolean;
    boyName?: string;
    girlName?: string;
    extra?: Record<string, unknown>;
  } = {},
): Bootstrap {
  const authenticated = options.authenticated ?? false;
  const role = options.role ?? "boy";
  return {
    ok: true,
    authenticated,
    user: authenticated
      ? {
          id: options.userId ?? (role === "girl" ? 2 : 1),
          userName: role,
          role,
          displayName: "",
        }
      : null,
    site: {
      title: "CC",
      description: "",
      colorMode: "auto",
      membersOnly: false,
      personalMode: options.personalMode ?? false,
      ...(options.boyName !== undefined ? { boyName: options.boyName } : {}),
      ...(options.girlName !== undefined ? { girlName: options.girlName } : {}),
    },
    today: "2026-12-28",
    csrfToken: "",
    ...options.extra,
  } as Bootstrap;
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
  const spy = vi.fn(getCurrentPosition);
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: spy },
  });
  return spy;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderWeather(initial: RenderWeatherOptions = {}) {
  const holder: { current: WeatherContextValue | null } = { current: null };

  function Capture() {
    holder.current = useWeather();
    return null;
  }

  let currentBootstrap = initial.bootstrap ?? makeBootstrap();
  let currentProps: WeatherProviderProps = initial.providerProps ?? {
    initialWeather: weather(),
  };
  let currentChildren = initial.children ?? null;

  function view() {
    // 单 Provider 单测：Providers 自身已挂载 WeatherProvider，这里直接提供 bootstrap，避免双 Provider 重复轮询。
    bootstrapOverride.current = currentBootstrap;
    return (
      <WeatherProvider {...currentProps}>
        {currentChildren}
        <Capture />
      </WeatherProvider>
    );
  }

  const utils = render(view());

  return {
    ...utils,
    get ctx(): WeatherContextValue {
      const value = holder.current;
      if (!value) throw new Error("WeatherProvider 尚未渲染上下文");
      return value;
    },
    rerenderWith(next: RenderWeatherOptions = {}) {
      if (next.bootstrap !== undefined) currentBootstrap = next.bootstrap;
      if (next.providerProps !== undefined) currentProps = next.providerProps;
      if ("children" in next) currentChildren = next.children ?? null;
      utils.rerender(view());
    },
  };
}

type ThroughProvidersOptions = {
  bootstrap: Bootstrap;
  weather?: HomeWeatherData | null;
  weatherUnavailable?: boolean;
};

/** 走生产 Providers -> WeatherProvider 接线（不在外层另套 WeatherProvider），同时渲染真实卡片 UI。 */
function renderThroughProviders(initial: ThroughProvidersOptions) {
  const holder: { current: WeatherContextValue | null } = { current: null };

  function Capture() {
    holder.current = useWeather();
    return null;
  }

  let current = initial;
  function view() {
    bootstrapOverride.current = null;
    return (
      <Providers
        bootstrap={current.bootstrap}
        weather={current.weather}
        weatherUnavailable={current.weatherUnavailable}
      >
        <WeatherExperience />
        <Capture />
      </Providers>
    );
  }

  const utils = render(view());

  return {
    ...utils,
    get ctx(): WeatherContextValue {
      const value = holder.current;
      if (!value) throw new Error("WeatherProvider 尚未渲染上下文");
      return value;
    },
    rerenderWith(next: Partial<ThroughProvidersOptions>) {
      current = { ...current, ...next };
      utils.rerender(view());
    },
  };
}

async function resolveInAct<T>(
  d: { promise: Promise<T>; resolve: (value: T) => void },
  value: T,
): Promise<void> {
  await act(async () => {
    d.resolve(value);
    await d.promise;
  });
}

function mockHidden(initial = false) {
  let value = initial;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => value);
  return {
    set(next: boolean) {
      value = next;
    },
    get() {
      return value;
    },
  };
}

beforeEach(() => {
  bootstrapOverride.current = null;
  apiSend.mockReset();
  apiGet.mockReset();
  apiGet.mockResolvedValue(homeWeather());
});

afterEach(() => {
  bootstrapOverride.current = null;
  Reflect.deleteProperty(navigator, "geolocation");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("WeatherProvider 接口与初始身份槽位", () => {
  it("useWeather 脱离 Provider 使用时抛出清晰错误", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    function Bare() {
      useWeather();
      return null;
    }
    expect(() => render(<Bare />)).toThrow(/WeatherProvider/);
  });

  it("匿名默认 boy，names 默认男生/女生，labels 与 pair 来自双城 SSR 快照", () => {
    const home = homeWeather();
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });
    expect(r.ctx.names).toEqual({ boy: "男生", girl: "女生" });
    expect(r.ctx.pair.boy?.locationLabel).toBe("上海");
    expect(r.ctx.pair.girl?.locationLabel).toBe("哈尔滨");
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.personalMode).toBe(false);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.disabled).toBe(false);
    expect(r.ctx.locating).toBe(false);
    expect(r.ctx.message).toBeNull();
    expect(r.ctx.paused).toBe(false);
  });

  it("登录角色 girl 默认 girl，角色 boy 默认 boy；匿名即使带残留顶层 role 也默认 boy", () => {
    const home = homeWeather();
    const girl = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
      providerProps: { initialWeather: home.girl, initialHome: home },
    });
    expect(girl.ctx.slot).toBe("girl");
    expect(girl.ctx.weather?.locationLabel).toBe("哈尔滨");
    girl.unmount();

    const boy = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "boy" }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });
    expect(boy.ctx.slot).toBe("boy");
    expect(boy.ctx.weather?.locationLabel).toBe("上海");
    boy.unmount();

    const anonymous = renderWeather({
      bootstrap: makeBootstrap({
        authenticated: false,
        extra: { role: "girl" },
      }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });
    expect(anonymous.ctx.slot).toBe("boy");
    expect(anonymous.ctx.weather?.locationLabel).toBe("上海");
  });

  it("names 支持 site 扩展字段或拍平字段，空值回退男生/女生", () => {
    const inSite = renderWeather({
      bootstrap: makeBootstrap({
        boyName: "阿明",
        girlName: "小予",
      }),
      providerProps: { initialHome: homeWeather() },
    });
    expect(inSite.ctx.names).toEqual({ boy: "阿明", girl: "小予" });
    inSite.unmount();

    const flattened = renderWeather({
      bootstrap: makeBootstrap({
        extra: { boyName: "阿泽", girlName: "晚晚", personalMode: true },
      }),
      providerProps: { initialHome: homeWeather() },
    });
    expect(flattened.ctx.names).toEqual({ boy: "阿泽", girl: "晚晚" });
    expect(flattened.ctx.personalMode).toBe(true);
    expect(flattened.ctx.dual).toBe(false);
    flattened.unmount();

    const emptyNames = renderWeather({
      bootstrap: makeBootstrap({ boyName: "", girlName: "" }),
      providerProps: { initialHome: homeWeather() },
    });
    expect(emptyNames.ctx.names).toEqual({ boy: "男生", girl: "女生" });
  });

  it("首选槽位没有数据时回退首个有数据槽位", () => {
    const girlPreferredMissing = homeWeather(weather(), null, {
      girlCity: "哈尔滨",
    });
    const first = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
      providerProps: {
        initialWeather: girlPreferredMissing.boy,
        initialHome: girlPreferredMissing,
      },
    });
    expect(first.ctx.slot).toBe("boy");
    expect(first.ctx.weather?.locationLabel).toBe("上海");
    first.unmount();

    const boyMissing = homeWeather(null, weather({ locationLabel: "哈尔滨" }), {
      boyCity: "上海",
    });
    const second = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "boy" }),
      providerProps: {
        initialWeather: null,
        initialHome: boyMissing,
      },
    });
    expect(second.ctx.slot).toBe("girl");
    expect(second.ctx.weather?.locationLabel).toBe("哈尔滨");
  });

  it("个人模式回退首个有数据槽位，且 dual=false", () => {
    const fullHome = homeWeather();
    const first = renderWeather({
      bootstrap: makeBootstrap({
        personalMode: true,
        role: "girl",
        authenticated: true,
      }),
      providerProps: { initialHome: fullHome },
    });
    expect(first.ctx.personalMode).toBe(true);
    expect(first.ctx.dual).toBe(false);
    expect(first.ctx.slot).toBe("boy");
    first.unmount();

    const onlyGirl = homeWeather(null, weather({ locationLabel: "哈尔滨" }), {
      boyCity: "上海",
    });
    const second = renderWeather({
      bootstrap: makeBootstrap({ personalMode: true }),
      providerProps: { initialHome: onlyGirl },
    });
    expect(second.ctx.slot).toBe("girl");
    expect(second.ctx.weather?.locationLabel).toBe("哈尔滨");
  });

  it("单城 initialWeather 进入 boy 槽位且 girl 为 null，dual 在 SSR 快照切换时正确更新", () => {
    const single = weather({ locationLabel: "上海" });
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
      providerProps: { initialWeather: single },
    });
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.pair).toEqual({ boy: single, girl: null });
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "" });

    const home = homeWeather(single, weather({ locationLabel: "哈尔滨" }));
    r.rerenderWith({
      providerProps: { initialWeather: single, initialHome: home },
    });
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });

    r.rerenderWith({
      providerProps: { initialWeather: single, initialHome: undefined },
    });
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.pair.girl).toBeNull();
    expect(r.ctx.weather).toBe(single);
  });

  it("只有旧单城 initialWeather 时保持单城，refresh 收到聚合数据后切为双城且后续重渲染不丢恢复状态", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const single = weather({ locationLabel: "苏州", temperatureC: 9 });
    const refreshed = homeWeather(
      weather({ locationLabel: "上海", temperatureC: 12 }),
      weather({ locationLabel: "哈尔滨", temperatureC: -4 }),
    );
    apiGet.mockResolvedValueOnce(refreshed);
    const r = renderWeather({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "boy",
        personalMode: false,
      }),
      providerProps: { initialWeather: single },
    });

    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.pair).toEqual({ boy: single, girl: null });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.pair).toEqual({ boy: refreshed.boy, girl: refreshed.girl });
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });

    // 初始 props 仍是单城 initialWeather：普通重渲染不能把 refresh 得到的双城状态冲掉。
    r.rerenderWith({ providerProps: { initialWeather: { ...single } } });
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.pair.girl?.locationLabel).toBe("哈尔滨");

    // personalMode 来回切换只改变展示模式与槽位，不能用旧 props 覆盖已恢复的数据。
    r.rerenderWith({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "boy",
        personalMode: true,
      }),
    });
    expect(r.ctx.personalMode).toBe(true);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.pair.girl?.locationLabel).toBe("哈尔滨");

    r.rerenderWith({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "boy",
        personalMode: false,
      }),
    });
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.pair.girl?.locationLabel).toBe("哈尔滨");
  });
});

describe("双城选择 selectSlot", () => {
  it("切换城市更新 slot 与 weather，不发起请求，pair 保持不变", () => {
    const home = homeWeather();
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });
    const pairBefore = r.ctx.pair;

    act(() => r.ctx.selectSlot("girl"));

    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather?.locationLabel).toBe("哈尔滨");
    expect(r.ctx.weather).toBe(pairBefore.girl);
    expect(r.ctx.pair).toBe(pairBefore);
    expect(r.ctx.source).toBe("default");
    expect(apiGet).not.toHaveBeenCalled();
    expect(apiSend).not.toHaveBeenCalled();
  });

  it("default 下重复同槽无操作：context value 引用不变、不作废在途刷新", async () => {
    const home = homeWeather();
    const pending = deferred<HomeWeatherData>();
    let signal: AbortSignal | undefined;
    apiGet.mockImplementationOnce(
      (_path: string, init?: { signal?: AbortSignal }) => {
        signal = init?.signal;
        return pending.promise;
      },
    );
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    const valueBefore = r.ctx;

    act(() => r.ctx.selectSlot("boy"));

    expect(r.ctx).toBe(valueBefore);
    expect(signal?.aborted).toBe(false);

    await resolveInAct(
      pending,
      homeWeather(weather({ temperatureC: 10.2 }), home.girl),
    );
    expect(r.ctx.weather?.temperatureC).toBe(10.2);
  });

  it("nearby 下点击同一槽位也返回该槽默认城市并清掉附近状态", async () => {
    const home = homeWeather();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValueOnce(weather({ locationLabel: "附近" }));
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.source).toBe("nearby");
    expect(r.ctx.slot).toBe("boy");

    act(() => r.ctx.selectSlot("boy"));

    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.message).toBeNull();
    expect(r.ctx.locating).toBe(false);

    // 内部 grid 也已清除：后续刷新回到默认聚合接口而不是附近接口。
    apiGet.mockResolvedValueOnce(home);
    now = REFRESH_MS + 1;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(apiGet).toHaveBeenCalledWith(
        "/api/v1/weather",
        expect.objectContaining({
          signal: expect.any(AbortSignal),
        }),
      ),
    );
    expect(apiSend).toHaveBeenCalledTimes(1);
  });
});

describe("附近定位 locate", () => {
  it("只在主动调用时定位，粗化一位小数后发送并进入 nearby", async () => {
    let options: PositionOptions | undefined;
    const getCurrentPosition = geolocation((success, _error, given) => {
      options = given;
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } });
    });
    apiSend.mockResolvedValue(
      weather({ locationLabel: "附近", temperatureC: 20 }),
    );
    const r = renderWeather({
      providerProps: { initialWeather: weather() },
    });

    expect(apiSend).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });

    expect(options).toEqual({
      enableHighAccuracy: false,
      timeout: 8000,
      maximumAge: 900000,
    });
    expect(apiSend).toHaveBeenCalledWith(
      "/api/v1/weather/nearby",
      { latitude: 31.2, longitude: 121.5 },
      { signal: expect.any(AbortSignal) },
    );
    expect(r.ctx.source).toBe("nearby");
    expect(r.ctx.weather?.locationLabel).toBe("附近");
    expect(r.ctx.weather?.temperatureC).toBe(20);
    expect(r.ctx.message).toBe("已切换到附近天气；点击城市可以返回。");
    expect(r.ctx.locating).toBe(false);
  });

  it("坐标粗化把 -0.0 归一为 0 并正常四舍五入一位小数", async () => {
    geolocation((success) =>
      success({ coords: { latitude: -0.01, longitude: -73.935242 } }),
    );
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));
    const r = renderWeather();

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });

    const body = apiSend.mock.calls[0]?.[1] as {
      latitude: number;
      longitude: number;
    };
    expect(body).toEqual({ latitude: 0, longitude: -73.9 });
    expect(Object.is(body.latitude, -0)).toBe(false);
  });

  it("定位进行中 locating=true，重复 locate 不会并发发起第二次定位", async () => {
    let savedSuccess:
      | ((position: {
          coords: { latitude: number; longitude: number };
        }) => void)
      | undefined;
    const getCurrentPosition = geolocation((success) => {
      savedSuccess = success;
    });
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));
    const r = renderWeather();

    act(() => r.ctx.locate());
    expect(r.ctx.locating).toBe(true);
    expect(r.ctx.message).toBeNull();

    act(() => r.ctx.locate());
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(apiSend).not.toHaveBeenCalled();

    await act(async () => {
      savedSuccess?.({
        coords: { latitude: 31.230416, longitude: 121.473701 },
      });
      await Promise.resolve();
    });
    expect(r.ctx.locating).toBe(false);
    expect(r.ctx.source).toBe("nearby");
  });

  it.each([
    [1, "没有获得定位权限，继续显示当前城市。"],
    [3, "定位超时，继续显示当前城市。"],
    [2, "暂时无法确定位置，继续显示当前城市。"],
  ])(
    "定位错误 code=%i 时显示对应提示、保留默认天气且不请求附近接口",
    async (code, expectedMessage) => {
      geolocation((_success, error) => error({ code, message: "geo failed" }));
      const home = homeWeather();
      const r = renderWeather({
        providerProps: { initialWeather: home.boy, initialHome: home },
      });

      act(() => r.ctx.locate());

      expect(r.ctx.message).toBe(expectedMessage);
      expect(r.ctx.locating).toBe(false);
      expect(r.ctx.source).toBe("default");
      expect(r.ctx.weather?.locationLabel).toBe("上海");
      expect(apiSend).not.toHaveBeenCalled();
    },
  );

  it("浏览器不支持定位时提示并保留默认天气", () => {
    Reflect.deleteProperty(navigator, "geolocation");
    const r = renderWeather();

    act(() => r.ctx.locate());

    expect(r.ctx.message).toBe("这个浏览器不支持定位，继续显示当前城市。");
    expect(r.ctx.locating).toBe(false);
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(apiSend).not.toHaveBeenCalled();
  });

  it("附近请求失败保留原天气并恢复 locating；429 使用后端 message", async () => {
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockRejectedValueOnce(new Error("offline"));
    const r = renderWeather();

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.message).toBe("附近天气暂时不可用，继续显示当前城市。");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.locating).toBe(false);

    apiSend.mockRejectedValueOnce(
      new ApiError(429, "附近天气请求太频繁，请稍后再试。"),
    );
    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.message).toBe("附近天气请求太频繁，请稍后再试。");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.locating).toBe(false);
  });

  it("先进入 nearby 后附近定位请求返回 404：只退出 nearby 回默认城市，保留 pair/labels/slot/userTouched 并恢复默认轮询", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const home = homeWeather();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend
      .mockResolvedValueOnce(
        weather({ locationLabel: "附近", temperatureC: 20 }),
      )
      .mockRejectedValueOnce(new ApiError(404, "附近天气当前未开启。"));
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
      providerProps: { initialWeather: home.girl, initialHome: home },
    });

    // 先切到 boy（userTouched=true，而身份偏好槽位为 girl），再真实进入 nearby。
    act(() => r.ctx.selectSlot("boy"));
    await act(async () => {
      r.ctx.locate();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(r.ctx.source).toBe("nearby");
    expect(r.ctx.weather?.locationLabel).toBe("附近");
    expect(r.ctx.slot).toBe("boy");

    // 已处于 nearby 时再次发起附近定位请求并收到 404。
    await act(async () => {
      r.ctx.locate();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather).toBe(home.boy);
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.pair).toEqual({ boy: home.boy, girl: home.girl });
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.locating).toBe(false);
    expect(r.ctx.disabled).toBe(false);
    expect(r.ctx.message).toBe("附近天气当前未开启，已返回默认城市。");

    // 默认轮询已恢复：下一次定时刷新走聚合接口而不是 nearby，并正常写回 pair/labels。
    apiGet.mockResolvedValueOnce(
      homeWeather(
        weather({ locationLabel: "杭州", temperatureC: 12 }),
        home.girl,
        { boyCity: "杭州" },
      ),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledWith(
      "/api/v1/weather",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(apiSend).toHaveBeenCalledTimes(2);
    expect(r.ctx.pair.boy?.locationLabel).toBe("杭州");
    expect(r.ctx.labels.boy).toBe("杭州");
    expect(r.ctx.slot).toBe("boy");

    // userTouched 未被 404 重置：后续普通 RSC 更新不会把槽位抢回身份默认的 girl。
    act(() => {
      r.rerenderWith({
        bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
        providerProps: {
          initialWeather: home.girl,
          initialHome: homeWeather(
            weather({ locationLabel: "杭州", temperatureC: 14 }),
            home.girl,
            { boyCity: "杭州" },
          ),
        },
      });
    });
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.weather?.temperatureC).toBe(14);
  });

  it("未进入 nearby 时定位接口直接 404：保留默认天气与 locating=false，不清空 pair 也不置 disabled", async () => {
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockRejectedValueOnce(new ApiError(404, "附近天气当前未开启。"));
    const home = homeWeather();
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });

    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather).toBe(home.boy);
    expect(r.ctx.pair).toEqual({ boy: home.boy, girl: home.girl });
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });
    expect(r.ctx.disabled).toBe(false);
    expect(r.ctx.locating).toBe(false);
    expect(r.ctx.message).toBe("附近天气当前未开启，已返回默认城市。");
  });

  it("nearby 定时自动刷新返回 404：回退默认城市并恢复默认定时轮询", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const home = homeWeather();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend
      .mockResolvedValueOnce(
        weather({ locationLabel: "附近", temperatureC: 19 }),
      )
      .mockRejectedValueOnce(new ApiError(404, "附近天气当前未开启。"));
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    await act(async () => {
      r.ctx.locate();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(r.ctx.source).toBe("nearby");
    expect(r.ctx.weather?.locationLabel).toBe("附近");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });

    expect(apiSend).toHaveBeenCalledTimes(2);
    expect(apiSend).toHaveBeenNthCalledWith(
      2,
      "/api/v1/weather/nearby",
      { latitude: 31.2, longitude: 121.5 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(apiGet).not.toHaveBeenCalled();
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather).toBe(home.boy);
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.pair).toEqual({ boy: home.boy, girl: home.girl });
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.disabled).toBe(false);
    expect(r.ctx.locating).toBe(false);

    // 下一轮默认定时轮询恢复请求 /api/v1/weather，不再请求 nearby。
    apiGet.mockResolvedValueOnce(
      homeWeather(
        weather({ locationLabel: "苏州", temperatureC: 13 }),
        home.girl,
        { boyCity: "苏州" },
      ),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledWith(
      "/api/v1/weather",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(apiSend).toHaveBeenCalledTimes(2);
    expect(r.ctx.pair.boy?.locationLabel).toBe("苏州");
    expect(r.ctx.weather?.locationLabel).toBe("苏州");
  });

  it("nearby 回前台自动刷新返回 404：回退默认城市并恢复回前台默认轮询", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const home = homeWeather();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend
      .mockResolvedValueOnce(
        weather({ locationLabel: "附近", temperatureC: 19 }),
      )
      .mockRejectedValueOnce(new ApiError(404, "附近天气当前未开启。"));
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.source).toBe("nearby");

    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiSend).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(r.ctx.source).toBe("default"));

    expect(r.ctx.weather).toBe(home.boy);
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.pair).toEqual({ boy: home.boy, girl: home.girl });
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });
    expect(r.ctx.disabled).toBe(false);
    expect(apiGet).not.toHaveBeenCalled();

    apiGet.mockResolvedValueOnce(
      homeWeather(
        weather({ locationLabel: "南京", temperatureC: 15 }),
        home.girl,
        { boyCity: "南京" },
      ),
    );
    now = REFRESH_MS * 2;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(r.ctx.weather?.locationLabel).toBe("南京"));
    expect(apiSend).toHaveBeenCalledTimes(2);
  });

  it("迟到的 nearby 自动刷新 404 不覆盖已切回的城市选择（isCurrent/AbortController 守卫）", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    const slowRefresh = deferred<WeatherData>();
    let signal: AbortSignal | undefined;
    apiSend
      .mockResolvedValueOnce(weather({ locationLabel: "附近" }))
      .mockImplementationOnce(
        (_path: string, _body: unknown, init?: { signal?: AbortSignal }) => {
          signal = init?.signal;
          return slowRefresh.promise;
        },
      );
    const home = homeWeather();
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.source).toBe("nearby");

    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiSend).toHaveBeenCalledTimes(2));

    act(() => r.ctx.selectSlot("girl"));
    expect(signal?.aborted).toBe(true);
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.slot).toBe("girl");

    await act(async () => {
      slowRefresh.reject(new ApiError(404, "附近天气当前未开启。"));
      await slowRefresh.promise.catch(() => {});
    });

    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather).toBe(home.girl);
    expect(r.ctx.pair).toEqual({ boy: home.boy, girl: home.girl });
    expect(r.ctx.message).toBeNull();
    expect(r.ctx.disabled).toBe(false);
    expect(r.ctx.locating).toBe(false);
  });

  it("迟到的定位 404 在用户 returnToCity 后被忽略，且不会卡住 locating", async () => {
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    const slowLocate = deferred<WeatherData>();
    let signal: AbortSignal | undefined;
    apiSend.mockImplementationOnce(
      (_path: string, _body: unknown, init?: { signal?: AbortSignal }) => {
        signal = init?.signal;
        return slowLocate.promise;
      },
    );
    const home = homeWeather();
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    act(() => r.ctx.locate());
    expect(r.ctx.locating).toBe(true);
    await waitFor(() => expect(apiSend).toHaveBeenCalledTimes(1));

    act(() => r.ctx.returnToCity());
    expect(signal?.aborted).toBe(true);
    expect(r.ctx.locating).toBe(false);

    await act(async () => {
      slowLocate.reject(new ApiError(404, "附近天气当前未开启。"));
      await slowLocate.promise.catch(() => {});
    });

    expect(r.ctx.source).toBe("default");
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.weather).toBe(home.boy);
    expect(r.ctx.pair).toEqual({ boy: home.boy, girl: home.girl });
    expect(r.ctx.message).toBeNull();
    expect(r.ctx.locating).toBe(false);
    expect(r.ctx.disabled).toBe(false);
  });

  it("nearby 模式下回前台过期刷新请求附近粗化网格，不请求聚合接口", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend
      .mockResolvedValueOnce(
        weather({ locationLabel: "附近", temperatureC: 19 }),
      )
      .mockResolvedValueOnce(
        weather({ locationLabel: "附近", temperatureC: 22 }),
      );
    const r = renderWeather({
      providerProps: { initialHome: homeWeather() },
    });

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.weather?.temperatureC).toBe(19);

    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiSend).toHaveBeenCalledTimes(2));

    expect(apiSend).toHaveBeenNthCalledWith(
      2,
      "/api/v1/weather/nearby",
      { latitude: 31.2, longitude: 121.5 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(apiGet).not.toHaveBeenCalled();
    await waitFor(() => expect(r.ctx.weather?.temperatureC).toBe(22));
    expect(r.ctx.source).toBe("nearby");
  });
});

describe("returnToCity", () => {
  it("恢复当前 slot 的默认 pair 天气并清 grid/source/message，后续刷新回到默认接口", async () => {
    const home = homeWeather();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));
    apiGet.mockResolvedValue(
      homeWeather(
        home.boy,
        weather({ locationLabel: "哈尔滨", temperatureC: 12 }),
      ),
    );
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    act(() => r.ctx.selectSlot("girl"));
    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.source).toBe("nearby");
    expect(r.ctx.message).not.toBeNull();

    act(() => r.ctx.returnToCity());

    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather).toBe(r.ctx.pair.girl);
    expect(r.ctx.weather?.locationLabel).toBe("哈尔滨");
    expect(r.ctx.message).toBeNull();
    expect(r.ctx.locating).toBe(false);

    // 刚 returnToCity 更新了 lastRefreshRef，未过期不刷新。
    now = REFRESH_MS - 1000;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(apiGet).not.toHaveBeenCalled();
    // 过期后回前台走 /api/v1/weather（证明内部 grid 已清空），而不是 /nearby。
    now = REFRESH_MS + 1;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    expect(apiGet).toHaveBeenCalledWith(
      "/api/v1/weather",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(apiSend).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(r.ctx.weather?.temperatureC).toBe(12));
  });

  it("中止未完成的浏览器定位：returnToCity 后晚到的定位回调被忽略", async () => {
    let savedSuccess:
      | ((position: {
          coords: { latitude: number; longitude: number };
        }) => void)
      | undefined;
    geolocation((success) => {
      savedSuccess = success;
    });
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));
    const r = renderWeather();

    act(() => r.ctx.locate());
    expect(r.ctx.locating).toBe(true);

    act(() => r.ctx.returnToCity());
    expect(r.ctx.locating).toBe(false);
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.message).toBeNull();

    act(() => {
      savedSuccess?.({
        coords: { latitude: 31.230416, longitude: 121.473701 },
      });
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(apiSend).not.toHaveBeenCalled();
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
  });

  it("中止在途附近请求：returnToCity 后晚到的附近响应不覆盖默认天气", async () => {
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    const pending = deferred<WeatherData>();
    let signal: AbortSignal | undefined;
    apiSend.mockImplementationOnce(
      (_path: string, _body: unknown, init?: { signal?: AbortSignal }) => {
        signal = init?.signal;
        return pending.promise;
      },
    );
    const home = homeWeather();
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    act(() => r.ctx.locate());
    expect(r.ctx.locating).toBe(true);

    act(() => r.ctx.returnToCity());
    expect(signal?.aborted).toBe(true);
    expect(r.ctx.locating).toBe(false);
    expect(r.ctx.weather).toBe(home.boy);

    await act(async () => {
      pending.resolve(weather({ locationLabel: "迟到的附近" }));
      await pending.promise.catch(() => {});
      await Promise.resolve();
    });

    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.message).toBeNull();
  });
});

describe("请求竞态、204 与 404", () => {
  it("较慢的自动刷新不能覆盖刚切换的城市，也不回写旧 pair/labels", async () => {
    const home = homeWeather();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const pending = deferred<HomeWeatherData>();
    let signal: AbortSignal | undefined;
    apiGet.mockImplementationOnce(
      (_path: string, init?: { signal?: AbortSignal }) => {
        signal = init?.signal;
        return pending.promise;
      },
    );
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));

    act(() => r.ctx.selectSlot("girl"));
    expect(signal?.aborted).toBe(true);

    await resolveInAct(
      pending,
      homeWeather(
        weather({ locationLabel: "旧南方" }),
        weather({ locationLabel: "旧北方" }),
      ),
    );

    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather?.locationLabel).toBe("哈尔滨");
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });
    expect(r.ctx.pair.boy?.locationLabel).toBe("上海");
  });

  it("较慢的自动刷新不能覆盖后到的附近天气", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const pending = deferred<HomeWeatherData>();
    apiGet.mockImplementationOnce(() => pending.promise);
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(
      weather({ locationLabel: "附近", temperatureC: 20 }),
    );
    const r = renderWeather();

    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.source).toBe("nearby");
    expect(r.ctx.weather?.locationLabel).toBe("附近");

    await resolveInAct(
      pending,
      homeWeather(weather({ locationLabel: "旧默认城市", temperatureC: -10 })),
    );
    expect(r.ctx.weather?.locationLabel).toBe("附近");
    expect(r.ctx.source).toBe("nearby");
  });

  it("204 返回 undefined 时清空天气与 pair、置 disabled，并停止定时与前台重试", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    apiGet.mockResolvedValue(undefined);
    const r = renderWeather({ providerProps: { initialWeather: weather() } });

    expect(r.ctx.weather).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.disabled).toBe(true);
    expect(r.ctx.pair).toEqual({ boy: null, girl: null });
    expect(r.ctx.source).toBe("default");

    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS * 3);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    "默认刷新替换 pair 后当前 boy 变 null 而 girl 可用时回退到 girl（userTouched=%s）",
    async (userTouched) => {
      const home = homeWeather();
      let now = 0;
      vi.spyOn(Date, "now").mockImplementation(() => now);
      const r = renderWeather({
        providerProps: { initialWeather: home.boy, initialHome: home },
      });
      expect(r.ctx.slot).toBe("boy");

      if (userTouched) {
        // 先切到 girl 再切回 boy，确保 userTouched=true 且当前槽位为 boy。
        act(() => r.ctx.selectSlot("girl"));
        act(() => r.ctx.selectSlot("boy"));
      }
      expect(r.ctx.slot).toBe("boy");

      apiGet.mockResolvedValueOnce(
        homeWeather(
          null,
          weather({
            locationLabel: "哈尔滨",
            temperatureC: -6,
            condition: "snow",
          }),
          { boyCity: "上海", girlCity: "哈尔滨" },
        ),
      );
      now = REFRESH_MS;
      act(() => {
        fireEvent(document, new Event("visibilitychange"));
      });

      await waitFor(() => expect(r.ctx.slot).toBe("girl"));
      expect(r.ctx.weather?.locationLabel).toBe("哈尔滨");
      expect(r.ctx.weather?.temperatureC).toBe(-6);
      expect(r.ctx.pair.boy).toBeNull();
      expect(r.ctx.pair.girl?.locationLabel).toBe("哈尔滨");
      expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });
      expect(r.ctx.disabled).toBe(false);
    },
  );

  it("默认刷新替换 pair 后当前槽位仍可用时保持该槽位，不被 preferredSlot 抢回", async () => {
    const home = homeWeather();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
      providerProps: { initialWeather: home.girl, initialHome: home },
    });
    act(() => r.ctx.selectSlot("boy"));
    expect(r.ctx.slot).toBe("boy");

    apiGet.mockResolvedValueOnce(
      homeWeather(
        weather({ locationLabel: "苏州", temperatureC: 15 }),
        weather({ locationLabel: "哈尔滨", temperatureC: -9 }),
      ),
    );
    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });

    await waitFor(() => expect(r.ctx.pair.boy?.locationLabel).toBe("苏州"));
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.weather?.temperatureC).toBe(15);
  });

  it("默认刷新返回 404 时清空旧天气，普通失败保留旧天气与定时器", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    apiGet
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new ApiError(404, "天气未开启"));
    const r = renderWeather({ providerProps: { initialWeather: weather() } });

    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    expect(r.ctx.weather).not.toBeNull();
    expect(r.ctx.disabled).toBe(false);

    now = REFRESH_MS * 2;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(r.ctx.disabled).toBe(true));
    expect(r.ctx.weather).toBeNull();
  });

  it("已有 HomeWeatherData 后默认 refresh 返回 204：同步清空 pair/labels/dual 与标记并停止重试", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const home = homeWeather();
    apiGet.mockResolvedValueOnce(undefined);
    const r = renderThroughProviders({
      bootstrap: makeBootstrap({ personalMode: false }),
      weather: home,
      weatherUnavailable: false,
    });

    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });
    expect(
      screen.getByRole("group", { name: "切换城市天气" }),
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.disabled).toBe(true);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.pair).toEqual({ boy: null, girl: null });
    expect(r.ctx.labels).toEqual({ boy: "", girl: "" });
    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();

    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS * 2);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
  });

  it("默认刷新返回 404 时同步清空 pair/labels/dual/unavailable，保持 disabled 停止且后续操作不重试", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const home = homeWeather();
    apiGet.mockRejectedValueOnce(new ApiError(404, "天气未开启"));
    const r = renderWeather({
      bootstrap: makeBootstrap({ personalMode: false }),
      providerProps: {
        initialWeather: home.boy,
        initialHome: home,
        unavailable: true,
      },
      children: <WeatherExperience />,
    });

    expect(r.ctx.unavailable).toBe(true);
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.labels).toEqual({ boy: "上海", girl: "哈尔滨" });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.disabled).toBe(true);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.pair).toEqual({ boy: null, girl: null });
    expect(r.ctx.labels).toEqual({ boy: "", girl: "" });
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();

    act(() => r.ctx.selectSlot("girl"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.unavailable).toBe(false);
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();

    act(() => r.ctx.returnToCity());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.labels).toEqual({ boy: "", girl: "" });
    expect(r.ctx.pair).toEqual({ boy: null, girl: null });
    expect(r.ctx.dual).toBe(false);
  });
});

describe("unavailable 恢复与可见性暂停", () => {
  it("SSR unavailable=true 首次约 1 秒重试即 204：清空 pair/labels/unavailable/dual，后续公开操作不利用陈旧标志", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    apiGet.mockResolvedValueOnce(undefined);
    const r = renderThroughProviders({
      bootstrap: makeBootstrap({ personalMode: false }),
      weather: null,
      weatherUnavailable: true,
    });

    expect(r.ctx.unavailable).toBe(true);
    expect(r.ctx.disabled).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.disabled).toBe(true);
    expect(r.ctx.unavailable).toBe(false);
    // 个人模式 false 下 dual 直接反映 hasHomeData=false。
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.pair).toEqual({ boy: null, girl: null });
    expect(r.ctx.labels).toEqual({ boy: "", girl: "" });
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();

    // selectSlot 保留原有 disabled=false 行为，但不得因陈旧 unavailable 重启 1 秒重试。
    act(() => r.ctx.selectSlot("girl"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.labels).toEqual({ boy: "", girl: "" });
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();
    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();

    act(() => r.ctx.returnToCity());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.labels).toEqual({ boy: "", girl: "" });
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();
  });

  it("SSR unavailable 且无双城：定时器恢复后展示天气，随后 204 清空并停止重试", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    apiGet
      .mockResolvedValueOnce(homeWeather(weather({ temperatureC: 12.2 })))
      .mockResolvedValueOnce(undefined);
    const r = renderWeather({
      providerProps: { initialWeather: null, unavailable: true },
    });

    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.unavailable).toBe(true);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.disabled).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.weather?.temperatureC).toBe(12.2);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.disabled).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.disabled).toBe(true);

    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS * 3);
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("SSR unavailable 且无双城：首次失败保留恢复监听，后续回前台可恢复", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    apiGet
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(homeWeather(weather({ temperatureC: 18.4 })));
    const r = renderWeather({
      providerProps: { initialWeather: null, unavailable: true },
    });

    expect(r.ctx.weather).toBeNull();
    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.unavailable).toBe(true);
    expect(r.ctx.disabled).toBe(false);

    now = REFRESH_MS * 2;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(r.ctx.weather?.temperatureC).toBe(18.4));
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("经生产 Providers：双人 SSR unavailable 在约 1 秒后自动恢复天气、dual、双城切换器并清除 unavailable，且保留身份与用户选择", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const recovered = homeWeather(
      weather({ locationLabel: "上海", temperatureC: 11 }),
      weather({
        locationLabel: "哈尔滨",
        temperatureC: -5,
        condition: "snow",
        conditionText: "小雪",
      }),
    );
    apiGet.mockResolvedValueOnce(recovered);
    const bootstrap = () =>
      makeBootstrap({
        authenticated: true,
        role: "girl",
        personalMode: false,
      });

    const r = renderThroughProviders({
      bootstrap: bootstrap(),
      weather: null,
      weatherUnavailable: true,
    });

    expect(r.ctx.personalMode).toBe(false);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.unavailable).toBe(true);
    expect(r.ctx.slot).toBe("girl");
    expect(apiGet).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "天气暂时不可用",
    );
    expect(screen.queryByRole("group", { name: "切换城市天气" })).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.personalMode).toBe(false);
    // 登录女孩的首选槽位没有被恢复过程重置成男孩。
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather?.locationLabel).toBe("哈尔滨");
    expect(r.ctx.pair.boy?.locationLabel).toBe("上海");
    const card = screen.getByRole("region", { name: "当前天气" });
    expect(card).toHaveTextContent("哈尔滨");
    expect(card).not.toHaveTextContent("天气暂时不可用");
    expect(
      screen.getByRole("group", { name: "切换城市天气" }),
    ).toBeInTheDocument();

    // 用户主动切城后，即使旧 SSR props（unavailable=true、weather=null）再次渲染也不回退。
    act(() => r.ctx.selectSlot("boy"));
    expect(r.ctx.slot).toBe("boy");
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "上海",
    );

    act(() => {
      r.rerenderWith({
        bootstrap: bootstrap(),
        weather: null,
        weatherUnavailable: true,
      });
    });
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.unavailable).toBe(false);
  });

  it("unavailable 的约 1 秒重试只安排一次：首次失败不形成 tight loop，仍由后续 15 分钟定时恢复", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    apiGet
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(homeWeather(weather({ temperatureC: 16.4 })));
    const r = renderThroughProviders({
      bootstrap: makeBootstrap({ personalMode: false }),
      weather: null,
      weatherUnavailable: true,
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(apiGet).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.unavailable).toBe(true);
    expect(r.ctx.weather).toBeNull();

    // 失败后不重新排 1 秒重试；间隔一段时间请求数保持不变。
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.unavailable).toBe(true);

    // 挂载时启动的 15 分钟定时器仍然有效。
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS - 60_000 - 1000);
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.weather?.temperatureC).toBe(16.4);
  });

  it("RSC 后续成功或再次 unavailable 时同步 pair、双城标记与 unavailable", () => {
    const r = renderWeather({
      bootstrap: makeBootstrap({ personalMode: false }),
      providerProps: { initialWeather: null, unavailable: true },
    });
    expect(r.ctx.unavailable).toBe(true);
    expect(r.ctx.dual).toBe(false);

    const home = homeWeather();
    r.rerenderWith({
      providerProps: {
        initialWeather: home.boy,
        initialHome: home,
        unavailable: false,
      },
    });
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.weather).toBe(home.boy);
    expect(r.ctx.pair.girl).toBe(home.girl);

    // initialHome/initialWeather 语义不变时仅 unavailable 变化也不能被早退忽略。
    r.rerenderWith({
      providerProps: {
        initialWeather: home.boy,
        initialHome: home,
        unavailable: true,
      },
    });
    expect(r.ctx.unavailable).toBe(true);
  });

  it("双人模式首屏 204（无数据且 unavailable=false）保留定时轮询，管理员开启后恢复双城与切换器", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const enabled = homeWeather(
      weather({ locationLabel: "杭州", temperatureC: 19 }),
      weather({ locationLabel: "南京", temperatureC: 17 }),
    );
    apiGet.mockResolvedValueOnce(enabled);
    const r = renderThroughProviders({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "girl",
        personalMode: false,
      }),
      weather: null,
      weatherUnavailable: false,
    });

    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.disabled).toBe(false);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.dual).toBe(false);
    expect(screen.queryByRole("region", { name: "当前天气" })).toBeNull();

    // unavailable=false 不做 1 秒重试，但 15 分钟默认轮询必须在。
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(apiGet).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS - 1000);
    });

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.unavailable).toBe(false);
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather?.locationLabel).toBe("南京");
    expect(r.ctx.pair.boy?.locationLabel).toBe("杭州");
    expect(
      screen.getByRole("group", { name: "切换城市天气" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "南京",
    );
  });

  it("个人模式首屏 204（无数据且 unavailable=false）不开启定时轮询或前台重试", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const r = renderThroughProviders({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "girl",
        personalMode: true,
      }),
      weather: null,
      weatherUnavailable: false,
    });

    expect(r.ctx.personalMode).toBe(true);
    expect(r.ctx.weather).toBeNull();
    expect(r.ctx.disabled).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS * 2);
    });
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(apiGet).not.toHaveBeenCalled();
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.disabled).toBe(false);
  });

  it("身份切换同步聚合标记与 unavailable，不沿用上一身份客户端刷新的状态", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    apiGet.mockResolvedValueOnce(homeWeather());
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: false, personalMode: false }),
      providerProps: { initialWeather: null, unavailable: false },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REFRESH_MS);
    });
    expect(r.ctx.dual).toBe(true);

    const single = weather({ locationLabel: "北京" });
    r.rerenderWith({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "girl",
        personalMode: false,
      }),
      providerProps: { initialWeather: single, unavailable: true },
    });

    expect(r.ctx.unavailable).toBe(true);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.pair).toEqual({ boy: single, girl: null });
    expect(r.ctx.weather).toBe(single);
  });

  it("不使用 IntersectionObserver；paused 只按 document.hidden 同步", () => {
    const ObserverSpy = vi.fn(function MockObserver() {
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    });
    vi.stubGlobal("IntersectionObserver", ObserverSpy);
    const hidden = mockHidden(false);
    const r = renderWeather();

    expect(ObserverSpy).not.toHaveBeenCalled();
    expect(r.ctx.paused).toBe(false);

    hidden.set(true);
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(r.ctx.paused).toBe(true);

    hidden.set(false);
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(r.ctx.paused).toBe(false);
    expect(ObserverSpy).not.toHaveBeenCalled();
  });

  it("页面隐藏时不发起刷新；回前台仅在距上次刷新满 15 分钟时才刷新", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const hidden = mockHidden(false);
    const r = renderWeather({
      providerProps: { initialWeather: weather({ temperatureC: 8.1 }) },
    });
    apiGet.mockResolvedValue(homeWeather(weather({ temperatureC: 10.2 })));

    // 未过期切回前台不刷新。
    now = REFRESH_MS - 1000;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(apiGet).not.toHaveBeenCalled();

    // 隐藏时即使过期也不刷新，paused 同步为 true。
    hidden.set(true);
    now = REFRESH_MS * 2;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(r.ctx.paused).toBe(true);
    expect(apiGet).not.toHaveBeenCalled();

    // 回到前台：过期立即刷新一次并解除 paused。
    hidden.set(false);
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    expect(r.ctx.paused).toBe(false);
    await waitFor(() => expect(r.ctx.weather?.temperatureC).toBe(10.2));

    // 刷新刚完成又收到前台事件：lastRefreshRef 已更新，不重复请求。
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
  });
});

describe("卸载取消、软导航保持与渲染性能", () => {
  it("只在真正卸载时 abort 在途请求；卸载后未完成的定位回调也不再发请求", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const pending = deferred<HomeWeatherData>();
    let signal: AbortSignal | undefined;
    apiGet.mockImplementationOnce(
      (_path: string, init?: { signal?: AbortSignal }) => {
        signal = init?.signal;
        return pending.promise;
      },
    );
    const first = renderWeather({
      providerProps: { initialWeather: weather() },
    });
    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    expect(signal?.aborted).toBe(false);
    first.unmount();
    expect(signal?.aborted).toBe(true);

    // 卸载后即使 promise resolve 也不报错、不写回状态。
    await act(async () => {
      pending.resolve(homeWeather());
      await pending.promise;
    });

    // 定位尚未回调时卸载：浏览器晚到回调不能再发附近请求。
    let savedSuccess:
      | ((position: {
          coords: { latitude: number; longitude: number };
        }) => void)
      | undefined;
    geolocation((success) => {
      savedSuccess = success;
    });
    const second = renderWeather();
    act(() => second.ctx.locate());
    expect(second.ctx.locating).toBe(true);
    second.unmount();

    act(() => {
      savedSuccess?.({
        coords: { latitude: 31.230416, longitude: 121.473701 },
      });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(apiSend).not.toHaveBeenCalled();
  });

  it("模拟软导航更换 children 与全新引用的同内容快照：选择、在途请求、定时器均保持", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const home = homeWeather();
    const inFlight = deferred<HomeWeatherData>();
    let signal: AbortSignal | undefined;
    apiGet.mockImplementationOnce(
      (_path: string, init?: { signal?: AbortSignal }) => {
        signal = init?.signal;
        return inFlight.promise;
      },
    );

    function Consumer({ route }: { route: string }) {
      const { weather: current, slot, source } = useWeather();
      return (
        <p data-testid="page-state">
          {route}:{slot}:{source}:{current?.locationLabel ?? "none"}
        </p>
      );
    }

    const rendered = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
      children: <Consumer route="/" />,
    });

    expect(screen.getByTestId("page-state")).toHaveTextContent(
      "/:boy:default:上海",
    );
    act(() => rendered.ctx.selectSlot("girl"));
    expect(screen.getByTestId("page-state")).toHaveTextContent(
      "/:girl:default:哈尔滨",
    );

    // 切到另一路由前发起一个刷新并留在途中。
    act(() => {
      vi.advanceTimersByTime(REFRESH_MS);
    });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(false);
    const intervalCount = vi.getTimerCount();

    // Next 软导航只替换根布局下的页面 children，同时传入新的 SSR 对象引用。
    const freshHome = homeWeather(
      weather({ locationLabel: "上海", temperatureC: 8.5 }),
      weather({ locationLabel: "哈尔滨", temperatureC: -8 }),
    );
    rendered.rerenderWith({
      providerProps: {
        initialWeather: freshHome.boy,
        initialHome: freshHome,
      },
      children: <Consumer route="/moments" />,
    });

    expect(screen.getByTestId("page-state")).toHaveTextContent(
      "/moments:girl:default:哈尔滨",
    );
    expect(signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(intervalCount);
    expect(rendered.ctx.pair.boy?.locationLabel).toBe("上海");

    // 清理在途请求，避免 fake timers 切回真实定时器后遗留 promise。
    rendered.unmount();
    await act(async () => {
      inFlight.resolve(homeWeather());
      await inFlight.promise;
    });
    expect(signal?.aborted).toBe(true);
  });

  it("Provider 内部 state 变化不重建非消费 children，普通父级重渲染保持 context value 引用稳定", async () => {
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));
    const staticRenders = vi.fn();

    function StaticPanel() {
      staticRenders();
      return <div data-testid="static-panel">静态内容</div>;
    }

    const home = homeWeather();
    const initialChildren = (
      <>
        <StaticPanel />
      </>
    );
    const r = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
      children: initialChildren,
    });
    const panelNode = screen.getByTestId("static-panel");
    expect(staticRenders).toHaveBeenCalledTimes(1);

    const beforeValue = r.ctx;
    act(() => r.ctx.selectSlot("girl"));
    expect(r.ctx.slot).toBe("girl");
    expect(staticRenders).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("static-panel")).toBe(panelNode);

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.source).toBe("nearby");
    expect(staticRenders).toHaveBeenCalledTimes(1);

    // 父级重渲染、快照引用全新但语义不变：context value 引用保持同一对象。
    const untouched = renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
    });
    const stableValue = untouched.ctx;
    untouched.rerenderWith({
      providerProps: {
        initialWeather: weather({ ...home.boy }),
        initialHome: homeWeather({ ...home.boy! }, { ...home.girl! }),
      },
    });
    expect(untouched.ctx).toBe(stableValue);
    expect(untouched.ctx.pair).toBe(stableValue.pair);
    expect(untouched.ctx.weather).toBe(stableValue.weather);
    untouched.unmount();

    // 若 children 引用也不变，Provider 内部 setState 不会重渲染它。
    expect(beforeValue.slot).toBe("boy");
  });

  it("真实按钮交互链路：nearby 提示、切城与 selectSlot 同步到 DOM 消费者", async () => {
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));
    const home = homeWeather();

    function Card() {
      const {
        weather: current,
        labels,
        names,
        slot,
        source,
        message,
        selectSlot,
        locate,
        returnToCity,
      } = useWeather();
      return (
        <section aria-label="测试天气卡">
          <p data-testid="place">{current?.locationLabel}</p>
          <p data-testid="mode">{source}</p>
          <p data-testid="cities">
            {names.boy}:{labels.boy} / {names.girl}:{labels.girl}
          </p>
          <p data-testid="slot">{slot}</p>
          {message ? <p role="status">{message}</p> : null}
          <button type="button" onClick={() => selectSlot("girl")}>
            女生城市
          </button>
          <button type="button" onClick={locate}>
            附近天气
          </button>
          <button type="button" onClick={returnToCity}>
            返回城市
          </button>
        </section>
      );
    }

    renderWeather({
      providerProps: { initialWeather: home.boy, initialHome: home },
      children: <Card />,
    });

    expect(screen.getByTestId("place")).toHaveTextContent("上海");
    fireEvent.click(screen.getByRole("button", { name: "女生城市" }));
    expect(screen.getByTestId("place")).toHaveTextContent("哈尔滨");
    expect(screen.getByTestId("slot")).toHaveTextContent("girl");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "附近天气" }));
      await Promise.resolve();
    });
    expect(screen.getByTestId("place")).toHaveTextContent("附近");
    expect(screen.getByTestId("mode")).toHaveTextContent("nearby");

    fireEvent.click(screen.getByRole("button", { name: "返回城市" }));
    expect(screen.getByTestId("place")).toHaveTextContent("哈尔滨");
    expect(screen.getByTestId("mode")).toHaveTextContent("default");
  });
});

describe("身份变化与 SSR 快照同步", () => {
  it("退出登录（已登录 -> 匿名）清除 nearby/grid/message 并回匿名 boy 槽位，旧请求被中止", async () => {
    const home = homeWeather();
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValueOnce(weather({ locationLabel: "附近" }));
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });
    expect(r.ctx.slot).toBe("girl");

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.source).toBe("nearby");
    expect(r.ctx.message).not.toBeNull();

    // 附近模式下发起的慢刷新也留在途中，退出时必须被取消且不能回写。
    const slowNearby = deferred<WeatherData>();
    let slowSignal: AbortSignal | undefined;
    apiSend.mockImplementationOnce(
      (_path: string, _body: unknown, init?: { signal?: AbortSignal }) => {
        slowSignal = init?.signal;
        return slowNearby.promise;
      },
    );
    now = REFRESH_MS;
    act(() => {
      fireEvent(document, new Event("visibilitychange"));
    });
    await waitFor(() => expect(apiSend).toHaveBeenCalledTimes(2));
    expect(slowSignal?.aborted).toBe(false);

    r.rerenderWith({
      bootstrap: makeBootstrap({ authenticated: false }),
      providerProps: {
        initialWeather: home.boy,
        initialHome: home,
      },
    });

    expect(r.ctx.source).toBe("default");
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.weather).toBe(home.boy);
    expect(r.ctx.message).toBeNull();
    expect(r.ctx.locating).toBe(false);
    expect(slowSignal?.aborted).toBe(true);

    // 晚到的旧附近响应不能覆盖匿名默认天气。
    await act(async () => {
      slowNearby.resolve(weather({ locationLabel: "旧用户附近" }));
      await slowNearby.promise;
    });
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.source).toBe("default");
  });

  it("匿名登录为 girl 或切换不同用户时也清除附近并回新身份默认槽位", async () => {
    const home = homeWeather();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(weather({ locationLabel: "附近" }));
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: false }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    expect(r.ctx.source).toBe("nearby");

    r.rerenderWith({
      bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
    });
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather?.locationLabel).toBe("哈尔滨");
    expect(r.ctx.message).toBeNull();

    // 同一登录态内的普通重渲染不会触发身份重置。
    act(() => r.ctx.selectSlot("boy"));
    r.rerenderWith({
      bootstrap: makeBootstrap({ authenticated: true, role: "girl" }),
    });
    expect(r.ctx.slot).toBe("boy");
  });

  it("用户未主动选择时：相同语义新引用不重置，真实快照内容变化同步 pair/labels/slot/weather", () => {
    const home = homeWeather();
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "boy" }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });
    const beforePair = r.ctx.pair;
    const beforeWeather = r.ctx.weather;
    const beforeValue = r.ctx;

    r.rerenderWith({
      providerProps: {
        initialWeather: weather({ ...home.boy! }),
        initialHome: homeWeather({ ...home.boy! }, { ...home.girl! }),
      },
    });
    expect(r.ctx.pair).toBe(beforePair);
    expect(r.ctx.weather).toBe(beforeWeather);
    expect(r.ctx).toBe(beforeValue);

    r.rerenderWith({
      providerProps: {
        initialWeather: null,
        initialHome: homeWeather(
          weather({ locationLabel: "杭州", temperatureC: 15 }),
          weather({ locationLabel: "苏州", temperatureC: 14 }),
        ),
      },
    });
    expect(r.ctx.labels).toEqual({ boy: "杭州", girl: "苏州" });
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.weather?.locationLabel).toBe("杭州");
    expect(r.ctx.weather?.temperatureC).toBe(15);
    expect(r.ctx.pair.girl?.locationLabel).toBe("苏州");
  });

  it("用户主动切城后，普通 RSC 快照重渲染（新引用与新温度）不抢回身份默认槽位", () => {
    const home = homeWeather();
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "boy" }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    act(() => r.ctx.selectSlot("girl"));
    expect(r.ctx.slot).toBe("girl");

    // 先只有引用变化：完全不动状态。
    const selectedWeather = r.ctx.weather;
    r.rerenderWith({
      providerProps: {
        initialWeather: home.boy,
        initialHome: homeWeather({ ...home.boy! }, { ...home.girl! }),
      },
    });
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather).toBe(selectedWeather);

    // 再有内容更新：槽位仍是 girl，girl 默认天气同步到新快照。
    r.rerenderWith({
      providerProps: {
        initialWeather: home.boy,
        initialHome: homeWeather(
          weather({ locationLabel: "上海", temperatureC: 30 }),
          weather({ locationLabel: "哈尔滨", temperatureC: -12 }),
        ),
      },
    });
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.source).toBe("default");
    expect(r.ctx.weather?.locationLabel).toBe("哈尔滨");
    expect(r.ctx.weather?.temperatureC).toBe(-12);
    expect(r.ctx.pair.boy?.temperatureC).toBe(30);
  });

  it("用户定位到附近后，RSC 快照更新只刷新后台默认 pair，不覆盖附近天气与来源", async () => {
    const home = homeWeather();
    geolocation((success) =>
      success({ coords: { latitude: 31.230416, longitude: 121.473701 } }),
    );
    apiSend.mockResolvedValue(
      weather({ locationLabel: "附近", temperatureC: 20 }),
    );
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "boy" }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    await act(async () => {
      r.ctx.locate();
      await Promise.resolve();
    });
    const nearbyWeather = r.ctx.weather;

    r.rerenderWith({
      providerProps: {
        initialWeather: weather({ temperatureC: 16.5 }),
        initialHome: homeWeather(
          weather({ locationLabel: "上海", temperatureC: 16.5 }),
          home.girl,
        ),
      },
    });

    expect(r.ctx.source).toBe("nearby");
    expect(r.ctx.weather).toBe(nearbyWeather);
    expect(r.ctx.weather?.locationLabel).toBe("附近");
    expect(r.ctx.pair.boy?.temperatureC).toBe(16.5);

    // returnToCity 使用同步后的最新 pair。
    act(() => r.ctx.returnToCity());
    expect(r.ctx.weather?.temperatureC).toBe(16.5);
    expect(r.ctx.source).toBe("default");
  });

  it("个人模式切换会同步 dual 与槽位回退，不遗留上一模式的双城选择", () => {
    const home = homeWeather();
    const r = renderWeather({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "girl",
        personalMode: false,
      }),
      providerProps: { initialWeather: home.girl, initialHome: home },
    });
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.slot).toBe("girl");

    act(() => r.ctx.selectSlot("girl"));
    r.rerenderWith({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "girl",
        personalMode: true,
      }),
    });
    expect(r.ctx.personalMode).toBe(true);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.slot).toBe("boy");

    r.rerenderWith({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "girl",
        personalMode: false,
      }),
    });
    expect(r.ctx.personalMode).toBe(false);
    expect(r.ctx.dual).toBe(true);
  });

  it("个人模式切换即使 userTouched=true 也重新按 firstSlot 选槽，之后普通 RSC 更新仍尊重选择", () => {
    const home = homeWeather();
    const r = renderWeather({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "boy",
        personalMode: false,
      }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });
    expect(r.ctx.slot).toBe("boy");

    // 手动选到 girl：userTouched=true，普通 RSC 温度更新不应抢走 girl。
    act(() => r.ctx.selectSlot("girl"));
    expect(r.ctx.slot).toBe("girl");
    r.rerenderWith({
      providerProps: {
        initialWeather: home.boy,
        initialHome: homeWeather(
          home.boy,
          weather({ ...home.girl!, temperatureC: -10 }),
        ),
      },
    });
    expect(r.ctx.slot).toBe("girl");

    // 切到个人模式：即使 userTouched=true，也必须按个人模式 firstSlot 回到 boy。
    r.rerenderWith({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "boy",
        personalMode: true,
      }),
    });
    expect(r.ctx.personalMode).toBe(true);
    expect(r.ctx.dual).toBe(false);
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.weather?.locationLabel).toBe("上海");

    // 个人模式内再次手动选 girl，再切回双人模式：角色 boy 的 firstSlot 为 boy，同样覆盖 userTouched。
    act(() => r.ctx.selectSlot("girl"));
    expect(r.ctx.slot).toBe("girl");
    r.rerenderWith({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "boy",
        personalMode: false,
      }),
    });
    expect(r.ctx.personalMode).toBe(false);
    expect(r.ctx.dual).toBe(true);
    expect(r.ctx.slot).toBe("boy");

    // 个人模式变化后 userTouched 仍有效：普通 RSC 更新继续尊重用户随后的选择。
    act(() => r.ctx.selectSlot("girl"));
    r.rerenderWith({
      providerProps: {
        initialWeather: home.boy,
        initialHome: homeWeather(
          weather({ ...home.boy!, temperatureC: 20 }),
          weather({ ...home.girl!, temperatureC: -6 }),
        ),
      },
    });
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather?.temperatureC).toBe(-6);
  });

  it("开启个人模式且 boy 为 null 时即使 userTouched=true 也回退 firstSlot 到 girl", () => {
    const home = homeWeather();
    const r = renderWeather({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "boy",
        personalMode: false,
      }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });
    act(() => r.ctx.selectSlot("girl"));
    expect(r.ctx.slot).toBe("girl");

    r.rerenderWith({
      bootstrap: makeBootstrap({
        authenticated: true,
        role: "boy",
        personalMode: true,
      }),
      providerProps: {
        initialWeather: null,
        initialHome: {
          ...homeWeather(null, home.girl),
          boyCity: "上海",
          girlCity: "哈尔滨",
        },
      },
    });

    expect(r.ctx.personalMode).toBe(true);
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather?.locationLabel).toBe("哈尔滨");
  });

  it("普通 RSC 更新尊重 userTouched 选择，但当前 slot 在新 pair 中为 null 时回退 firstSlot", () => {
    const home = homeWeather();
    const r = renderWeather({
      bootstrap: makeBootstrap({ authenticated: true, role: "boy" }),
      providerProps: { initialWeather: home.boy, initialHome: home },
    });

    act(() => r.ctx.selectSlot("girl"));
    expect(r.ctx.slot).toBe("girl");

    // girl 仍有数据：即使新 pair 温度变化也保持 girl。
    r.rerenderWith({
      providerProps: {
        initialWeather: home.boy,
        initialHome: homeWeather(
          home.boy,
          weather({ ...home.girl!, temperatureC: -15 }),
        ),
      },
    });
    expect(r.ctx.slot).toBe("girl");
    expect(r.ctx.weather?.temperatureC).toBe(-15);

    // 新 pair 中 girl 变 null、boy 可用：回退 firstSlot 到 boy。
    const girlCity = r.ctx.labels.girl;
    r.rerenderWith({
      providerProps: {
        initialWeather: home.boy,
        initialHome: {
          ...homeWeather(home.boy, null),
          boyCity: "上海",
          girlCity,
        },
      },
    });
    expect(r.ctx.slot).toBe("boy");
    expect(r.ctx.weather?.locationLabel).toBe("上海");
    expect(r.ctx.pair.girl).toBeNull();
    expect(r.ctx.labels.boy).toBe("上海");
    expect(r.ctx.disabled).toBe(false);
  });
});
