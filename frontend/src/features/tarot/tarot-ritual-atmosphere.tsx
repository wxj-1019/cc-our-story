"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useOptionalWeather } from "@/features/weather/weather-context";
import { useHydrated } from "@/lib/use-hydrated";
import styles from "./tarot-ritual.module.css";

const STARS = [
  { x: 8, y: 72, size: 3, delay: -1 },
  { x: 14, y: 26, size: 2, delay: -3.2 },
  { x: 22, y: 86, size: 2, delay: -4.1 },
  { x: 34, y: 14, size: 3, delay: -2.3 },
  { x: 46, y: 78, size: 2, delay: -0.4 },
  { x: 58, y: 20, size: 2, delay: -4.8 },
  { x: 66, y: 84, size: 3, delay: -2.8 },
  { x: 78, y: 68, size: 2, delay: -1.6 },
  { x: 88, y: 30, size: 3, delay: -3.7 },
  { x: 94, y: 82, size: 2, delay: -0.9 },
] as const;

/** 星盘祭坛的纯装饰层：十二刻度、月相、星座连线与固定星尘。 */
export function RitualAtmosphere() {
  const hydrated = useHydrated();
  const reduced = useReducedMotion() ?? false;
  const context = useOptionalWeather();
  const animated = Boolean(
    hydrated && !reduced && context?.weather?.ambientEnabled !== false,
  );
  const [offscreen, setOffscreen] = useState(false);
  const paused = Boolean(context?.paused || offscreen);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setOffscreen(!entry?.isIntersecting),
      { threshold: 0 },
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={rootRef}
      className={styles.askAtmosphere}
      data-slot="tarot-ask-atmosphere"
      data-animated={String(animated)}
      data-paused={String(paused)}
      aria-hidden="true"
    >
      <div className={styles.ritualWash} />
      <svg className={styles.zodiacDial} viewBox="0 0 240 240" fill="none">
        <circle cx="120" cy="120" r="104" />
        <circle cx="120" cy="120" r="78" />
        <circle cx="120" cy="120" r="48" />
        {Array.from({ length: 12 }, (_, index) => {
          const angle = (index * Math.PI) / 6;
          const outerX = 120 + Math.cos(angle) * 104;
          const outerY = 120 + Math.sin(angle) * 104;
          const innerX = 120 + Math.cos(angle) * 92;
          const innerY = 120 + Math.sin(angle) * 92;
          return (
            <line
              key={index}
              data-zodiac-tick
              x1={innerX}
              y1={innerY}
              x2={outerX}
              y2={outerY}
            />
          );
        })}
        <path d="M52 132 82 110 106 122 132 84 162 108 186 72" />
        {[
          [52, 132],
          [82, 110],
          [106, 122],
          [132, 84],
          [162, 108],
          [186, 72],
        ].map(([cx, cy]) => (
          <circle
            key={`${cx}-${cy}`}
            cx={cx}
            cy={cy}
            r="3.2"
            className={styles.dialStar}
          />
        ))}
        <path
          d="m120 102 4 14 14 4-14 4-4 14-4-14-14-4 14-4z"
          className={styles.dialStar}
        />
      </svg>

      <svg className={styles.ritualMoon} data-moon-phase viewBox="0 0 100 100">
        <circle cx="42" cy="50" r="30" className={styles.moonLight} />
        <circle cx="57" cy="41" r="30" className={styles.moonShade} />
        <circle cx="31" cy="38" r="3" className={styles.moonCrater} />
        <circle cx="28" cy="55" r="4" className={styles.moonCrater} />
        <circle cx="39" cy="66" r="2.5" className={styles.moonCrater} />
      </svg>

      <div className={styles.ritualOrbit} />
      {STARS.map((star) => (
        <i
          key={`${star.x}-${star.y}`}
          data-ritual-star
          className={styles.ritualStar}
          style={
            {
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: star.size,
              height: star.size,
              "--star-delay": `${star.delay}s`,
            } as CSSProperties
          }
        />
      ))}
      <i className={styles.ritualSigil} data-position="left" />
      <i className={styles.ritualSigil} data-position="right" />
    </div>
  );
}
