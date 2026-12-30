"use client";

import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CircleHelp,
  MoonStar,
  Navigation,
  Snowflake,
  Sun,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { HomeWeatherData, WeatherData } from "@/lib/api-types";
import { useHydrated } from "@/lib/use-hydrated";
import { useWeather, type WeatherSlot } from "./weather-context";
import { WeatherCardRainLayer } from "./weather-card-rain-layer";

function WeatherIcon({ weather }: { weather: WeatherData }) {
  const props = { className: "weather-card-icon", "aria-hidden": true };
  switch (weather.condition) {
    case "clear":
      return weather.isDay ? <Sun {...props} /> : <MoonStar {...props} />;
    case "cloudy":
      return <Cloud {...props} />;
    case "fog":
      return <CloudFog {...props} />;
    case "rain":
      return <CloudRain {...props} />;
    case "snow":
      return <Snowflake {...props} />;
    case "thunderstorm":
      return <CloudLightning {...props} />;
    default:
      return <CircleHelp {...props} />;
  }
}

/** 地点、天气、温度和详情共用一个身份容器，切换时整组替换并同步入场，不再新旧混搭。 */
function CardGroupTransition({
  identity,
  reduced,
  hydrated,
  children,
}: {
  identity: string;
  reduced: boolean;
  hydrated: boolean;
  children: ReactNode;
}) {
  if (reduced) return <div className="weather-card-group">{children}</div>;
  return (
    <motion.div
      key={identity}
      className="weather-card-group"
      // SSR 与水合首帧保持静态可读，避免无脚本时内联 opacity:0；水合后的切城再播放入场。
      initial={hydrated ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

function CitySwitch({
  slot,
  labels,
  names,
  onSelect,
}: {
  slot: WeatherSlot;
  labels: Record<WeatherSlot, string>;
  names: Record<WeatherSlot, string>;
  onSelect: (slot: WeatherSlot) => void;
}) {
  return (
    <div
      role="group"
      aria-label="切换城市天气"
      className="weather-city-switch"
      data-js-only=""
    >
      {(["boy", "girl"] as const).map((key) => (
        <Button
          key={key}
          type="button"
          variant={slot === key ? "default" : "outline"}
          size="sm"
          aria-pressed={slot === key}
          onClick={() => onSelect(key)}
          className="weather-city-option min-h-11 rounded-full [overflow-wrap:anywhere] whitespace-normal"
        >
          {names[key]} · {labels[key] || "未配置"}
        </Button>
      ))}
    </div>
  );
}

/**
 * 天气卡片只是全局天气状态的纯 UI 消费者：
 * 切城、定位、刷新与暂停都由 WeatherProvider 统一持有，背景场景由 WeatherBackdrop 单独渲染。
 * initialHome 只用于无 JavaScript 时的双城静态摘要。
 */
export function WeatherExperience({
  initialHome,
  boyName,
  girlName,
}: {
  initialHome?: HomeWeatherData;
  /** 首页聚合数据包含双方姓名；公共 Bootstrap 没有，作为纯显示参数传入。 */
  boyName?: string;
  girlName?: string;
} = {}) {
  const {
    weather,
    pair,
    labels,
    names,
    slot,
    source,
    locating,
    message,
    disabled,
    unavailable,
    dual,
    selectSlot,
    locate,
  } = useWeather();
  const hydrated = useHydrated();
  const reducedPreference = useReducedMotion() ?? false;
  const reduced = hydrated && reducedPreference;
  const displayNames = {
    boy: boyName || names.boy,
    girl: girlName || names.girl,
  };

  const switcher = dual ? (
    <CitySwitch
      slot={slot}
      labels={labels}
      names={displayNames}
      onSelect={selectSlot}
    />
  ) : null;
  const staticPair = dual ? (
    <noscript>
      <div className="weather-static-pair">
        {(["boy", "girl"] as const).map((key) => {
          const item = initialHome ? initialHome[key] : pair[key];
          const city = initialHome
            ? key === "boy"
              ? initialHome.boyCity
              : initialHome.girlCity
            : labels[key];
          return (
            <p key={key}>
              {displayNames[key]} · {city || "未配置"}：
              {item
                ? `${item.conditionText}，${Math.round(Number(item.temperatureC))}°`
                : "天气暂时不可用"}
            </p>
          );
        })}
      </div>
    </noscript>
  ) : null;

  if (disabled || (!weather && !unavailable && !dual)) return null;

  const groupIdentity = `${source}:${slot}:${weather?.locationLabel ?? ""}`;

  return (
    <div className="weather-stage">
      {switcher}
      <section
        className={weather ? "weather-card" : "weather-card weather-card-empty"}
        aria-label="当前天气"
      >
        {weather ? (
          <>
            <CardGroupTransition
              identity={groupIdentity}
              reduced={reduced}
              hydrated={hydrated}
            >
              <div className="weather-card-heading">
                <span className="weather-card-icon-frame">
                  <WeatherIcon weather={weather} />
                </span>
                <div className="weather-card-place">
                  <p>{weather.locationLabel}</p>
                  <p>
                    <span className="weather-card-copy-frame">
                      {weather.conditionText}
                    </span>
                  </p>
                </div>
                <strong className="weather-temperature">
                  <span className="weather-temperature-value">
                    {Math.round(Number(weather.temperatureC))}
                    <span>°</span>
                  </span>
                </strong>
              </div>
              <div className="weather-card-details">
                <span>
                  体感 {Math.round(Number(weather.apparentTemperatureC))}°
                </span>
                <span>湿度 {weather.humidityPercent}%</span>
                <span>风 {Math.round(Number(weather.windSpeedKph))} km/h</span>
              </div>
            </CardGroupTransition>
            <div className="weather-card-footer">
              <span>
                {weather.stale ? "较早更新 · " : "更新于 "}
                <time dateTime={weather.observedAt}>
                  {weather.observedAtText}
                </time>
              </span>
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                className="weather-source"
              >
                Weather data by Open-Meteo.com
              </a>
            </div>
            {weather.nearbyEnabled && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-js-only=""
                disabled={locating}
                onClick={() => locate()}
                className="weather-nearby"
              >
                <Navigation className="size-3.5" aria-hidden="true" />
                {locating ? "正在获取附近天气…" : "使用附近天气"}
              </Button>
            )}
            {message && (
              <p role="status" className="weather-message">
                {message}
              </p>
            )}
            {weather.nearbyEnabled && (
              <noscript>
                <p className="weather-message">
                  启用 JavaScript 后可主动授权查看附近天气。
                </p>
              </noscript>
            )}
            <WeatherCardRainLayer />
          </>
        ) : (
          <>
            <Cloud aria-hidden="true" />
            <span>
              {dual && labels[slot]
                ? `${labels[slot]}天气暂时不可用`
                : "天气暂时不可用"}
            </span>
            <span className="text-xs text-muted-foreground">
              {dual ? "可以切换到另一座城市" : "首页内容不受影响"}
            </span>
          </>
        )}
      </section>
      {staticPair}
    </div>
  );
}
