"use client";

import { AnimatePresence, useReducedMotion } from "motion/react";
import { useState } from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { useWeather } from "./weather-context";
import { WeatherCloudShadow } from "./weather-cloud-shadow";
import { WeatherGroundImpacts } from "./weather-ground-impacts";
import { WeatherRainGlass } from "./weather-rain-glass";
import { WeatherScene } from "./weather-scene";
import { isCloudShadowActive, isRainLayerActive } from "./weather-motion";

/**
 * 全站唯一固定天气背景层，只渲染至多一个 WeatherScene。
 * 雨/雷暴且允许动态效果时在场景之后按 scene -> ground -> glass 顺序追加地面撞击层与近景玻璃雨滴层
 * （均为背景容器内的同级直系节点，不产生第二个场景）。
 * SSR/未水合只输出静态剪影场景，不输出 ground/glass；水合后首次激活直接显示，
 * 后续雨↔非雨由 AnimatePresence 按共享 RAIN_LAYER_FADE 交叉淡化，退出保留旧天气 data-*。
 * 阴天且允许动态效果时，在背景容器之后再挂一块云影层（.weather-cloud-shadow，fixed、z-index 0），
 * 压在天空之上、站点内容之下，同样由 AnimatePresence 交叉淡化；SSR 与减少动态效果时不输出。
 * 背景容器对读屏隐藏且不接收指针事件；附近天气的返回入口放在它之外的同级控件层，
 * 且只在水合完成后出现，避免无 JavaScript 时留下点不动的按钮。
 */
export function WeatherBackdrop() {
  const { weather, paused, source, returnToCity } = useWeather();
  const hydrated = useHydrated();
  const reducedPreference = useReducedMotion() ?? false;
  const reduced = hydrated && reducedPreference;
  const showRainEffects = isRainLayerActive(weather, { hydrated, reduced });
  const showCloudShadow = isCloudShadowActive(weather, { hydrated, reduced });
  const rainCycle = useLayerCycle(showRainEffects);
  const cloudCycle = useLayerCycle(showCloudShadow);

  return (
    <>
      <div
        className="weather-backdrop pointer-events-none fixed"
        aria-hidden="true"
        data-weather-source={source}
      >
        {weather ? <WeatherScene weather={weather} paused={paused} /> : null}
        <AnimatePresence initial={false} mode="sync">
          {showRainEffects && weather ? (
            <WeatherGroundImpacts
              key="weather-ground-impacts"
              weather={weather}
              paused={paused}
              fadeOnMount={rainCycle.fadeIn}
            />
          ) : null}
          {showRainEffects && weather ? (
            <WeatherRainGlass
              key="weather-rain-glass"
              weather={weather}
              paused={paused}
              fadeOnMount={rainCycle.fadeIn}
            />
          ) : null}
        </AnimatePresence>
      </div>
      <AnimatePresence initial={false} mode="sync">
        {showCloudShadow && weather ? (
          <WeatherCloudShadow
            key="weather-cloud-shadow"
            weather={weather}
            paused={paused}
            fadeOnMount={cloudCycle.fadeIn}
          />
        ) : null}
      </AnimatePresence>
      {hydrated && source === "nearby" ? (
        <div className="weather-backdrop-controls pointer-events-none fixed">
          <button
            type="button"
            className="weather-nearby-exit pointer-events-auto min-h-11 min-w-11"
            onClick={() => returnToCity()}
          >
            附近天气 · 返回城市
          </button>
        </div>
      ) : null}
    </>
  );
}

// AnimatePresence 在 SSR 时为空挂载，自身 initial={false} 管不到水合后的首次子节点入场，
// 因此用跨激活周期保留的 fadeIn 显式控制：首次激活 initial=false 直接显示，后续激活才从 0 淡入。
function useLayerCycle(active: boolean) {
  const [cycle, setCycle] = useState(() => ({
    active,
    hasActivated: active,
    fadeIn: false,
  }));
  if (active !== cycle.active) {
    setCycle({
      active,
      hasActivated: cycle.hasActivated || active,
      fadeIn: active ? cycle.hasActivated : cycle.fadeIn,
    });
  }
  return cycle;
}
