import { JUN_PATH, XIN_PATH } from "./brand-seal-paths";

/**
 * 「信珺」印章：一枚朱文方印——细框里上下排着毛笔写的两个字，两个人的名字各取一字。
 *
 * 字形是现成的矢量路径（见 brand-seal-paths.ts），所以任何设备渲染一致，也不用加载字体。
 * 颜色跟着 currentColor 走：浅色主题是玫红，深色主题自动换成浅粉。
 * 标签页和应用图标由同一份路径生成（scripts/brand/make-icons.mjs），几处要一起改。
 */
export function BrandSeal({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1000 1000"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {/* 印框 */}
      <rect
        x="30"
        y="30"
        width="940"
        height="940"
        rx="140"
        fill="none"
        stroke="currentColor"
        strokeWidth="58"
      />
      {/* 两个字：横 0.7、竖 0.7 × 0.74——印面里的字略扁才填得满；描边同色叠在填充下面，等于把笔画加粗一点。 */}
      <g
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="16"
        strokeLinejoin="round"
        paintOrder="stroke fill"
      >
        <path
          d={XIN_PATH}
          transform="translate(500 265) scale(0.7 0.518) translate(-500 -446)"
        />
        <path
          d={JUN_PATH}
          transform="translate(500 735) scale(0.7 0.518) translate(-506 -457)"
        />
      </g>
    </svg>
  );
}
