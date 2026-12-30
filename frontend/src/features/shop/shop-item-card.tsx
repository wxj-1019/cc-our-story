import type { ReactNode } from "react";
import { Cover } from "@/components/ui/cover";
import { CoverPlaceholder } from "@/features/moments/moment-tile";
import { dotted } from "@/lib/format";
import type { ShopCardData } from "@/lib/api-types";

/** 商城、仓库和后台共用的一张心愿卡片；按钮和链接由调用方放在 children 里。 */
export function ShopItemCard({
  item,
  children,
}: {
  item: ShopCardData;
  children?: ReactNode;
}) {
  return (
    <article
      id={`wish-${item.id}`}
      aria-labelledby={`wish-title-${item.id}`}
      tabIndex={-1}
      className={`flex flex-col rounded-3xl border border-border ${item.isFinal ? "bg-surface-soft" : "bg-card"} p-5 shadow-card-sm`}
    >
      {item.cover ? (
        <Cover
          src={item.cover}
          alt={item.title}
          className="aspect-[4/3] rounded-2xl"
        />
      ) : (
        <CoverPlaceholder className="aspect-[4/3] rounded-2xl" />
      )}
      <div className="mt-4 flex items-start justify-between gap-2">
        <h2
          id={`wish-title-${item.id}`}
          className="min-w-0 font-serif text-xl leading-snug [overflow-wrap:anywhere]"
        >
          {item.title}
        </h2>
        <span className="shrink-0 rounded-full bg-pink-softer px-2.5 py-1 text-sm font-medium text-accent-foreground">
          {item.price} 心意
        </span>
      </div>
      {item.description && (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {item.description}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span
          className={`rounded-full bg-surface-muted px-2.5 py-0.5 tone-${item.statusTone}`}
        >
          {item.statusName}
        </span>
        <span>{item.sellerName}</span>
        <span>{item.redeemName}</span>
        {item.isPrivate && <span>仅双方可见</span>}
      </div>
      {item.deadline && (
        <p className="mt-2 text-xs text-muted-foreground">
          {item.isExpiringSoon
            ? `还剩 ${item.daysLeft} 天`
            : `到 ${dotted(item.deadline)} 截止`}
        </p>
      )}
      {children && (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
          {children}
        </div>
      )}
    </article>
  );
}
