import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * 照片位里的兜底内容：铺满整个照片位并居中，可以是一句提示，也可以是一个图标或一个字。
 * 配合 .cover 使用，长宽比由使用处给。
 */
export function CoverFallback({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("cover-failed", className)}>
      {children ?? "这张图没能加载出来"}
    </span>
  );
}
