"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/** 当前地址；window.location 和 URL 都满足这个形状。 */
export type CurrentLocation = {
  href: string;
  origin: string;
  pathname: string;
  search: string;
};

/**
 * 这一下点击算不算「要离开这一页」。算的话返回要去的地方，不算返回 null。
 * 新标签页、下载、带修饰键、同页锚点、邮件电话这些都不算。
 */
export function leavingHref(
  event: Pick<
    MouseEvent,
    "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "target"
  >,
  current: CurrentLocation,
): string | null {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return null;
  }
  const element =
    event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!element) return null;
  const anchor = element as HTMLAnchorElement;

  if (anchor.hasAttribute("download")) return null;
  if (anchor.target && anchor.target !== "_self") return null;
  const raw = (anchor.getAttribute("href") ?? "").trim();
  if (/^(javascript|mailto|tel|blob|data):/i.test(raw)) return null;

  let url: URL;
  try {
    url = new URL(anchor.href, current.href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // 还在这一页（只是滚到某个锚点）不算离开。
  if (
    url.origin === current.origin &&
    url.pathname === current.pathname &&
    url.search === current.search
  ) {
    return null;
  }
  return url.href;
}

/**
 * 有没保存的修改时，拦一下「离开这一页」：点了别的链接先问一句，关标签页、刷新、手输地址由浏览器自己问。
 * 浏览器的后退拦不住，所以编辑器另外在浏览器里留一份草稿；onBeforeLeave 让它在真要走的那一刻把最新的内容存进去。
 *
 * 只拦链接点击：保存成功后程序自己跳转不经过这里。
 */
export function UnsavedGuard({
  dirty,
  onBeforeLeave,
  title = "更改尚未保存",
  description = "现在离开后，本页刚刚做的修改不会存成记录。",
  confirmText = "不保存并离开",
  cancelText = "继续编辑",
  children,
}: {
  dirty: boolean;
  /** 要离开的这一刻调用：浏览器开口问之前、人选了「不保存并离开」之后、页面被收走时。 */
  onBeforeLeave?: () => void;
  title?: string;
  description?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  // 人已经选了「离开」：之后的点击不再拦，免得跳转途中又弹一次。
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return;

    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      onBeforeLeave?.();
      event.preventDefault();
      // 老一点的 Chrome 要看 returnValue 才弹提示。
      event.returnValue = "";
    };
    // 手机浏览器（尤其 Safari）关标签页、切去别的应用时不一定触发 beforeunload，pagehide 才一定会来。
    // 那时候问不了人，能做的只有把内容留下来。
    const pageHide = () => {
      if (!leaving.current) onBeforeLeave?.();
    };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || leaving.current) return;
      const href = leavingHref(event, window.location);
      if (!href) return;
      // 用捕获阶段：要在链接自己的处理器（包括 Next 的 Link）跑到之前拦下来。
      event.preventDefault();
      event.stopPropagation();
      setPending(href);
    };

    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("pagehide", pageHide);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("pagehide", pageHide);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, onBeforeLeave]);

  function leave() {
    const target = pending;
    if (!target) return;
    leaving.current = true;
    setPending(null);
    // 存不成记录，但浏览器里留着一份，回来还能接着写（对话框里是这么说的）。
    onBeforeLeave?.();
    const here = window.location;
    const there = new URL(target);
    if (there.origin === here.origin) {
      router.push(there.pathname + there.search + there.hash);
    } else {
      here.assign(target);
    }
  }

  return (
    <>
      {children}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={title}
        description={description}
        confirmText={confirmText}
        cancelText={cancelText}
        onConfirm={leave}
      />
    </>
  );
}
