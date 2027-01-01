"use client";

import { Loader2, type LucideIcon } from "lucide-react";
import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

/**
 * 导航链接里的图标：点下去、新页面还没到之前换成转圈，让「点了有反应」看得见。
 * 必须放在 <Link> 里面：useLinkStatus 读的是这一个链接自己的状态，别的链接不受影响。
 * 没有脚本时它就是普通的图标。全站刻意不用 loading.tsx：那条路靠脚本把流式内容换进来，
 * 关掉脚本的访客会一直停在骨架屏上。
 */
export function PendingIcon({
  icon: Icon,
  className,
}: {
  icon: LucideIcon;
  className?: string;
}) {
  const { pending } = useLinkStatus();
  return pending ? (
    <Loader2 className={`${className} animate-spin`} aria-hidden="true" />
  ) : (
    <Icon className={className} aria-hidden="true" />
  );
}

/**
 * 只有文字的导航项（宽屏顶栏）：没有图标可以换转圈，就让文字轻轻呼吸，同样只在导航进行中。
 * animate-nav-pulse 是 1.2s 一轮的浅呼吸（见 @theme），一次软导航里能看见一两下。
 * 减少动态的人看到的是静止的文字，地址栏和页面标题照样会变。
 */
export function PendingText({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <span
      data-pending={pending ? "" : undefined}
      className={
        pending ? "animate-nav-pulse motion-reduce:animate-none" : undefined
      }
    >
      {children}
    </span>
  );
}
