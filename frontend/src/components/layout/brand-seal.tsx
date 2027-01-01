import type { CSSProperties } from "react";
import {
  BRAND_FOOT_PATH,
  BRAND_MIST_PATH,
  BRAND_MOUNTAIN_PATH,
  BRAND_RIVER_PATH,
  BRAND_SUN,
} from "./brand-mark";

/**
 * 「山水相依」朱文印：两座山守着一弯水，暖日照在峰顶。
 * 原创内联矢量（brand-mark.ts），不加载字体；主色由 currentColor 继承主题。
 * 标签页和应用图标由同一份几何生成（scripts/brand/make-icons.mjs）。
 */
export function BrandSeal({ className }: { className?: string }) {
  return (
    <svg
      data-brand="landscape"
      viewBox="0 0 1000 1000"
      className={className}
      style={
        {
          "--brand-sun": "light-dark(#c59a52, #e3bd78)",
          "--brand-river": "light-dark(#6f8fa8, #8cb6d8)",
        } as CSSProperties
      }
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="58"
        y="58"
        width="884"
        height="884"
        rx="236"
        fill="none"
        stroke="currentColor"
        strokeWidth="var(--seal-frame, 46)"
      />
      <circle
        cx={BRAND_SUN.cx}
        cy={BRAND_SUN.cy}
        r={BRAND_SUN.r}
        fill="var(--brand-sun)"
      />
      <path
        data-part="mountain"
        d={BRAND_MOUNTAIN_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth="54"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        data-part="mist"
        d={BRAND_MIST_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth="28"
        strokeLinecap="round"
        opacity=".35"
      />
      <path
        data-part="river"
        d={BRAND_RIVER_PATH}
        fill="none"
        stroke="var(--brand-river)"
        strokeWidth="48"
        strokeLinecap="round"
      />
      <path
        data-part="foot"
        d={BRAND_FOOT_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth="34"
        strokeLinecap="round"
        opacity=".65"
      />
    </svg>
  );
}
