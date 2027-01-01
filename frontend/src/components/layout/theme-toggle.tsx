"use client";

import { MoonStar, Sun, SunMoon } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { toColorMode, toTheme, type SiteColorMode } from "@/lib/color-mode";

// 三态循环：跟随系统 → 浅色 → 深色 → 跟随系统。
const modes = [
  "auto",
  "light",
  "dark",
] as const satisfies readonly SiteColorMode[];
const labels = { auto: "跟随系统", light: "浅色", dark: "深色" } as const;

/**
 * 切换配色时，支持的浏览器用 View Transition 把新旧两帧交叉淡化（时长与缓动在 globals.css），
 * 不再是一帧硬切。next-themes 在 React 提交之后才改 <html> 上的属性，所以等它改完再让浏览器截「新」的那一帧；
 * 600ms 兜底，宁可硬切也不把页面卡住。减少动态的人和不支持的浏览器直接切。
 */
function switchTheme(update: () => void) {
  const reduce =
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (reduce || typeof document.startViewTransition !== "function") {
    update();
    return;
  }
  const root = document.documentElement;
  document.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        let settled = false;
        const observer = new MutationObserver(() => finish());
        const finish = () => {
          if (settled) return;
          settled = true;
          observer.disconnect();
          window.clearTimeout(timer);
          resolve();
        };
        observer.observe(root, {
          attributes: true,
          attributeFilter: ["data-theme", "style", "class"],
        });
        const timer = window.setTimeout(finish, 600);
        update();
      }),
  );
}

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  // 服务端和首次客户端渲染保持一致，挂载后再按访客实际选的配色显示。
  // next-themes 在客户端首次渲染时就会读出访客存的配色，而服务端无从得知；
  // 如果直接拿它算文字和图标，两边就对不上，React 水合又不会纠正属性差异，
  // 结果就是带着已存配色来访的人永远看到「跟随系统」。
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const current = mounted ? toColorMode(theme) : "auto";
  const next = modes[(modes.indexOf(current) + 1) % modes.length];
  const label = `配色：${labels[current]}，点击切换到${labels[next]}`;
  // 图标表示当前选的是哪种模式，所以「跟随系统」始终是日月，不随系统深浅变化。
  const Icon =
    current === "auto" ? SunMoon : current === "dark" ? MoonStar : Sun;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="rounded-full"
      aria-label={label}
      title={label}
      onClick={() => switchTheme(() => setTheme(toTheme(next)))}
    >
      {/* key 跟着模式走：换图标时新图标淡入并从 95% 放大到位，而不是闪一下换掉。 */}
      <Icon
        key={current}
        className="size-5 animate-in duration-200 zoom-in-95 fade-in motion-reduce:animate-none"
        aria-hidden="true"
      />
    </Button>
  );
}
