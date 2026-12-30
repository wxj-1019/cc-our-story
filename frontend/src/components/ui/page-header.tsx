import type { ReactNode } from "react";
import { cn } from "cn";

/** 全站统一的页头：英文小标、中文主标题、说明、统计和主要操作。 */
export function PageHeader({
  kicker,
  title,
  description,
  children,
  actions,
  align = "center",
  className,
}: {
  kicker: string;
  title: string;
  description?: string;
  children?: ReactNode;
  actions?: ReactNode;
  align?: "center" | "left";
  className?: string;
}) {
  return (
    <header
      className={cn(
        "page-header",
        align === "left" && "page-header-left",
        className,
      )}
    >
      <p className="page-kicker">
        <span aria-hidden="true" />
        {kicker}
      </p>
      <h1>{title}</h1>
      {description && <p className="page-description">{description}</p>}
      {/* 统计和操作放在同一个容器里：手机上由样式并成一行，页头不至于一叠五六层把内容顶出首屏。 */}
      {(children || actions) && (
        <div className="page-header-meta">
          {children && <div className="page-header-extras">{children}</div>}
          {actions && <div className="page-header-actions">{actions}</div>}
        </div>
      )}
    </header>
  );
}
