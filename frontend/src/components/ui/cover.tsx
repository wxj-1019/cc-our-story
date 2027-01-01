"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { CoverFallback } from "./cover-fallback";

type CoverProps = {
  src: string;
  /** 旁边就是标题的装饰性图片传空串，读屏不会把同一句话念两遍。 */
  alt: string;
  /** 决定长宽比和圆角，由使用处给，例如 aspect-[4/3]。 */
  className?: string;
  /** 首屏以上的图提前加载，其余的等滚到附近再加载。 */
  eager?: boolean;
  /** 加载失败时换上的内容，例如头像的首字；不传则是一句提示。 */
  fallback?: ReactNode;
};

/**
 * 照片位。比例由使用处的类名定死，图片没到之前也不会跳动；加载失败时换成兜底内容。
 *
 * 图片到的那一下用 0.5s 浮现，不再「弹出」（样式 cover-in 在 globals.css，只在允许动效时生效）。
 * 脚本确认图还没到的标 pending（先隐着），onLoad 之后标 ready（播一次浮现）；
 * 脚本跑的时候图已经在了就标 done、不播，免得整页图片水合后又闪一遍。
 * 服务端渲染的标记上没有这个属性：关掉脚本的人看到的图片照常显示。
 *
 * 用普通的 img 而不是 next/image：优化器取图时不会带访客的 Cookie，上锁或仅成员可见的图片会被拦下。
 */
export function Cover({
  src,
  alt,
  className,
  eager = false,
  fallback,
}: CoverProps) {
  const [failed, setFailed] = useState(false);
  const [load, setLoad] = useState<"unknown" | "pending" | "ready" | "done">(
    "unknown",
  );
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const img = imageRef.current;
    if (!img) return;
    setLoad(img.complete ? "done" : "pending");
  }, [src]);

  return (
    <span data-slot="cover" className={cn("cover", className)}>
      {failed ? (
        <CoverFallback>{fallback}</CoverFallback>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- 私密图片要带 Cookie，不能走图片优化器
        <img
          ref={imageRef}
          src={src}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          data-cover={load === "unknown" ? undefined : load}
          onLoad={() =>
            setLoad((state) => (state === "pending" ? "ready" : state))
          }
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
