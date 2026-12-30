import type { WeatherData } from "@/lib/api-types";

/** 场景帧与地面/玻璃雨层共用的交叉淡化参数（秒）。 */
export const RAIN_LAYER_FADE = {
  duration: 0.85,
  ease: "easeInOut",
} as const;

export function isRainCondition(condition: string): boolean {
  return condition === "rain" || condition === "thunderstorm";
}

type WeatherMotionGate = {
  hydrated: boolean;
  reduced: boolean;
};

/**
 * 动态天气层公共门控：必须已水合、环境动画开启且未减少动态效果。
 * SSR 与无 JavaScript 时 hydrated=false，只输出 StaticContent 静态剪影。
 */
export function isWeatherMotionEnabled(
  weather: Pick<WeatherData, "ambientEnabled"> | null | undefined,
  { hydrated, reduced }: WeatherMotionGate,
): boolean {
  return Boolean(hydrated && !reduced && weather?.ambientEnabled);
}

/** Backdrop 地面撞击层与玻璃雨层是否激活：公共门控 + 雨/雷暴。 */
export function isRainLayerActive(
  weather: Pick<WeatherData, "ambientEnabled" | "condition"> | null | undefined,
  gate: WeatherMotionGate,
): boolean {
  return (
    isWeatherMotionEnabled(weather, gate) &&
    isRainCondition(weather?.condition ?? "")
  );
}

/** Backdrop 上方的阴天云影层是否激活：公共门控 + 阴天（雨/雷暴的天空已有自己的层次，不再叠云影）。 */
export function isCloudShadowActive(
  weather: Pick<WeatherData, "ambientEnabled" | "condition"> | null | undefined,
  gate: WeatherMotionGate,
): boolean {
  return (
    isWeatherMotionEnabled(weather, gate) && weather?.condition === "cloudy"
  );
}
