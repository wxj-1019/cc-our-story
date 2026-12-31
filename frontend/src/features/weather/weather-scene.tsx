"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { CSSProperties, RefObject } from "react";
import type { WeatherData } from "@/lib/api-types";
import { useHydrated } from "@/lib/use-hydrated";
import { RAIN_LAYER_FADE, isWeatherMotionEnabled } from "./weather-motion";

const CONDITIONS = new Set([
  "clear",
  "cloudy",
  "fog",
  "rain",
  "snow",
  "thunderstorm",
]);

/**
 * 确定性伪随机：同一位次永远得到同一个 0–1 的值，SSR 与客户端首帧逐字节一致（不用 Math.random）。
 * 用来打散粒子间距——纯取模等差会排出肉眼可见的「三连簇」和等距节奏。
 */
function jitter(seed: number) {
  let hash = Math.imul(seed + 0x9e3779b9, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967296;
}

/** 在 [min, max] 内按伪随机取值并保留两位小数，保证落在测试约定的区间里。 */
function pick(seed: number, min: number, max: number) {
  return Number((min + (max - min) * jitter(seed)).toFixed(2));
}

// 细雨滴（远景）：1px 宽、慢、短。横向按等宽槽位加抖动铺满，两侧各探出一点补斜飘的横移。
const rain = Array.from({ length: 18 }, (_, index) => ({
  id: index,
  x: Number((-4 + index * 6.6 + (jitter(index) - 0.5) * 5).toFixed(2)),
  delay: -pick(index + 40, 0.05, 2.1),
  duration: pick(index + 80, 1.35, 2.15),
  length: Math.round(pick(index + 120, 30, 66)),
  opacity: pick(index + 160, 0.2, 0.34),
  // 小雨滴终端速度慢，被风吹得更斜：整体比风向角再斜一点。
  tilt: pick(index + 180, 1, 2.6),
}));

// 景深三档：index % 3 依次为 远 / 中 / 近（与 CSS 的 nth-child 透明度分档一致），
// 越近越粗、越长、越快、越亮；小雨滴落得慢、被风吹得更斜，所以远景倾角略大、近景略小。
const STREAK_TIERS = [
  {
    duration: [1.1, 1.24],
    length: [48, 58],
    width: [1, 1.25],
    opacity: [0.22, 0.3],
    tilt: 2.2,
  },
  {
    duration: [0.9, 1.02],
    length: [62, 74],
    width: [1.25, 1.5],
    opacity: [0.3, 0.4],
    tilt: 0,
  },
  {
    duration: [0.72, 0.84],
    length: [80, 92],
    width: [1.75, 2],
    opacity: [0.4, 0.5],
    tilt: -1.6,
  },
] as const;

// 近景快雨丝在模块顶层确定性生成；地面撞击统一由 WeatherGroundImpacts 负责，scene 不再重复输出。
export const rainStreaks = Array.from({ length: 14 }, (_, index) => {
  const tier = STREAK_TIERS[index % 3];
  if (!tier) throw new Error("雨丝景深档位缺失");
  // 前 8 根横向铺在视口内（容器左偏 14vw，13%–88% 正好落在屏幕上）；
  // 后 6 根伸到两侧视口外，补上斜飘后左侧空出的区域。
  const x =
    index < 8
      ? 14 + index * 9.25 + (jitter(index) - 0.5) * 6
      : index % 2 === 0
        ? -3 - (index - 8)
        : 94 + (index - 8) * 4;
  return {
    id: index,
    x: Number(x.toFixed(2)),
    delay: -Number((0.05 + jitter(index + 7) * 1.1).toFixed(2)),
    duration: pick(index + 100, tier.duration[0], tier.duration[1]),
    length: Math.round(pick(index + 200, tier.length[0], tier.length[1])),
    width: pick(index + 300, tier.width[0], tier.width[1]),
    opacity: pick(index + 400, tier.opacity[0], tier.opacity[1]),
    tilt: Number((tier.tilt + (jitter(index + 500) - 0.5) * 0.8).toFixed(2)),
  };
});

// 涟漪是地面水洼：离屏幕底边 3%–9% 各不相同，不再排成一条线。
const ripples = Array.from({ length: 6 }, (_, index) => ({
  id: index,
  x: Number((6 + index * 16.5 + (jitter(index + 800) - 0.5) * 9).toFixed(2)),
  y: Number((3 + jitter(index + 850) * 6).toFixed(2)),
  delay: -Number((((index * 17) % 50) / 10).toFixed(1)),
  duration: Number((3.8 + ((index * 7) % 12) / 10).toFixed(1)),
}));

// 雪花：越小越像远景、落得越慢。前 10 片铺满整行、再 4 片补空、最后 4 片再补空——
// 雪量按强度减量时只砍靠后的粒子（CSS display:none），哪一侧都不会被清空。
const snow = Array.from({ length: 18 }, (_, index) => {
  const size = Number((3 + 5.5 * jitter(index + 900) ** 1.6).toFixed(2));
  const slot =
    index < 10
      ? (index + 0.5) / 10
      : index < 14
        ? (index - 10) / 4 + 0.125
        : ((index - 14) / 4 + 0.3125) % 1;
  return {
    id: index,
    x: Number((slot * 112 - 6 + (jitter(index) - 0.5) * 5).toFixed(2)),
    size,
    delay: -Number((((index * 19) % 120) / 10).toFixed(1)),
    duration: Number(
      (17.5 - size * 0.95 + (jitter(index + 950) - 0.5) * 2).toFixed(1),
    ),
    drift: -22 + ((index * 17) % 45),
  };
});

const stars = Array.from({ length: 16 }, (_, index) => ({
  id: index,
  x: (index * 41 + 9) % 96,
  y: (index * 29 + 7) % 66,
  // 1–3px 五档不等：原来 (index * 3) % 3 恒为 0，十六颗星全是 1px。
  size: 1 + ((index * 7 + 3) % 5) * 0.5,
  delay: -Number((((index * 7) % 32) / 10).toFixed(1)),
}));

function variables(values: Record<string, string | number>) {
  return values as CSSProperties;
}

type SkyPhase = "dawn" | "day" | "dusk" | "night";

/** 雨雪这类「上半场亮、下半场暗」的日期里，月份 0–11；拿不到就退回只用昼夜。 */
function observedMonth(observedAt: string) {
  const month = new Date(observedAt).getMonth();
  return Number.isNaN(month) ? null : month;
}

/**
 * 晨昏：只有 isDay 一个布尔的话，一天里天空只有两种样子。这里用观测到的当地时刻（HH:mm）
 * 估一个「日出后 / 日落前约一小时」的窗口，按季节把日出日落时刻前后挪一挪，给天空染一层暖色。
 * 估不准也无所谓——只是少一次晚霞，不会把白天画成黑夜（isDay 仍是唯一的昼夜依据）。
 */
export function skyPhase(
  isDay: boolean,
  observedAtText: string,
  month: number | null,
): SkyPhase {
  if (!isDay) return "night";
  const match = /^(\d{1,2}):(\d{2})$/.exec(observedAtText.trim());
  if (!match) return "day";
  const minute = Number(match[1]) * 60 + Number(match[2]);
  if (!Number.isFinite(minute)) return "day";
  const summer = month !== null && month >= 4 && month <= 7;
  const winter = month !== null && (month <= 1 || month === 11);
  // 夏至前后日出 5:10 / 日落 19:10，冬至前后 7:10 / 17:10，其余月份取中间值。
  const sunrise = summer ? 5 * 60 + 10 : winter ? 7 * 60 + 10 : 6 * 60 + 10;
  const sunset = summer ? 19 * 60 + 10 : winter ? 17 * 60 + 10 : 18 * 60 + 10;
  if (minute >= sunrise && minute < sunrise + 65) return "dawn";
  if (minute > sunset - 65 && minute <= sunset) return "dusk";
  return "day";
}

const WIND_PROFILES = {
  low: { "--rain-angle": "8deg", "--cloud-drift": "1rem" },
  medium: { "--rain-angle": "14deg", "--cloud-drift": "2rem" },
  high: { "--rain-angle": "22deg", "--cloud-drift": "3.5rem" },
} as const;

export function windVariables(windSpeedKph: number | string) {
  const raw =
    typeof windSpeedKph === "string" ? windSpeedKph.trim() : windSpeedKph;
  const speed = raw === "" ? Number.NaN : Number(raw);
  // 不可用风速（NaN、非有限数、负值、空串）回退到低风档，避免落入 >25 高档。
  if (!Number.isFinite(speed) || speed < 10) {
    return variables(WIND_PROFILES.low);
  }
  if (speed <= 25) return variables(WIND_PROFILES.medium);
  return variables(WIND_PROFILES.high);
}

/**
 * 三层云各占一条「车道」，车道整体向左匀速平移恰好一个视口宽后循环（linear，不往复），
 * 每条车道里带一份右移一个视口宽的回声副本，所以循环处不会出现空档；远 / 中 / 近车道周期不同，保留视差。
 * 风向与雨丝、雪花、云影一致：雨往左下落，云与云影往左走。
 */
function Clouds({ heavy = false }: { heavy?: boolean }) {
  const lanes = ["far", "mid", "near"] as const;
  return (
    <div
      className={
        heavy ? "weather-clouds weather-clouds-heavy" : "weather-clouds"
      }
    >
      {lanes.map((lane) => (
        <div
          key={lane}
          className={`weather-cloud-lane weather-cloud-lane-${lane}`}
        >
          <span className={`weather-cloud weather-cloud-${lane}`} />
          <div className="weather-cloud-echo">
            <span className={`weather-cloud weather-cloud-${lane}`} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Rain() {
  return (
    <>
      <span className="weather-rain-veil" />
      <div className="weather-rain-streaks">
        {rainStreaks.map((streak) => (
          <span
            key={streak.id}
            className="weather-rain-streak"
            style={variables({
              "--x": `${streak.x}%`,
              "--delay": `${streak.delay}s`,
              "--duration": `${streak.duration}s`,
              "--length": `${streak.length}px`,
              "--width": `${streak.width}px`,
              "--opacity": streak.opacity,
              "--tilt": `${streak.tilt}deg`,
            })}
          />
        ))}
      </div>
      <div className="weather-rain-near">
        {rain.map((drop) => (
          <span
            key={drop.id}
            className="weather-particle weather-raindrop"
            style={variables({
              "--x": `${drop.x}%`,
              "--delay": `${drop.delay}s`,
              "--duration": `${drop.duration}s`,
              "--length": `${drop.length}px`,
              "--opacity": drop.opacity,
              "--tilt": `${drop.tilt}deg`,
            })}
          />
        ))}
      </div>
      <div className="weather-ripples">
        {ripples.map((ripple) => (
          <span
            key={ripple.id}
            className="weather-ripple"
            style={variables({
              "--x": `${ripple.x}%`,
              "--y": `${ripple.y}%`,
              "--delay": `${ripple.delay}s`,
              "--duration": `${ripple.duration}s`,
            })}
          />
        ))}
      </div>
    </>
  );
}

function Snow() {
  return (
    <>
      <span className="weather-snow-far" />
      <div className="weather-snow-near">
        {snow.map((flake) => (
          <span
            key={flake.id}
            className="weather-particle weather-snowflake"
            style={variables({
              "--x": `${flake.x}%`,
              "--size": `${flake.size}px`,
              "--delay": `${flake.delay}s`,
              "--duration": `${flake.duration}s`,
              "--drift": `${flake.drift}px`,
            })}
          />
        ))}
      </div>
    </>
  );
}

function SceneContent({
  condition,
  isDay,
}: {
  condition: string;
  isDay: boolean;
}) {
  if (condition === "clear") {
    return isDay ? (
      <>
        <span className="weather-sun-corona" />
        <span className="weather-sun-rays" />
        <span className="weather-sun-core" />
        <span className="weather-cloud weather-cloud-far weather-cloud-clear" />
        {/* 晴天的柔和体积光：两条宽而淡的光带，从太阳方向斜照下来，缓慢漂移（reduce / 无 JS 不渲染）。 */}
        <span className="weather-light-shafts" />
      </>
    ) : (
      <>
        <span className="weather-moon-crescent" />
        <span className="weather-stars-far" />
        {stars.map((star) => (
          <span
            key={star.id}
            className="weather-particle weather-star"
            style={variables({
              "--x": `${star.x}%`,
              "--y": `${star.y}%`,
              "--size": `${star.size}px`,
              "--delay": `${star.delay}s`,
            })}
          />
        ))}
      </>
    );
  }

  if (condition === "cloudy")
    return (
      <>
        <Clouds />
        {/* 阴天专属的层状云幕：两条不同高度 / 厚度 / 速度的瓦片云带（见 .weather-stratus），让天空有层次。 */}
        <span className="weather-stratus">
          {/* 鼓胀层：与主带共用云团纹理但速度不同，两层相互穿插，云团轮廓随时间缓慢变化（见 .weather-stratus-swell）。 */}
          <span className="weather-stratus-swell" />
        </span>
        {/* 云隙透光：长周期里偶尔才出现的一束柔光，其余时间完全透明（见 .weather-cloud-break）。 */}
        <span className="weather-cloud-break" />
      </>
    );
  if (condition === "thunderstorm") {
    return (
      <>
        <span className="weather-distant-glow" />
        <Clouds heavy />
        <Rain />
      </>
    );
  }
  if (condition === "rain") {
    return (
      <>
        <Clouds heavy />
        <Rain />
      </>
    );
  }
  if (condition === "snow") {
    return (
      <>
        <Clouds />
        <Snow />
      </>
    );
  }
  if (condition === "fog") {
    return (
      <>
        <span className="weather-fog weather-fog-far" />
        <span className="weather-fog weather-fog-mid" />
        <span className="weather-fog weather-fog-near" />
      </>
    );
  }
  return null;
}

function StaticContent({
  condition,
  isDay,
}: {
  condition: string;
  isDay: boolean;
}) {
  if (condition === "clear") {
    return (
      <>
        <span
          className={
            isDay
              ? "weather-static-orb weather-static-sun"
              : "weather-static-orb weather-static-moon"
          }
        />
        <span
          className={isDay ? "weather-static-cloud" : "weather-static-stars"}
        />
      </>
    );
  }
  if (condition === "cloudy") {
    return (
      <>
        <span
          className={
            isDay
              ? "weather-static-orb weather-static-sun"
              : "weather-static-orb weather-static-moon"
          }
        />
        <span className="weather-static-cloud weather-static-cloud-far" />
        <span className="weather-static-cloud weather-static-cloud-mid" />
        <span className="weather-static-cloud weather-static-cloud-near" />
        <span className="weather-static-detail weather-static-detail-cloudy" />
        {/* 静态剪影也带层状云带（无 JS / reduce 下不动），阴天的层次不只在动态场景里。 */}
        <span className="weather-stratus" />
      </>
    );
  }
  if (condition === "unknown") {
    return <span className="weather-still-orb weather-static-orb" />;
  }
  return (
    <>
      <span className="weather-static-cloud" />
      <span
        className={`weather-static-detail weather-static-detail-${condition}`}
      />
    </>
  );
}

/** 只负责装饰；所有粒子固定生成，动态与静态场景都不在渲染时随机取值。 */
export function WeatherScene({
  weather,
  paused,
  sceneRef,
}: {
  weather: WeatherData;
  paused: boolean;
  sceneRef?: RefObject<HTMLDivElement | null>;
}) {
  const hydrated = useHydrated();
  const reducedPreference = useReducedMotion() ?? false;
  const reduced = hydrated && reducedPreference;
  const condition = CONDITIONS.has(weather.condition)
    ? weather.condition
    : "unknown";
  const animated =
    isWeatherMotionEnabled(weather, { hydrated, reduced }) &&
    condition !== "unknown";
  const day = weather.isDay ? "day" : "night";
  const key = `${condition}-${day}-${weather.intensity}-${weather.animationIntensity}`;
  const staticKind = condition === "clear" ? `clear-${day}` : condition;
  const frame = (content: React.ReactNode, still = false) => (
    <>
      <div className="weather-scene-wash" />
      <div
        className={
          still
            ? "weather-scene-content weather-scene-still"
            : "weather-scene-content"
        }
      >
        {content}
      </div>
      {/* 电影感调色层：天光柔光晕 + 角落暗角，静态渲染（无 JS / reduce 也在），见 .weather-grade。 */}
      <span className="weather-grade" />
    </>
  );
  const frameData = {
    "data-scene-key": key,
    "data-scene-condition": condition,
    "data-scene-day": day,
    "data-scene-phase": skyPhase(
      weather.isDay,
      weather.observedAtText,
      observedMonth(weather.observedAt),
    ),
    "data-wmo-code": weather.wmoCode,
    "data-weather-force": weather.intensity,
    "data-intensity": weather.animationIntensity,
  } as const;
  const frameStyle = windVariables(weather.windSpeedKph);

  return (
    <div
      ref={sceneRef}
      className={`weather-scene weather-scene-${condition}`}
      data-weather-scene={condition}
      data-day={weather.isDay}
      data-intensity={weather.animationIntensity}
      data-weather-force={weather.intensity}
      data-reduced-motion={reduced}
      data-animated={animated}
      data-paused={paused}
      aria-hidden="true"
    >
      {animated ? (
        <AnimatePresence initial={false} mode="sync">
          <motion.div
            key={key}
            {...frameData}
            className={`weather-scene-frame weather-scene-${condition}`}
            style={frameStyle}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={RAIN_LAYER_FADE}
          >
            {frame(
              <SceneContent condition={condition} isDay={weather.isDay} />,
            )}
          </motion.div>
        </AnimatePresence>
      ) : (
        <div
          {...frameData}
          className={`weather-scene-frame weather-scene-${condition} weather-static-${staticKind}`}
          style={frameStyle}
        >
          {frame(
            <StaticContent condition={condition} isDay={weather.isDay} />,
            true,
          )}
        </div>
      )}
    </div>
  );
}
