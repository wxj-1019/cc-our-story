import type { HomeWeatherData } from "@/lib/api-types";
import { WeatherExperience } from "./weather-experience";

/**
 * 首页并行取数后的天气卡片槽位；天气状态统一由全局 WeatherProvider 提供。
 * 保留原有 props 类型以兼容页面调用，initialHome 仅用于无脚本双城摘要。
 */
export function WeatherFeature({
  weather,
  boyName,
  girlName,
}: {
  weather?: HomeWeatherData | null;
  unavailable?: boolean;
  personalMode?: boolean;
  boyName?: string;
  girlName?: string;
  role?: string;
} = {}) {
  return (
    <WeatherExperience
      initialHome={weather ?? undefined}
      boyName={boyName}
      girlName={girlName}
    />
  );
}
