import {
  CalendarDays,
  Image as ImageIcon,
  Lock,
  MapPin,
  Smile,
} from "lucide-react";
import Link from "next/link";
import { Cover } from "@/components/ui/cover";
import { CoverFallback } from "@/components/ui/cover-fallback";
import type { MomentCard } from "@/lib/api-types";
import { dotted } from "@/lib/format";
import { WeatherCardRainLayer } from "@/features/weather/weather-card-rain-layer";

/** 没有封面时的占位：上锁的记录显示锁，其余显示图片图标。 */
export function CoverPlaceholder({
  locked,
  className,
}: {
  locked?: boolean;
  className?: string;
}) {
  const Icon = locked ? Lock : ImageIcon;
  return (
    <span className={`cover ${className ?? ""}`} aria-hidden="true">
      <CoverFallback>
        <Icon className="size-7" />
      </CoverFallback>
    </span>
  );
}

type MomentTileProps = {
  moment: MomentCard;
  eager?: boolean;
};

/** 首页、列表页这些网格里的一张记录卡片：封面在上，标题和摘要在下，整张卡是一个链接。 */
export function MomentTile({ moment, eager = false }: MomentTileProps) {
  return (
    <Link
      href={moment.url}
      prefetch={false}
      className="moment-tile group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card-sm transition-shadow hover:shadow-card-md"
    >
      {moment.cover ? (
        <Cover
          src={moment.cover}
          alt=""
          eager={eager}
          className="aspect-[4/3]"
        />
      ) : (
        <CoverPlaceholder locked={moment.isLocked} className="aspect-[4/3]" />
      )}
      <span className="flex flex-1 flex-col gap-2 p-4">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-3.5" aria-hidden="true" />
            <time dateTime={moment.momentDate}>
              {dotted(moment.momentDate)}
            </time>
          </span>
          {moment.mood && (
            <span className="inline-flex items-center gap-1">
              <Smile className="size-3.5" aria-hidden="true" />
              {moment.mood}
            </span>
          )}
          {moment.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden="true" />
              {moment.location}
            </span>
          )}
          {moment.loveDay > 0 && <span>第 {moment.loveDay} 天</span>}
        </span>
        <span className="font-serif text-lg leading-snug">{moment.title}</span>
        {moment.excerpt && (
          <span className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
            {moment.excerpt}
          </span>
        )}
      </span>
      <WeatherCardRainLayer />
    </Link>
  );
}
