import type { CSSProperties } from "react";

type CardFaceDrop = {
  /** 落点：卡片宽度的百分比。 */
  x: number;
  /** 落点：卡片高度的百分比，收在 22%–62% 之间，小卡片上也不会落到卡片之外。 */
  y: number;
  /** 水花环直径（px）。 */
  size: number;
  /** 水珠滑落距离（px），超出卡片的部分由卡片裁掉。 */
  slide: number;
  duration: number;
  delay: number;
  opacity: number;
};

/**
 * 模块顶层手工固定的 4 滴打在卡片面上的雨：
 * x/y 收敛在安全区，彼此错开；负延迟绝对值小于各自周期；
 * 不使用 Math.random、hooks、context 或 motion，SSR 与客户端首帧逐字节一致。
 */
const CARD_FACE_DROPS: readonly CardFaceDrop[] = [
  {
    x: 22,
    y: 34,
    size: 10,
    slide: 96,
    duration: 3.4,
    delay: -0.6,
    opacity: 0.6,
  },
  {
    x: 58,
    y: 22,
    size: 12,
    slide: 140,
    duration: 4.2,
    delay: -2.3,
    opacity: 0.7,
  },
  {
    x: 80,
    y: 48,
    size: 9,
    slide: 70,
    duration: 2.9,
    delay: -1.4,
    opacity: 0.52,
  },
  {
    x: 38,
    y: 62,
    size: 11,
    slide: 120,
    duration: 3.8,
    delay: -3,
    opacity: 0.64,
  },
];

function variables(values: Record<string, string | number>) {
  return values as CSSProperties;
}

/**
 * 雨滴打在卡片面上的装饰层：每滴一个 0×0 的落点包装，里面依次是来滴（复用 .weather-rain-striker）、
 * 水花（复用 .weather-rain-impact 的环/溅点/水柱）和带着水痕滑落的水珠，时序全部交给 CSS。
 * 纯服务端/客户端通用组件，aria-hidden 且无文本与交互，不占布局、不依赖 Provider。
 */
export function WeatherCardFaceRain() {
  return (
    <div className="weather-rain-face" aria-hidden="true">
      {CARD_FACE_DROPS.map((drop) => (
        <span
          key={drop.x}
          className="weather-rain-face-drop"
          style={variables({
            "--x": `${drop.x}%`,
            "--y": `${drop.y}%`,
            "--size": `${drop.size}px`,
            "--slide": `${drop.slide}px`,
            "--duration": `${drop.duration}s`,
            "--delay": `${drop.delay}s`,
            "--opacity": drop.opacity,
          })}
        >
          <span className="weather-rain-striker weather-rain-face-striker" />
          <span className="weather-rain-impact weather-rain-face-impact" />
          <span className="weather-rain-face-bead" />
        </span>
      ))}
    </div>
  );
}
