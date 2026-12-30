"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";

/** 首页最近记录锚点：Next 负责滚动，再把读屏和键盘焦点交给目标区块。 */
export function LatestMomentsLink({ title }: { title: string }) {
  return (
    <Link
      href="#recent-moments"
      className="home-latest-link"
      onClick={() => {
        requestAnimationFrame(() => {
          document
            .getElementById("recent-moments")
            ?.focus({ preventScroll: true });
        });
      }}
    >
      <span>阅读最近记录</span>
      <span>「{title}」</span>
      <ArrowRight className="size-4" aria-hidden="true" />
    </Link>
  );
}
