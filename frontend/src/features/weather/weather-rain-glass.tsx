"use client";

import { motion } from "motion/react";
import type { CSSProperties } from "react";
import type { WeatherData } from "@/lib/api-types";
import { RAIN_LAYER_FADE } from "./weather-motion";
import { rainStreaks, windVariables } from "./weather-scene";

type GlassDrop = {
  id: number;
  x: number;
  y: number;
  size: number;
  delay: number;
  duration: number;
  slide: number;
  trail: number;
  opacity: number;
  drift: number;
};

/**
 * 模块顶层固定的 8 颗玻璃雨滴：位置、大小、相位、滑落距离与水痕长度全部手工错开，
 * 不使用 Math.random，保证 SSR 与客户端首帧逐字节一致。
 * 负延迟让首次绘制就分布在各自周期（12–24s）的不同相位，配合 CSS keyframes
 * 实现“长时间悬停—拉伸—加速滑落—淡出”的非匀速节奏。
 */
const GLASS_DROPS: readonly GlassDrop[] = [
  {
    id: 0,
    x: 6,
    y: 9,
    size: 18,
    delay: -1.7,
    duration: 16.4,
    slide: 48,
    trail: 58,
    opacity: 0.78,
    drift: 6,
  },
  {
    id: 1,
    x: 17,
    y: 38,
    size: 11,
    delay: -9.3,
    duration: 19.8,
    slide: 36,
    trail: 30,
    opacity: 0.62,
    drift: -5,
  },
  {
    id: 2,
    x: 27,
    y: 21,
    size: 22,
    delay: -14.2,
    duration: 23.1,
    slide: 64,
    trail: 76,
    opacity: 0.84,
    drift: 9,
  },
  {
    id: 3,
    x: 41,
    y: 52,
    size: 13,
    delay: -5.6,
    duration: 14.7,
    slide: 42,
    trail: 38,
    opacity: 0.66,
    drift: 4,
  },
  {
    id: 4,
    x: 53,
    y: 14,
    size: 24,
    delay: -18.9,
    duration: 22.3,
    slide: 70,
    trail: 88,
    opacity: 0.86,
    drift: 11,
  },
  {
    id: 5,
    x: 64,
    y: 44,
    size: 9,
    delay: -3.8,
    duration: 12.6,
    slide: 34,
    trail: 22,
    opacity: 0.55,
    drift: -3,
  },
  {
    id: 6,
    x: 76,
    y: 26,
    size: 16,
    delay: -12.5,
    duration: 18.2,
    slide: 56,
    trail: 52,
    opacity: 0.74,
    drift: 7,
  },
  {
    id: 7,
    x: 89,
    y: 61,
    size: 12,
    delay: -7.4,
    duration: 20.5,
    slide: 46,
    trail: 34,
    opacity: 0.6,
    drift: -6,
  },
];

function variables(values: Record<string, string | number>) {
  return values as CSSProperties;
}

/**
 * Backdrop 内的近景玻璃雨滴层，只输出确定性结构与 CSS 变量，视觉材质由 CSS 完成。
 * 是否挂载（雨/雷暴、水合、环境动画开关、减少动态效果）与出场 AnimatePresence 由外层 WeatherBackdrop 统一决定。
 */
export function WeatherRainGlass({
  weather,
  paused,
  fadeOnMount = false,
}: {
  weather: WeatherData;
  paused: boolean;
  fadeOnMount?: boolean;
}) {
  return (
    <motion.div
      className="weather-rain-glass"
      aria-hidden="true"
      data-animated="true"
      data-paused={paused}
      data-weather-force={weather.intensity}
      data-day={weather.isDay}
      data-intensity={weather.animationIntensity}
      style={windVariables(weather.windSpeedKph)}
      initial={fadeOnMount ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={RAIN_LAYER_FADE}
    >
      <div className="weather-rain-glass-streaks">
        {rainStreaks.slice(0, 10).map((streak) => (
          <span
            key={streak.id}
            className="weather-glass-rain-streak"
            style={variables({
              "--x": `${streak.x}%`,
              "--delay": `${streak.delay}s`,
              "--duration": `${streak.duration}s`,
              "--length": `${streak.length}px`,
              "--width": `${streak.width}px`,
              "--opacity": streak.opacity,
            })}
          />
        ))}
      </div>
      <span className="weather-rain-glass-condensation" />
      <div className="weather-rain-glass-drops">
        {GLASS_DROPS.map((drop) => (
          <span
            key={drop.id}
            className="weather-glass-drop"
            style={variables({
              "--x": `${drop.x}%`,
              "--y": `${drop.y}%`,
              "--size": `${drop.size}px`,
              "--delay": `${drop.delay}s`,
              "--duration": `${drop.duration}s`,
              "--slide": `${drop.slide}dvh`,
              "--trail": `${drop.trail}px`,
              "--opacity": drop.opacity,
              "--drift": `${drop.drift}px`,
            })}
          />
        ))}
      </div>
    </motion.div>
  );
}
