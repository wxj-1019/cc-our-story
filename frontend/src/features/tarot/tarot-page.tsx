import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowRight,
  CalendarDays,
  Layers,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { WeatherCardRainLayer } from "@/features/weather/weather-card-rain-layer";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatPill } from "@/components/ui/stat-pill";
import { cn } from "cn";
import type { TarotPage } from "@/lib/api-types";
import { dotted } from "@/lib/format";
import { TarotDrawPanel } from "./tarot-draw-panel";
import { TarotReadingView } from "./tarot-reading-view";

type TarotPageViewProps = {
  data: TarotPage;
};

/** 花色的中文名，用在「最常出现的牌」里。 */
const SUITS: Record<string, string> = {
  wands: "权杖",
  cups: "圣杯",
  swords: "宝剑",
  pentacles: "星币",
};

/** 「星星 ×3」这样的说明，统计胶囊用。 */
export function topCardsText(topCards: TarotPage["topCards"]): string {
  return topCards.length === 0
    ? "还没有出现过的牌"
    : topCards.map((top) => `${top.name} ×${top.count}`).join("、");
}

/** 一张牌属于哪一组：大阿卡纳，或者花色名。 */
export function arcanaName(arcana: string): string {
  return arcana === "major" ? "大阿卡纳" : (SUITS[arcana] ?? arcana);
}

/** 塔罗占卜：牌桌、统计、两个人抽过的牌。抽牌要 JavaScript；抽过的记录和牌义不靠它也读得到。 */
export function TarotPageView({ data }: TarotPageViewProps) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <PageHeader
        kicker="TAROT"
        title="塔罗占卜"
        description="带着一个问题抽几张牌，把心里的头绪照出来。"
      >
        {data.totalReadings > 0 && (
          <StatPill icon={Layers}>{`共 ${data.totalReadings} 次`}</StatPill>
        )}
        {data.todayReadings > 0 && (
          <StatPill
            icon={CalendarDays}
          >{`今天 ${data.todayReadings} 次`}</StatPill>
        )}
      </PageHeader>

      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          抽牌需要启用 JavaScript；已经抽过的牌和牌义在下面都能读到。
        </p>
      </noscript>

      <Card className="tarot-table mt-8" data-js-only="">
        <CardHeader className="text-center">
          <CardTitle className="font-serif text-lg">抽一张</CardTitle>
          <CardDescription>
            牌面只是一面镜子，帮你看清此刻的心绪；怎么选，仍在你们手里。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TarotDrawPanel spreads={data.spreads} aiEnabled={data.aiEnabled} />
        </CardContent>
        <WeatherCardRainLayer />
      </Card>

      {data.totalReadings > 0 && (
        <section aria-labelledby="tarot-stats-title" className="mt-10">
          <h2 id="tarot-stats-title" className="sr-only">
            统计
          </h2>
          <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Stat
              icon={<Layers className="size-4" aria-hidden="true" />}
              label="一共抽了"
              value={data.totalReadings}
              unit="次"
            />
            <Stat
              icon={<CalendarDays className="size-4" aria-hidden="true" />}
              label="今天抽了"
              value={data.todayReadings}
              unit="次"
            />
            <Stat
              icon={<Sparkles className="size-4" aria-hidden="true" />}
              label="抽到大阿卡纳"
              value={data.majorCardCount}
              unit="张"
            />
            <Stat
              icon={<TrendingUp className="size-4" aria-hidden="true" />}
              label="最常出现"
              text={topCardsText(data.topCards)}
              note={`${data.cards.length} 张牌里出现次数最多的 ${data.topCards.length} 张`}
            />
          </dl>
        </section>
      )}

      <section
        id="history"
        className="mt-12"
        aria-labelledby="tarot-history-title"
      >
        <SectionHeading
          id="tarot-history-title"
          kicker="HISTORY"
          title="我们抽过的牌"
          note={
            data.totalCount > 0
              ? `共 ${data.totalCount} 次，两个人的都在这里`
              : undefined
          }
        />
        {data.history.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
            还没有抽过牌。洗一副，看看第一张是什么。
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.history.map((reading) => (
              <li key={reading.id}>
                <Link
                  href={`/tarot/readings/${reading.id}`}
                  prefetch={false}
                  className="group flex h-full flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-card-sm transition-shadow hover:shadow-card-md"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="font-medium text-pink-dark">
                      {reading.spreadName}
                    </span>
                    <span>
                      {reading.authorName} · {dotted(reading.day)}
                    </span>
                  </div>
                  <TarotReadingView
                    reading={reading}
                    compact
                    className="flex-1"
                  />
                  <span className="inline-flex items-center gap-1 text-xs text-pink-dark">
                    看牌意
                    <ArrowRight
                      className="size-3.5 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Pagination
          page={data.page}
          totalPages={data.totalPages}
          basePath="/tarot"
          label="翻看占卜记录"
        />
      </section>
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  unit,
  text,
  note,
}: {
  icon: ReactNode;
  label: string;
  value?: number;
  unit?: string;
  text?: string;
  note?: string;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card px-4 py-5 shadow-card-sm">
      <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd
        className={cn(
          "mt-2 font-serif leading-tight",
          text ? "text-base sm:text-lg" : "text-3xl leading-none tabular-nums",
        )}
      >
        {text ?? value}
        {unit && (
          <span className="ml-1 font-sans text-sm text-muted-foreground">
            {unit}
          </span>
        )}
        {/* 说明放在 dd 里面：dl 的分组里只允许 dt 和 dd */}
        {note && (
          <span className="mt-1.5 block font-sans text-xs leading-relaxed text-muted-foreground">
            {note}
          </span>
        )}
      </dd>
    </div>
  );
}
