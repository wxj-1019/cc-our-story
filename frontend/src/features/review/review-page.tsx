import Link from "next/link";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { Kicker } from "@/components/ui/kicker";
import type { Review } from "@/lib/api-types";
import { dotted } from "@/lib/format";
import { AnimatedNumber } from "./animated-number";
import { PrintButton } from "./print-button";
import {
  barHeight,
  busiestText,
  formatNumber,
  monthSummary,
  statLines,
} from "./review-stats";

/**
 * 年度回顾：某一年的几项数字、哪个月写得最勤、这一年的心情、最常被翻开的一条。
 * 数字用 AnimatedNumber 滚到眼前时数上去（系统要求减少动态效果时直接是最终值）。
 * 打印或存 PDF 时去掉导航、年份切换和按钮，只留数字和两张图。
 */
export function ReviewPageView({ review }: { review: Review }) {
  const stats = statLines(review);
  const empty = review.momentCount === 0;

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16 print:max-w-none print:px-8 print:py-6">
      <header className="text-center print:break-inside-avoid print:text-left">
        <Kicker>YEAR IN REVIEW</Kicker>
        <h1 className="mt-4 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
          <span className="tabular-nums">{review.year}</span> 年度回顾
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          {review.personalMode
            ? "这一年记下的日子，用数字再回头看一遍。"
            : "这一年一起走过的日子，用数字再回头看一遍。"}
        </p>

        {review.years.length > 0 && (
          <nav
            aria-label="切换年份"
            className="mt-6 flex flex-wrap items-center justify-center gap-1 print:hidden"
          >
            {review.years.map((year) =>
              year === review.year ? (
                <span
                  key={year}
                  aria-current="page"
                  className="inline-flex h-11 min-w-14 items-center justify-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground tabular-nums"
                >
                  {year}
                </span>
              ) : (
                <Link
                  key={year}
                  href={`/review/${year}`}
                  prefetch={false}
                  className={cn(
                    buttonVariants({ variant: "ghost" }),
                    "h-11 min-w-14 rounded-full px-4 tabular-nums",
                  )}
                >
                  {year}
                </Link>
              ),
            )}
          </nav>
        )}

        <div className="mt-6 print:hidden">
          <PrintButton />
        </div>
        {/* 这句是给没有脚本的人看的提示，不该印在纸上。 */}
        <noscript>
          <p className="mt-6 text-xs text-muted-foreground print:hidden">
            想留一份纸质的？按 Ctrl+P（Mac 上是 ⌘P）就能打印，或者存成 PDF。
          </p>
        </noscript>
      </header>

      {empty ? (
        <section className="mt-10 rounded-3xl border border-border bg-card px-6 py-14 text-center shadow-card-sm print:shadow-none">
          <h2 className="font-serif text-2xl">{review.year} 年还没有记录</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {review.years.length > 0
              ? "换一年看看，上面是那些记下过日子的年份。"
              : "写下第一篇点点滴滴，年底就有一份可以回看的数字。"}
          </p>
          {review.years.length > 0 && (
            <div className="mt-6 print:hidden">
              <Link
                href="/review"
                prefetch={false}
                className={cn(
                  buttonVariants({
                    variant: "outline",
                    className: "rounded-full",
                  }),
                )}
              >
                看最近的一年
              </Link>
            </div>
          )}
        </section>
      ) : (
        <>
          <dl className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 print:break-inside-avoid">
            {stats.map(({ label, unit, value }) => (
              <div
                key={label}
                className="rounded-2xl border border-border bg-card px-4 py-5 text-center shadow-card-sm print:break-inside-avoid print:border-foreground/30 print:shadow-none"
              >
                <dt className="text-xs font-medium text-muted-foreground">
                  {label}
                </dt>
                <dd className="mt-2 font-serif text-4xl leading-none tabular-nums sm:text-5xl">
                  <AnimatedNumber value={value} />
                  <span className="ml-1.5 font-sans text-sm text-muted-foreground">
                    {unit}
                  </span>
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-6 grid gap-6 lg:grid-cols-2 print:grid-cols-2 print:gap-4">
            <MonthsChart months={review.months} />
            <MoodsChart moods={review.topMoods} />
          </div>

          {review.mostViewed && (
            <section
              aria-labelledby="review-most-viewed"
              className="mt-6 rounded-2xl border border-border bg-card px-5 py-6 text-center shadow-card-sm sm:px-6 print:break-inside-avoid print:shadow-none"
            >
              <h2 id="review-most-viewed" className="font-serif text-xl">
                这一年最常被翻开的一条
              </h2>
              <Link
                href={review.mostViewed.url}
                prefetch={false}
                className="mt-3 inline-block font-serif text-2xl leading-snug text-pink-dark underline-offset-4 hover:underline print:text-foreground"
              >
                {review.mostViewed.title}
              </Link>
              <p className="mt-2 text-xs text-muted-foreground">
                <time dateTime={review.mostViewed.momentDate}>
                  {dotted(review.mostViewed.momentDate)}
                </time>{" "}
                · 建站以来被翻开 {formatNumber(review.mostViewed.viewCount)} 次
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/**
 * 十二个月的柱状图：纯 CSS，柱子高度按最多的那个月折算。
 * 打印时柱子换成实色，并声明「颜色要原样印」：浏览器默认不印背景色，不这样的话
 * 没勾「背景图形」打出来的纸上两张图是空的。
 */
function MonthsChart({ months }: { months: Review["months"] }) {
  const max = Math.max(0, ...months.map(({ count }) => count));

  return (
    <section
      aria-labelledby="review-months"
      // 卡片自己当容器：下面的月份标签按卡片的宽窄决定写不写「月」字。
      className="@container rounded-2xl border border-border bg-card p-5 shadow-card-sm sm:p-6 print:break-inside-avoid print:shadow-none"
    >
      <h2 id="review-months" className="font-serif text-xl">
        哪个月写得最勤
      </h2>
      {/* 整张图对读屏来说是一张「图片」，说明是一句把十二个月都念完的话；里面的小字不再逐个念。 */}
      {/* 柱子和月份标签各占同样宽的十二格，上下才对得齐。 */}
      <div
        role="img"
        aria-label={monthSummary(months)}
        className="mt-5 grid h-40 grid-cols-12 gap-1.5 sm:gap-2.5"
      >
        {months.map(({ month, count }) => (
          <div
            key={month}
            aria-hidden="true"
            className="flex h-full min-w-0 flex-col items-center justify-end gap-1.5"
          >
            <span className="text-[0.6875rem] leading-none text-muted-foreground tabular-nums">
              {count > 0 ? formatNumber(count) : ""}
            </span>
            <div
              className="w-full rounded-t-lg bg-pink/75 print:bg-muted-foreground print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]"
              style={{ height: `${barHeight(count, max)}%` }}
            />
          </div>
        ))}
      </div>
      <div
        aria-hidden="true"
        className="mt-2 grid grid-cols-12 gap-1.5 sm:gap-2.5"
      >
        {months.map(({ month }) => (
          <span
            key={month}
            className="text-center text-[0.6875rem] whitespace-nowrap text-muted-foreground tabular-nums"
          >
            {month}
            {/* 卡片窄的时候（手机上、桌面的两栏里、A4 纸上）一格放不下「10 月」，只标数字。
                一格要 28px 左右才放得下；内容区不到 512px 时十二格摊不开，桌面上正好是 426px。 */}
            <span className="hidden @min-[32rem]:inline"> 月</span>
          </span>
        ))}
      </div>
      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        {busiestText(months)}
      </p>
    </section>
  );
}

/** 心情：出现最多的几种，各占多长的一条。 */
function MoodsChart({ moods }: { moods: Review["topMoods"] }) {
  const max = Math.max(0, ...moods.map(({ count }) => count));

  return (
    <section
      aria-labelledby="review-moods"
      className="rounded-2xl border border-border bg-card p-5 shadow-card-sm sm:p-6 print:break-inside-avoid print:shadow-none"
    >
      <h2 id="review-moods" className="font-serif text-xl">
        这一年的心情
      </h2>
      <ul className="mt-5 space-y-3">
        {moods.map(({ mood, count }) => (
          <li
            key={mood}
            className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm"
          >
            <span className="truncate">{mood}</span>
            <span
              aria-hidden="true"
              className="block h-2.5 overflow-hidden rounded-full bg-surface-muted"
            >
              <span
                className="block h-full rounded-full bg-pink/75 print:bg-muted-foreground print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]"
                style={{ width: `${max > 0 ? (count / max) * 100 : 0}%` }}
              />
            </span>
            <span className="text-right text-muted-foreground tabular-nums">
              {count} 篇
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        出现最多的三种心情，没填心情的记录算作「日常」。
      </p>
    </section>
  );
}
