import type { CSSProperties } from "react";

type CardRainImpact = {
  x: number;
  rimY: number;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
};

type CardRainRunoff = {
  x: number;
  length: number;
  duration: number;
  delay: number;
  opacity: number;
};

/**
 * 模块顶层手工固定的 6 次顶缘撞击与 2 道细水流：
 * x 收敛在 12%–88% 安全区，负延迟彼此错相且绝对值小于各自周期，
 * 不使用 Math.random、hooks、context 或 motion，SSR 与客户端首帧逐字节一致。
 */
const CARD_RAIN_IMPACTS: readonly CardRainImpact[] = [
  {
    x: 15,
    rimY: 10,
    size: 11,
    duration: 1.65,
    delay: -0.16,
    opacity: 0.58,
  },
  {
    x: 29,
    rimY: 11,
    size: 13,
    duration: 1.98,
    delay: -0.94,
    opacity: 0.72,
  },
  {
    x: 43,
    rimY: 9.5,
    size: 10,
    duration: 1.56,
    delay: -0.47,
    opacity: 0.52,
  },
  {
    x: 57,
    rimY: 11.5,
    size: 14,
    duration: 2.18,
    delay: -1.31,
    opacity: 0.78,
  },
  {
    x: 71,
    rimY: 10.5,
    size: 12,
    duration: 1.82,
    delay: -0.62,
    opacity: 0.64,
  },
  {
    x: 84,
    rimY: 9,
    size: 11,
    duration: 2.24,
    delay: -1.12,
    opacity: 0.56,
  },
];

const CARD_RAIN_RUNOFFS: readonly CardRainRunoff[] = [
  {
    x: 24,
    length: 11,
    duration: 5.6,
    delay: -1.7,
    opacity: 0.42,
  },
  {
    x: 68,
    length: 14,
    duration: 7.2,
    delay: -4.9,
    opacity: 0.36,
  },
];

function variables(values: Record<string, string | number>) {
  return values as CSSProperties;
}

/**
 * 卡片顶缘雨点撞击装饰层：只输出确定性 DOM 与 CSS 变量，视觉与动画全部交给 CSS。
 * 纯服务端/客户端通用组件，aria-hidden 且无文本与交互，不占布局、不依赖 Provider。
 */
export function WeatherCardRain() {
  return (
    <div className="weather-card-rain" aria-hidden="true">
      <span className="weather-card-rain-wetness" />
      <div className="weather-card-rain-strikers">
        {CARD_RAIN_IMPACTS.map((impact) => (
          <span
            key={impact.x}
            className="weather-rain-striker weather-card-rain-striker"
            style={variables({
              "--x": `${impact.x}%`,
              "--rim-y": `${impact.rimY}px`,
              "--duration": `${impact.duration}s`,
              "--delay": `${impact.delay}s`,
              "--opacity": impact.opacity,
            })}
          />
        ))}
      </div>
      <div className="weather-card-rain-impacts">
        {CARD_RAIN_IMPACTS.map((impact) => (
          <span
            key={impact.x}
            className="weather-rain-impact weather-card-rain-impact"
            style={variables({
              "--x": `${impact.x}%`,
              "--rim-y": `${impact.rimY}px`,
              "--size": `${impact.size}px`,
              "--duration": `${impact.duration}s`,
              "--delay": `${impact.delay}s`,
              "--opacity": impact.opacity,
            })}
          />
        ))}
      </div>
      <div className="weather-card-rain-runoffs">
        {CARD_RAIN_RUNOFFS.map((runoff) => (
          <span
            key={runoff.x}
            className="weather-card-rain-runoff"
            style={variables({
              "--x": `${runoff.x}%`,
              "--length": `${runoff.length}px`,
              "--duration": `${runoff.duration}s`,
              "--delay": `${runoff.delay}s`,
              "--opacity": runoff.opacity,
            })}
          />
        ))}
      </div>
    </div>
  );
}
