"use client";

import { useEffect } from "react";
import { apiSend } from "@/lib/client-api";
import type { Ack } from "@/lib/api-types";

// 同一次打开站点期间，一篇记录只记一次：组件因为路由刷新等原因重新挂载时不重复计数。
const recorded = new Set<string>();

/**
 * 正文显示出来以后告诉后端「这一篇被看过一次」。
 * 年度回顾里的「最常被翻开」靠这一次次记下来；上锁没解开的记录不会渲染这个组件。
 */
export function ViewRecorder({ slug }: { slug: string }) {
  useEffect(() => {
    if (recorded.has(slug)) return;
    recorded.add(slug);
    // 记不上也不打扰访客。
    apiSend<Ack>(`/api/v1/moments/${encodeURIComponent(slug)}/view`, {}).catch(
      () => {},
    );
  }, [slug]);

  return null;
}
