import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "cn";

/** 页头里的轻量统计胶囊；数值或短句都由调用方提供。 */
export function StatPill({
  icon: Icon,
  children,
  className,
}: {
  icon: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("stat-pill", className)}>
      <Icon aria-hidden="true" />
      {children}
    </span>
  );
}
