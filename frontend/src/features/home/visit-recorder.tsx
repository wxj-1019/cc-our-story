"use client";

import { useEffect } from "react";
import type { Ack } from "@/lib/api-types";
import { apiSend } from "@/lib/client-api";

// 同一次打开站点期间，一个人一天只报一次：首页因为路由刷新等原因重新挂载时不重复请求。
const recorded = new Set<string>();

/**
 * 成员打开首页时报一声「今天来过」，每日来访的心意由后端按天去重后发放。
 * 不靠「页面被取了几次」来记：Next 的预取和刷新都会多取几次，那样会虚增。
 * 只在已登录时由首页渲染，所以这里的三个值一定是有的。
 */
export function VisitRecorder({
  today,
  userId,
}: {
  today: string;
  userId: number;
}) {
  useEffect(() => {
    const key = `${today}:${userId}`;
    if (recorded.has(key)) return;
    recorded.add(key);
    // 记不上也不打扰访客。
    apiSend<Ack>("/api/v1/visit", {}).catch(() => {});
  }, [today, userId]);

  return null;
}
