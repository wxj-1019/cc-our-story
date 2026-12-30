"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type ReactNode,
} from "react";
import { ApiError } from "@/lib/api-error";
import { apiGet, apiSend } from "@/lib/client-api";
import type { HomeWeatherData, WeatherData } from "@/lib/api-types";
import { useBootstrap } from "@/lib/providers";

const REFRESH_MS = 15 * 60 * 1000;
const UNAVAILABLE_RETRY_MS = 1000;
const POSITION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 8000,
  maximumAge: REFRESH_MS,
};

type Coordinates = { latitude: number; longitude: number };

export type WeatherSlot = "boy" | "girl";
export type WeatherPair = Record<WeatherSlot, WeatherData | null>;
export type WeatherSource = "default" | "nearby";

export type WeatherContextValue = {
  weather: WeatherData | null;
  pair: WeatherPair;
  labels: Record<WeatherSlot, string>;
  names: Record<WeatherSlot, string>;
  slot: WeatherSlot;
  source: WeatherSource;
  locating: boolean;
  message: string | null;
  disabled: boolean;
  unavailable: boolean;
  personalMode: boolean;
  dual: boolean;
  paused: boolean;
  selectSlot(slot: WeatherSlot): void;
  locate(): void;
  returnToCity(): void;
};

type WeatherProviderProps = {
  initialWeather?: WeatherData | null;
  initialHome?: HomeWeatherData;
  unavailable?: boolean;
  children: ReactNode;
};

/** 兼容当前 Bootstrap 结构以及 providers/layout 层可能拍平或补充到引导数据上的字段。 */
type BootstrapWeatherShape = {
  authenticated?: boolean;
  role?: string | null;
  personalMode?: boolean;
  boyName?: string | null;
  girlName?: string | null;
  user?: {
    id?: number;
    userName?: string;
    role?: string | null;
  } | null;
  site?: {
    personalMode?: boolean;
    boyName?: string | null;
    girlName?: string | null;
  } | null;
};

type SyncInputs = {
  identityKey: string;
  signature: string;
  personalMode: boolean;
  preferredSlot: WeatherSlot;
  initialWeather: WeatherData | null;
  initialHome: HomeWeatherData | undefined;
  unavailable: boolean;
};

type CoreState = {
  identityKey: string;
  signature: string;
  personalMode: boolean;
  pair: WeatherPair;
  labels: Record<WeatherSlot, string>;
  slot: WeatherSlot;
  source: WeatherSource;
  grid: Coordinates | null;
  /** nearby 模式下的天气；default 模式下当前天气恒为 pair[slot]。 */
  nearbyWeather: WeatherData | null;
  locating: boolean;
  message: string | null;
  disabled: boolean;
  /** 当前数据源是否包含聚合 HomeWeatherData（SSR initialHome 或成功的聚合 refresh）。 */
  hasHomeData: boolean;
  unavailable: boolean;
  /** 用户主动切城/定位/返回后为 true：普通 RSC 快照更新不能把他抢回身份默认槽位。 */
  userTouched: boolean;
};

const WeatherContext = createContext<WeatherContextValue | null>(null);

function nonEmpty(value: string | null | undefined): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function coarse(value: number) {
  const rounded = Number(value.toFixed(1));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function buildPair(
  initialWeather: WeatherData | null,
  initialHome: HomeWeatherData | undefined,
): WeatherPair {
  return initialHome !== undefined
    ? { boy: initialHome.boy, girl: initialHome.girl }
    : { boy: initialWeather, girl: null };
}

function buildLabels(
  initialWeather: WeatherData | null,
  initialHome: HomeWeatherData | undefined,
): Record<WeatherSlot, string> {
  return {
    boy: initialHome?.boyCity ?? initialWeather?.locationLabel ?? "",
    girl: initialHome?.girlCity ?? "",
  };
}

function firstSlot(
  pair: WeatherPair,
  preferred: WeatherSlot,
  personalMode: boolean,
): WeatherSlot {
  if (personalMode) {
    return pair.boy ? "boy" : pair.girl ? "girl" : "boy";
  }
  if (pair[preferred]) return preferred;
  return pair.boy ? "boy" : pair.girl ? "girl" : preferred;
}

/** 只提取影响天气展示的语义字段；对象引用每次变化不应触发状态重置。 */
function weatherKey(w: WeatherData | null) {
  if (!w) return null;
  return [
    w.locationLabel,
    Number(w.temperatureC),
    Number(w.apparentTemperatureC),
    w.humidityPercent,
    Number(w.windSpeedKph),
    w.wmoCode,
    w.condition,
    w.conditionText,
    w.intensity,
    w.isDay,
    w.observedAt,
    w.observedAtText,
    w.fetchedAt,
    w.stale,
    w.ambientEnabled,
    w.animationIntensity,
    w.nearbyEnabled,
    w.ok,
  ];
}

function snapshotSignature(
  initialWeather: WeatherData | null,
  initialHome: HomeWeatherData | undefined,
  unavailable: boolean,
): string {
  if (initialHome !== undefined) {
    return JSON.stringify([
      "home",
      unavailable,
      initialHome.boyCity,
      initialHome.girlCity,
      initialHome.ok,
      weatherKey(initialHome.boy),
      weatherKey(initialHome.girl),
      weatherKey(initialWeather),
    ]);
  }
  return JSON.stringify(["single", unavailable, weatherKey(initialWeather)]);
}

/**
 * 纯函数投影：在渲染期间把身份/语义快照变化折叠进当前状态，无需 effect 二次渲染。
 * 身份变化（含退出）直接丢弃附近天气、grid、message，并从当前快照回身份默认槽位；
 * 同一身份下 RSC 天气/unavailable 快照变化时以新快照重建 pair，并同步 hasHomeData/unavailable；
 * 仅 personalMode 变化或早退时保留当前 pair（含客户端 refresh 结果），只同步模式、槽位与既有标记。
 */
function projectCore(state: CoreState, inputs: SyncInputs): CoreState {
  const sameIdentity = state.identityKey === inputs.identityKey;

  if (!sameIdentity) {
    const pair = buildPair(inputs.initialWeather, inputs.initialHome);
    const labels = buildLabels(inputs.initialWeather, inputs.initialHome);
    return {
      identityKey: inputs.identityKey,
      signature: inputs.signature,
      personalMode: inputs.personalMode,
      pair,
      labels,
      slot: firstSlot(pair, inputs.preferredSlot, inputs.personalMode),
      source: "default",
      grid: null,
      nearbyWeather: null,
      locating: false,
      message: null,
      disabled: false,
      hasHomeData: inputs.initialHome !== undefined,
      unavailable: inputs.unavailable,
      userTouched: false,
    };
  }

  const rscSnapshotChanged = state.signature !== inputs.signature;
  const personalModeChanged = state.personalMode !== inputs.personalMode;
  if (!rscSnapshotChanged && !personalModeChanged) {
    return state;
  }

  if (!rscSnapshotChanged) {
    return {
      ...state,
      personalMode: inputs.personalMode,
      slot: firstSlot(state.pair, inputs.preferredSlot, inputs.personalMode),
      disabled: state.pair.boy || state.pair.girl ? false : state.disabled,
    };
  }

  const pair = buildPair(inputs.initialWeather, inputs.initialHome);
  const labels = buildLabels(inputs.initialWeather, inputs.initialHome);
  const slot =
    personalModeChanged || !state.userTouched || !pair[state.slot]
      ? firstSlot(pair, inputs.preferredSlot, inputs.personalMode)
      : state.slot;

  return {
    ...state,
    signature: inputs.signature,
    personalMode: inputs.personalMode,
    pair,
    labels,
    slot,
    hasHomeData: inputs.initialHome !== undefined,
    unavailable: inputs.unavailable,
    disabled: pair.boy || pair.girl ? false : state.disabled,
  };
}

function subscribeVisibility(onStoreChange: () => void) {
  document.addEventListener("visibilitychange", onStoreChange);
  return () => document.removeEventListener("visibilitychange", onStoreChange);
}

function getHiddenSnapshot() {
  return document.hidden;
}

function getServerPausedSnapshot() {
  return false;
}

/**
 * 全站唯一的天气状态源：挂在根布局，跨软导航保持槽位、附近天气与在途请求。
 * 不渲染视觉节点，只向消费者广播共享状态和操作。
 */
export function WeatherProvider({
  initialWeather = null,
  initialHome,
  unavailable: initialUnavailable = false,
  children,
}: WeatherProviderProps): JSX.Element {
  const bootstrap = useBootstrap();
  const b = bootstrap as unknown as BootstrapWeatherShape;

  const authenticated =
    typeof b.authenticated === "boolean" ? b.authenticated : Boolean(b.user);
  const rawRole = authenticated ? nonEmpty(b.user?.role ?? b.role) : undefined;
  const preferredSlot: WeatherSlot = rawRole === "girl" ? "girl" : "boy";
  const personalMode =
    typeof b.personalMode === "boolean"
      ? b.personalMode
      : b.site?.personalMode === true;
  const boyName = nonEmpty(b.boyName) ?? nonEmpty(b.site?.boyName) ?? "男生";
  const girlName = nonEmpty(b.girlName) ?? nonEmpty(b.site?.girlName) ?? "女生";
  const identityKey = authenticated
    ? `user:${b.user?.id ?? b.user?.userName ?? ""}:${rawRole ?? ""}`
    : "anonymous";
  const signature = snapshotSignature(
    initialWeather,
    initialHome,
    initialUnavailable,
  );

  const inputs: SyncInputs = {
    identityKey,
    signature,
    personalMode,
    preferredSlot,
    initialWeather,
    initialHome,
    unavailable: initialUnavailable,
  };

  const [core, setCore] = useState<CoreState>(() => {
    const pair = buildPair(initialWeather, initialHome);
    const initialSlot = firstSlot(pair, preferredSlot, personalMode);
    return {
      identityKey,
      signature,
      personalMode,
      pair,
      labels: buildLabels(initialWeather, initialHome),
      slot: initialSlot,
      source: "default",
      grid: null,
      nearbyWeather: null,
      locating: false,
      message: null,
      disabled: false,
      hasHomeData: initialHome !== undefined,
      unavailable: initialUnavailable,
      userTouched: false,
    };
  });

  const view = projectCore(core, inputs);
  const dual = !view.personalMode && view.hasHomeData;
  const unavailable = view.unavailable;
  const weather =
    view.source === "nearby" ? view.nearbyWeather : view.pair[view.slot];
  const hasWeather = weather !== null;
  // 全站固定背景只按 document.hidden 暂停；SSR/水合首帧为 false，随后与真实可见性同步。
  const paused = useSyncExternalStore(
    subscribeVisibility,
    getHiddenSnapshot,
    getServerPausedSnapshot,
  );

  const inputsRef = useRef(inputs);
  useEffect(() => {
    inputsRef.current = inputs;
  });

  const requestRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const locatingRef = useRef(false);
  const lastRefreshRef = useRef(0);

  // 身份变化只做外部副作用（作废并中止旧请求）；状态本身已由 projectCore 在渲染时同步。
  const prevIdentityRef = useRef(identityKey);
  useEffect(() => {
    if (prevIdentityRef.current === identityKey) return;
    prevIdentityRef.current = identityKey;
    requestRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    locatingRef.current = false;
    lastRefreshRef.current = Date.now();
  }, [identityKey]);

  const isCurrent = useCallback((id: number) => requestRef.current === id, []);
  const clearWeather = useCallback(() => {
    locatingRef.current = false;
    setCore((prev) => {
      const base = projectCore(prev, inputsRef.current);
      return {
        ...base,
        pair: { boy: null, girl: null },
        labels: { boy: "", girl: "" },
        nearbyWeather: null,
        source: "default",
        grid: null,
        message: null,
        locating: false,
        disabled: true,
        hasHomeData: false,
        unavailable: false,
      };
    });
  }, []);

  const refresh = useCallback(async () => {
    if (locatingRef.current || document.hidden) return;
    if (view.source === "nearby" && (!weather || !view.grid)) return;
    const nearbyGrid = view.source === "nearby" ? view.grid : null;
    const id = ++requestRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const startedIdentity = inputs.identityKey;
    try {
      if (nearbyGrid) {
        const next = await apiSend<WeatherData>(
          "/api/v1/weather/nearby",
          nearbyGrid,
          { signal: controller.signal },
        );
        if (!isCurrent(id)) return;
        setCore((prev) => {
          const base = projectCore(prev, inputsRef.current);
          if (base.identityKey !== startedIdentity) return prev;
          return { ...base, nearbyWeather: next };
        });
      } else {
        const next = await apiGet<HomeWeatherData | undefined>(
          "/api/v1/weather",
          { signal: controller.signal },
        );
        if (!isCurrent(id)) return;
        if (!next) {
          clearWeather();
          return;
        }
        setCore((prev) => {
          const base = projectCore(prev, inputsRef.current);
          if (base.identityKey !== startedIdentity) return prev;
          const nextPair = { boy: next.boy, girl: next.girl };
          return {
            ...base,
            pair: nextPair,
            labels: { boy: next.boyCity, girl: next.girlCity },
            slot: nextPair[base.slot]
              ? base.slot
              : firstSlot(
                  nextPair,
                  inputsRef.current.preferredSlot,
                  base.personalMode,
                ),
            disabled: false,
            hasHomeData: true,
            unavailable: false,
          };
        });
      }
    } catch (error) {
      if (isCurrent(id) && error instanceof ApiError && error.status === 404) {
        if (nearbyGrid) {
          setCore((prev) => {
            const base = projectCore(prev, inputsRef.current);
            if (base.identityKey !== startedIdentity) return prev;
            return {
              ...base,
              source: "default",
              grid: null,
              nearbyWeather: null,
              message: "附近天气当前未开启，已返回默认城市。",
              locating: false,
              disabled: false,
            };
          });
        } else {
          locatingRef.current = false;
          setCore((prev) => {
            const base = projectCore(prev, inputsRef.current);
            if (base.identityKey !== startedIdentity) return prev;
            return {
              ...base,
              pair: { boy: null, girl: null },
              labels: { boy: "", girl: "" },
              nearbyWeather: null,
              source: "default",
              grid: null,
              message: null,
              locating: false,
              disabled: true,
              hasHomeData: false,
              unavailable: false,
            };
          });
        }
      }
      // 其他自动刷新失败或主动取消保留现有天气，不新增读屏播报。
    } finally {
      if (isCurrent(id)) lastRefreshRef.current = Date.now();
    }
  }, [
    clearWeather,
    inputs.identityKey,
    isCurrent,
    view.grid,
    view.source,
    weather,
  ]);

  // 定时器与回前台监听始终调用最新的 refresh，但自身只在轮询开关变化时重绑，避免切城重置计时。
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    lastRefreshRef.current = Date.now();
    // disabled（客户端 204/404）保持停止；个人模式无数据且非 unavailable 也停止。
    // 双人模式即使首屏 204（无数据、非 unavailable）也保留默认轮询，等待管理员开启后恢复。
    if (view.disabled || (!hasWeather && !unavailable && view.personalMode))
      return;
    const timer = window.setInterval(
      () => void refreshRef.current(),
      REFRESH_MS,
    );
    // SSR unavailable 时先退避约 1 秒做一次性尽快重试；失败不重排自身，交给后续定时/回前台。
    const retryTimer = unavailable
      ? window.setTimeout(() => void refreshRef.current(), UNAVAILABLE_RETRY_MS)
      : null;
    const onVisible = () => {
      if (
        !document.hidden &&
        Date.now() - lastRefreshRef.current >= REFRESH_MS
      ) {
        void refreshRef.current();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [view.disabled, view.personalMode, hasWeather, unavailable]);

  // 请求取消只在 Provider 真正卸载时执行；软导航换 children、快照同步都不 abort。
  useEffect(() => {
    const requests = requestRef;
    const aborts = abortRef;
    return () => {
      requests.current++;
      aborts.current?.abort();
      locatingRef.current = false;
    };
  }, []);

  const selectSlot = useCallback(
    (nextSlot: WeatherSlot) => {
      // default 下重复点击当前城市是无效操作；nearby 下即使同城也要返回默认城市。
      if (nextSlot === view.slot && view.source === "default") return;
      requestRef.current++;
      abortRef.current?.abort();
      locatingRef.current = false;
      lastRefreshRef.current = Date.now();
      setCore((prev) => {
        const base = projectCore(prev, inputsRef.current);
        if (nextSlot === base.slot && base.source === "default") return base;
        return {
          ...base,
          slot: nextSlot,
          source: "default",
          grid: null,
          nearbyWeather: null,
          message: null,
          locating: false,
          disabled: false,
          userTouched: true,
        };
      });
    },
    [view.slot, view.source],
  );

  const returnToCity = useCallback(() => {
    requestRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    locatingRef.current = false;
    lastRefreshRef.current = Date.now();
    setCore((prev) => {
      const base = projectCore(prev, inputsRef.current);
      return {
        ...base,
        source: "default",
        grid: null,
        nearbyWeather: null,
        message: null,
        locating: false,
        disabled: false,
        userTouched: true,
      };
    });
  }, []);

  const locate = useCallback(() => {
    if (locatingRef.current) return;
    if (!navigator.geolocation) {
      setCore((prev) => {
        const base = projectCore(prev, inputsRef.current);
        return {
          ...base,
          message: "这个浏览器不支持定位，继续显示当前城市。",
        };
      });
      return;
    }

    const id = ++requestRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    locatingRef.current = true;
    const startedIdentity = inputs.identityKey;
    setCore((prev) => {
      const base = projectCore(prev, inputsRef.current);
      return {
        ...base,
        locating: true,
        message: null,
        userTouched: true,
      };
    });

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!isCurrent(id)) return;
        const nextGrid = {
          latitude: coarse(position.coords.latitude),
          longitude: coarse(position.coords.longitude),
        };
        void (async () => {
          try {
            const next = await apiSend<WeatherData>(
              "/api/v1/weather/nearby",
              nextGrid,
              { signal: controller.signal },
            );
            if (!isCurrent(id)) return;
            lastRefreshRef.current = Date.now();
            setCore((prev) => {
              const base = projectCore(prev, inputsRef.current);
              if (base.identityKey !== startedIdentity) return prev;
              return {
                ...base,
                nearbyWeather: next,
                grid: nextGrid,
                source: "nearby",
                message: "已切换到附近天气；点击城市可以返回。",
              };
            });
          } catch (error) {
            if (
              !isCurrent(id) ||
              (error instanceof DOMException && error.name === "AbortError")
            )
              return;
            if (error instanceof ApiError && error.status === 404) {
              locatingRef.current = false;
              setCore((prev) => {
                const base = projectCore(prev, inputsRef.current);
                if (base.identityKey !== startedIdentity) return prev;
                return {
                  ...base,
                  source: "default",
                  grid: null,
                  nearbyWeather: null,
                  message: "附近天气当前未开启，已返回默认城市。",
                  locating: false,
                  disabled: false,
                };
              });
              return;
            }
            setCore((prev) => {
              const base = projectCore(prev, inputsRef.current);
              if (base.identityKey !== startedIdentity) return prev;
              return {
                ...base,
                message:
                  error instanceof ApiError && error.status === 429
                    ? error.message
                    : "附近天气暂时不可用，继续显示当前城市。",
              };
            });
          } finally {
            if (isCurrent(id)) {
              locatingRef.current = false;
              setCore((prev) => {
                const base = projectCore(prev, inputsRef.current);
                if (base.identityKey !== startedIdentity) return prev;
                return { ...base, locating: false };
              });
            }
          }
        })();
      },
      (error) => {
        if (!isCurrent(id)) return;
        locatingRef.current = false;
        setCore((prev) => {
          const base = projectCore(prev, inputsRef.current);
          if (base.identityKey !== startedIdentity) return prev;
          return {
            ...base,
            locating: false,
            message:
              error.code === 1
                ? "没有获得定位权限，继续显示当前城市。"
                : error.code === 3
                  ? "定位超时，继续显示当前城市。"
                  : "暂时无法确定位置，继续显示当前城市。",
          };
        });
      },
      POSITION_OPTIONS,
    );
  }, [inputs.identityKey, isCurrent]);

  const names = useMemo(
    () => ({ boy: boyName, girl: girlName }),
    [boyName, girlName],
  );

  const value = useMemo<WeatherContextValue>(
    () => ({
      weather,
      pair: view.pair,
      labels: view.labels,
      names,
      slot: view.slot,
      source: view.source,
      locating: view.locating,
      message: view.message,
      disabled: view.disabled,
      unavailable,
      personalMode,
      dual,
      paused,
      selectSlot,
      locate,
      returnToCity,
    }),
    [
      weather,
      view.pair,
      view.labels,
      names,
      view.slot,
      view.source,
      view.locating,
      view.message,
      view.disabled,
      unavailable,
      personalMode,
      dual,
      paused,
      selectSlot,
      locate,
      returnToCity,
    ],
  );

  return <WeatherContext value={value}>{children}</WeatherContext>;
}

export function useWeather(): WeatherContextValue {
  const value = use(WeatherContext);
  if (!value) {
    throw new Error("useWeather 必须在 WeatherProvider 内使用");
  }
  return value;
}

/** 可选天气上下文：卡片壳等可在无 Provider 环境安全降级为 null，不抛错。 */
export function useOptionalWeather(): WeatherContextValue | null {
  return use(WeatherContext);
}
