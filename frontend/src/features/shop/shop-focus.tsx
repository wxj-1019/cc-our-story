"use client";

import { useEffect, useState } from "react";

/** 把首页带来的 focus 深链落到真实心愿卡片：滚动、聚焦并短暂高亮。 */
export function ShopFocus({ focus }: { focus?: string }) {
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const showMissing = () => queueMicrotask(() => setMissing(true));
    queueMicrotask(() => setMissing(false));
    if (!focus) return;
    if (!/^\d+$/.test(focus)) {
      showMissing();
      return;
    }

    const target = document.getElementById(`wish-${focus}`);
    if (!target) {
      showMissing();
      return;
    }

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "center",
    });
    target.focus({ preventScroll: true });
    target.classList.add("shop-focus-target");
    const timer = window.setTimeout(
      () => target.classList.remove("shop-focus-target"),
      2400,
    );
    return () => {
      window.clearTimeout(timer);
      target.classList.remove("shop-focus-target");
    };
  }, [focus]);

  return missing ? (
    <p
      role="status"
      className="mt-4 rounded-2xl bg-surface-soft px-4 py-3 text-sm text-muted-foreground"
    >
      这件心愿已下架、不可见，或不在当前结果中。
    </p>
  ) : null;
}
