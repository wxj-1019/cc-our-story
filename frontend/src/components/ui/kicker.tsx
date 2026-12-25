import type { ReactNode } from "react";

/** 标题上面那行小字：两条短线的中间夹一句英文。 */
export function Kicker({ children }: { children: ReactNode }) {
  return (
    // 手机上收紧字距、缩短两条线，让整句排成一行，而不是折成两行夹在线中间。
    <p className="flex items-center justify-center gap-2.5 text-[0.6875rem] font-semibold tracking-[0.18em] text-muted-foreground sm:gap-3 sm:text-xs sm:tracking-[0.28em]">
      <span
        aria-hidden="true"
        className="h-px w-5 shrink-0 bg-pink/60 sm:w-7"
      />
      <span className="text-center">{children}</span>
      <span
        aria-hidden="true"
        className="h-px w-5 shrink-0 bg-pink/60 sm:w-7"
      />
    </p>
  );
}
