import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "cn";

export type MetaTagProps = {
  icon: LucideIcon;
  children: ReactNode;
  /** 默认是淡淡的小标签；locked / unlocked 用来标出一条记录的锁定状态。 */
  tone?: "default" | "locked" | "unlocked";
};

/** 元信息里的小标签：图标加文字，例如心情、地点、第几天、是否上锁。 */
export function MetaTag({
  icon: Icon,
  children,
  tone = "default",
}: MetaTagProps) {
  return (
    <span
      className={cn(
        "inline-flex min-h-7 items-center gap-1 rounded-full px-2.5 text-xs",
        tone === "default" && "bg-surface-muted text-muted-foreground",
        // 文字用 accent-foreground 而不是 pink-dark：后者压在浅粉底上只有 4.0:1，小字号不够。
        tone === "locked" &&
          "border border-pink bg-pink-softer text-accent-foreground",
        tone === "unlocked" &&
          "border border-border bg-surface-soft text-muted-foreground",
      )}
    >
      <Icon className="size-3.5 shrink-0 text-pink" aria-hidden="true" />
      {children}
    </span>
  );
}
