import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ArrowRight, Layers, Sparkles, TrendingUp } from "lucide-react";
import { WeatherCardRainLayer } from "@/features/weather/weather-card-rain-layer";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { SectionHeading } from "@/components/ui/section-heading";
import { cn } from "cn";
import type { TarotPage } from "@/lib/api-types";
import { dotted } from "@/lib/format";
import { TarotDrawPanel } from "./tarot-draw-panel";
import { TarotHero } from "./tarot-hero";
import { TarotReadingView } from "./tarot-reading-view";
import styles from "./tarot-ritual.module.css";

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
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <TarotHero
        todayStatus={data.totalReadings > 0 ? data.todayStatus : undefined}
      />

      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          抽牌需要启用 JavaScript；已经抽过的牌和牌义在下面都能读到。
        </p>
      </noscript>

      <Card
        id="tarot-ritual"
        className={cn("tarot-table mt-8", styles.table)}
        data-js-only=""
        aria-labelledby="tarot-stage-title"
      >
        <TarotDrawPanel spreads={data.spreads} aiEnabled={data.aiEnabled} />
        <WeatherCardRainLayer />
      </Card>

      {data.totalReadings > 0 && (
        <section aria-labelledby="tarot-stats-title" className="mt-10">
          <h2 id="tarot-stats-title" className="sr-only">
            统计
          </h2>
          <dl className={styles.statsGrid}>
            <Stat
              icon={<Layers className="size-4" aria-hidden="true" />}
              label="一共抽了"
              value={data.totalReadings}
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
          <EmptyState
            icon={Sparkles}
            title="还没有抽过牌"
            description="洗一副，看看第一张是什么。"
            className={styles.emptyHistory}
          />
        ) : (
          <ul className={styles.historyGrid}>
            {data.history.map((reading, index) => (
              <li
                key={reading.id}
                className={styles.historyItem}
                style={
                  { "--history-index": Math.min(index, 7) } as CSSProperties
                }
              >
                <Link
                  href={`/tarot/readings/${reading.id}`}
                  prefetch={false}
                  className={cn("group bg-card", styles.historyCard)}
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
                  <span className={styles.historyAction}>
                    看牌意与解读
                    <ArrowRight
                      className={cn("size-3.5", styles.historyArrow)}
                      aria-hidden="true"
                    />
                  </span>
                  <WeatherCardRainLayer />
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
    <div className={cn("border border-border bg-card", styles.statCard)}>
      <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd
        className={cn(
          "mt-2 font-serif leading-tight",
          text
            ? cn("text-base sm:text-lg", styles.statValueText)
            : "text-3xl leading-none tabular-nums",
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
