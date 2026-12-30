"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { WeatherData } from "@/lib/api-types";
import { useHydrated } from "@/lib/use-hydrated";
import { useOptionalWeather } from "./weather-context";
import { WeatherCardFaceRain } from "./weather-card-face-rain";
import { WeatherCardRain } from "./weather-card-rain";
import { RAIN_LAYER_FADE, isRainLayerActive } from "./weather-motion";
import { windVariables } from "./weather-scene";

/** 只有精确指针（鼠标 / 触控板）才有「悬停」，触控端不挂监听，也不出现 data-hovered="true"。 */
const HOVER_POINTER_QUERY = "(hover: hover) and (pointer: fine)";

/**
 * 单个卡片雨活动壳：只在雨/雷暴、水合、ambient 开启且未 reduce 时挂载（或 AnimatePresence 退出期暂留）。
 * IO 只观察壳自身，threshold 0，effect 随 [shellEl] 建立并在卸载时 disconnect。
 * data-paused 汇总 context.paused（document.hidden）与 offscreen，只驱动 CSS animation-play-state，
 * 不卸载内层、不 display:none、不改 data-animated，从而保留粒子相位与 DOM。
 * data-hovered 由宿主卡片（壳的父元素）的指针进入/离开与焦点进出驱动，只在精确指针下生效：
 * 悬停或键盘聚焦卡片时顶缘水痕立刻切到快速滑落，离开后回到常态。
 * 面上水珠的加速是逐滴、在自己那滴的循环边界切换的（.weather-rain-face-drop[data-fast]）：
 * 换关键帧会新建动画并把相位重置成负延迟相位，所以切换时把旧动画的 currentTime 复制给新动画，
 * 既保住「边界处两种关键帧都透明」的无缝切换，也让水珠周期继续与来滴 / 水花对齐。
 * 在飞的一滴按原速滑完，下一滴起才加速；各滴周期不同，不能整壳一起切。
 */
function CardRainShell({
  weather,
  paused,
  fadeOnMount,
  children,
}: {
  weather: WeatherData;
  paused: boolean;
  fadeOnMount: boolean;
  children: ReactNode;
}) {
  const [shellEl, setShellEl] = useState<HTMLDivElement | null>(null);
  const [offscreen, setOffscreen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const hoverRef = useRef(false);

  useEffect(() => {
    if (!shellEl || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry =
          entries.find((item) => item.target === shellEl) ?? entries[0];
        if (entry) setOffscreen(!entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(shellEl);
    return () => observer.disconnect();
  }, [shellEl]);

  useEffect(() => {
    const host = shellEl?.parentElement ?? null;
    if (!host || typeof window.matchMedia !== "function") return;
    const finePointer = window.matchMedia(HOVER_POINTER_QUERY);
    if (!finePointer.matches) return;
    const enter = () => {
      hoverRef.current = true;
      setHovered(true);
    };
    const leave = () => {
      hoverRef.current = false;
      setHovered(false);
    };
    host.addEventListener("pointerenter", enter);
    host.addEventListener("pointerleave", leave);
    host.addEventListener("focusin", enter);
    host.addEventListener("focusout", leave);
    return () => {
      host.removeEventListener("pointerenter", enter);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("focusin", enter);
      host.removeEventListener("focusout", leave);
    };
  }, [shellEl]);

  // 逐滴在自己的循环边界切换快速滑落关键帧，并复制 currentTime：切换那帧两版都透明，水珠不瞬移、不错位。
  useEffect(() => {
    const shell = shellEl;
    if (!shell) return;
    const onIteration = (event: Event) => {
      if ((event as AnimationEvent).animationName !== "weather-rain-face-bead")
        return;
      const bead = event.target as HTMLElement | null;
      const drop = bead?.closest<HTMLElement>(".weather-rain-face-drop");
      if (!bead || !drop || typeof bead.getAnimations !== "function") return;
      const fast = hoverRef.current;
      if ((drop.dataset.fast === "true") === fast) return;
      const phase = bead.getAnimations()[0]?.currentTime ?? null;
      drop.dataset.fast = fast ? "true" : "false";
      if (phase === null) return;
      // 换关键帧后拿到的是新动画（相位被重置），把旧相位写回，周期仍与来滴 / 水花对齐。
      for (const animation of bead.getAnimations()) {
        animation.currentTime = phase;
      }
    };
    shell.addEventListener("animationiteration", onIteration);
    return () => shell.removeEventListener("animationiteration", onIteration);
  }, [shellEl]);

  return (
    <motion.div
      ref={setShellEl}
      className="weather-card-rain-shell"
      aria-hidden="true"
      data-weather-force={weather.intensity}
      data-day={weather.isDay}
      data-intensity={weather.animationIntensity}
      data-animated="true"
      data-paused={paused || offscreen}
      data-hovered={hovered}
      // 复用场景的风档：来滴按 --rain-angle 倾斜落下，与天空雨向一致。
      style={windVariables(weather.windSpeedKph)}
      initial={fadeOnMount ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={RAIN_LAYER_FADE}
    >
      {children}
    </motion.div>
  );
}

/**
 * 卡片雨（顶缘撞击 + 面上雨滴）客户端壳：读取可选 WeatherContext（无 Provider 时静默为 null），
 * SSR/未水合不输出任何卡片雨节点；复用 Backdrop 的 rainCycle 语义——水合首次激活 initial=false 直接显示，
 * 后续雨↔非雨由 AnimatePresence 按共享 RAIN_LAYER_FADE 交叉淡化，退出保留旧天气 data-*，快速回切复用同一节点。
 * 内层 <WeatherCardRain />（顶缘撞击带）与 <WeatherCardFaceRain />（打在卡片面上的雨滴）用 useMemo 固定元素引用，
 * 暂停/属性/悬停状态变化不重 reconcile 粒子 DOM。
 */
export function WeatherCardRainLayer() {
  const context = useOptionalWeather();
  const weather = context?.weather ?? null;
  const paused = context?.paused ?? false;
  const hydrated = useHydrated();
  const reducedPreference = useReducedMotion() ?? false;
  const reduced = hydrated && reducedPreference;
  const showRainEffects = isRainLayerActive(weather, { hydrated, reduced });

  // 与 WeatherBackdrop 同一套跨激活周期 fadeIn 语义：首次激活不淡入，后续激活才从 0 淡入。
  const [rainCycle, setRainCycle] = useState(() => ({
    active: showRainEffects,
    hasActivated: showRainEffects,
    fadeIn: false,
  }));
  if (showRainEffects !== rainCycle.active) {
    setRainCycle({
      active: showRainEffects,
      hasActivated: rainCycle.hasActivated || showRainEffects,
      fadeIn: showRainEffects ? rainCycle.hasActivated : rainCycle.fadeIn,
    });
  }

  const rainContent = useMemo(
    () => (
      <>
        <WeatherCardRain />
        <WeatherCardFaceRain />
      </>
    ),
    [],
  );

  return (
    <AnimatePresence initial={false} mode="sync">
      {showRainEffects && weather ? (
        <CardRainShell
          key="weather-card-rain-shell"
          weather={weather}
          paused={paused}
          fadeOnMount={rainCycle.fadeIn}
        >
          {rainContent}
        </CardRainShell>
      ) : null}
    </AnimatePresence>
  );
}
