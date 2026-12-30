"use client";

import { motion } from "motion/react";
import type { CSSProperties } from "react";
import type { WeatherData } from "@/lib/api-types";
import { RAIN_LAYER_FADE } from "./weather-motion";
import { windVariables } from "./weather-scene";

type GroundImpact = {
  id: number;
  x: number;
  y: number;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
};

/**
 * 模块顶层固定的 7 处地面撞击：位置、大小、周期、负延迟与透明度全部手工错开，
 * 不使用 Math.random，保证 SSR 与客户端首帧逐字节一致。
 * --x 落在 8–92% 区间、--y 落在 88–93% 底部地面带，负延迟绝对值均小于各自周期，
 * 让首次绘制就错相分布在不同周期的相位内部。
 */
const GROUND_IMPACTS: readonly GroundImpact[] = [
  {
    id: 0,
    x: 11,
    y: 89.2,
    size: 14,
    duration: 1.12,
    delay: -0.38,
    opacity: 0.62,
  },
  {
    id: 1,
    x: 24,
    y: 91.6,
    size: 19,
    duration: 1.47,
    delay: -1.05,
    opacity: 0.74,
  },
  {
    id: 2,
    x: 35,
    y: 88.6,
    size: 15,
    duration: 1.24,
    delay: -0.71,
    opacity: 0.56,
  },
  {
    id: 3,
    x: 49,
    y: 92.4,
    size: 21,
    duration: 1.63,
    delay: -0.26,
    opacity: 0.81,
  },
  {
    id: 4,
    x: 62,
    y: 90.3,
    size: 13,
    duration: 1.08,
    delay: -0.83,
    opacity: 0.48,
  },
  {
    id: 5,
    x: 76,
    y: 91.2,
    size: 17,
    duration: 1.38,
    delay: -1.19,
    opacity: 0.69,
  },
  {
    id: 6,
    x: 89,
    y: 89.7,
    size: 20,
    duration: 1.54,
    delay: -0.54,
    opacity: 0.78,
  },
];

function variables(values: Record<string, string | number>) {
  return values as CSSProperties;
}

/**
 * 非卡片区域的地面撞击层：只输出确定性 DOM 与 CSS 变量，视觉材质与动画由 CSS 完成。
 * 是否挂载（雨/雷暴、水合、环境动画开关、减少动态效果）与出场 AnimatePresence 由外层 WeatherBackdrop 统一决定。
 */
export function WeatherGroundImpacts({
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
      className="weather-ground-impacts"
      aria-hidden="true"
      data-animated="true"
      data-paused={paused}
      data-weather-force={weather.intensity}
      data-day={weather.isDay}
      data-intensity={weather.animationIntensity}
      // 复用场景的风档：来滴按 --rain-angle 倾斜落下，与天空雨向一致。
      style={windVariables(weather.windSpeedKph)}
      initial={fadeOnMount ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={RAIN_LAYER_FADE}
    >
      <span className="weather-ground-wetness" />
      <div className="weather-ground-strikers">
        {GROUND_IMPACTS.map((impact) => (
          <span
            key={impact.id}
            className="weather-rain-striker weather-ground-striker"
            style={variables({
              "--x": `${impact.x}%`,
              "--y": `${impact.y}%`,
              "--duration": `${impact.duration}s`,
              "--delay": `${impact.delay}s`,
              "--opacity": impact.opacity,
            })}
          />
        ))}
      </div>
      <div className="weather-ground-impact-drops">
        {GROUND_IMPACTS.map((impact) => (
          <span
            key={impact.id}
            className="weather-rain-impact weather-ground-impact"
            style={variables({
              "--x": `${impact.x}%`,
              "--y": `${impact.y}%`,
              "--size": `${impact.size}px`,
              "--duration": `${impact.duration}s`,
              "--delay": `${impact.delay}s`,
              "--opacity": impact.opacity,
            })}
          />
        ))}
      </div>
    </motion.div>
  );
}
