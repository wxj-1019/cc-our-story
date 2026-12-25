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
      onClick={() => setTheme(toTheme(next))}
    >
      <Icon className="size-5" aria-hidden="true" />
    </Button>
  );
}
