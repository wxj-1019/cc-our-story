import {
  CalendarHeart,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Cover } from "@/components/ui/cover";
import { MetaTag } from "@/components/ui/meta-tag";
import { PageHeader } from "@/components/ui/page-header";
import { QueryForm } from "@/components/ui/query-form";
import {
  calendarPath,
  chunked,
  daysUntilText,
  nextOccurrence,
  occurrenceText,
} from "@/features/anniversaries/anniversary-query";
import { kindIcon } from "@/features/anniversaries/anniversary-kind";
import type {
  Anniversaries,
  Anniversary,
  CalendarCell,
  CalendarMonth,
} from "@/lib/api-types";
import { dotted } from "@/lib/format";

/** 时间轴和每年提醒先各给几条，其余的收在一起，点一次全展开。 */
const BATCH = 10;

const WEEKDAYS = [
  ["一", "星期一"],
  ["二", "星期二"],
  ["三", "星期三"],
  ["四", "星期四"],
  ["五", "星期五"],
  ["六", "星期六"],
  ["日", "星期日"],
] as const;

const selectClass =
  "h-11 rounded-xl border border-input bg-card px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30";

/**
 * 纪念日：总览、今天的日子、时间轴、每年提醒和一张公历/农历月历。
 *
 * 月历看哪个月写在地址里（?calendar=lunar&year=2026&month=11）：上一个月、下一个月、换历法都是链接，
 * 没有脚本照样能用；有脚本时 Next 只换内容、不把页面滚回顶部。
 * 名单一次全给：长的名单把第一批以后的收在一个可以点开的地方，也不靠脚本。
 */
export function AnniversariesPageView({
  data,
  authenticated,
}: {
  data: Anniversaries;
  authenticated: boolean;
}) {
  const today = data.timeline.filter((item) => item.isToday);
  // 「下一个日子」在所有还会来的日子里挑最近的（每年提醒只列每年重复的）
  const next = nextOccurrence(data.timeline);
  const empty = data.timeline.length === 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
      <PageHeader
        kicker="ANNIVERSARIES"
        title="纪念日"
        description="一些日子经过以后，仍然值得被重新看见。"
      />

      {today.length > 0 && <TodayBanner items={today} />}

      <Overview
        totalCount={data.totalCount}
        privateCount={data.privateCount}
        next={next}
        upcomingCount={data.upcoming.length}
      />

      <div className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-8">
        <section aria-labelledby="anniversaries-timeline">
          <h2
            id="anniversaries-timeline"
            className="font-serif text-2xl leading-tight sm:text-3xl"
          >
            时间轴
          </h2>
          {empty ? (
            <div className="mt-5 rounded-3xl border border-border bg-card px-6 py-12 text-center shadow-card-sm">
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-pink-softer text-pink-dark">
                <CalendarHeart className="size-7" aria-hidden="true" />
              </span>
              <h3 className="mt-5 font-serif text-xl">时间轴还是空的</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                添加一个纪念日，它就会从这里开始。
              </p>
              {authenticated && (
                <div className="mt-6">
                  {/* 纪念日的后台还没搬到新前端，先去原来的那一页。 */}
                  <ButtonLink
                    href="/admin/anniversaries"
                    className="rounded-full"
                  >
                    去添加一个
                  </ButtonLink>
                </div>
              )}
            </div>
          ) : (
            <Reveal
              items={data.timeline}
              className="mt-5"
              noun="日子"
              render={(item) => <TimelineEntry key={item.id} item={item} />}
            />
          )}
        </section>

        <section
          aria-labelledby="anniversaries-upcoming"
          className="flex flex-col"
        >
          <h2
            id="anniversaries-upcoming"
            className="font-serif text-2xl leading-tight sm:text-3xl"
          >
            每年提醒
          </h2>
          {data.upcoming.length === 0 ? (
            // 这张卡没有按钮，天然比左边「时间轴」的空状态矮；撑满列高再把内容居中，两列底边就对齐了。
            <div className="mt-5 flex flex-1 flex-col justify-center rounded-3xl border border-border bg-card px-6 py-12 text-center shadow-card-sm">
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-pink-softer text-pink-dark">
                <Sparkles className="size-7" aria-hidden="true" />
              </span>
              <h3 className="mt-5 font-serif text-xl">没有年度提醒</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                给一个日子打开「每年重复」，它就会出现在这里。
              </p>
            </div>
          ) : (
            <Reveal
              items={data.upcoming}
              className="mt-5"
              noun="提醒"
              render={(item) => <UpcomingEntry key={item.id} item={item} />}
            />
          )}
        </section>
      </div>

      <AnniversaryCalendarView calendar={data.calendar} />
    </div>
  );
}

function TodayBanner({ items }: { items: Anniversary[] }) {
  return (
    <section
      aria-labelledby="anniversaries-today"
      className="mt-8 rounded-3xl border border-pink/40 bg-pink-softer px-6 py-6 text-center shadow-card-sm sm:mt-10"
    >
      <h2
        id="anniversaries-today"
        className="inline-flex items-center justify-center gap-2 font-serif text-2xl text-foreground"
      >
        <Sparkles className="size-5 text-pink-dark" aria-hidden="true" />
        今天就是
      </h2>
      <ul className="mt-3 flex flex-wrap justify-center gap-x-8 gap-y-3">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1"
          >
            <Link
              href={item.url}
              prefetch={false}
              className="font-medium text-accent-foreground underline-offset-4 hover:underline"
            >
              {item.title}
            </Link>
            <span className="text-sm text-muted-foreground">
              {item.years > 0
                ? `${item.years} 周年`
                : `第 ${item.dayNumber} 天`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Overview({
  totalCount,
  privateCount,
  next,
  upcomingCount,
}: {
  totalCount: number;
  privateCount: number;
  next: Anniversary | undefined;
  upcomingCount: number;
}) {
  // 手机和平板是两列：最要紧的「下一个日子」排第一个、占满整行，其余两两一排；
  // 剩下的张数是单数时最后一张也占满，不留半行空着。宽屏一排四列，顺序不变。
  const restCount = 2 + (privateCount > 0 ? 1 : 0);
  return (
    <dl className="mt-8 grid grid-cols-2 gap-3 sm:mt-10 sm:gap-4 lg:grid-cols-4">
      <OverviewCard
        className="col-span-2 lg:col-span-1"
        label="下一个日子"
        value={next?.title ?? "暂时没有"}
        note={next ? daysUntilText(next.daysUntil) : "即将到来的日期"}
        wide
      />
      <OverviewCard
        label="全部回忆"
        value={String(totalCount)}
        note="个被记住的日子"
      />
      {privateCount > 0 && (
        <OverviewCard
          label="私密收藏"
          value={String(privateCount)}
          note="个被珍藏起来的特别日子"
        />
      )}
      <OverviewCard
        className={restCount % 2 === 1 ? "col-span-2 lg:col-span-1" : undefined}
        label="年度提醒"
        value={String(upcomingCount)}
        note="个每年都会重逢的日期"
      />
    </dl>
  );
}

function OverviewCard({
  label,
  value,
  note,
  wide = false,
  className,
}: {
  label: string;
  value: string;
  note: string;
  wide?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card px-4 py-5 text-center shadow-card-sm",
        className,
      )}
    >
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      {/* 下一个日子的标题可能很长：手机上字号小一点，最多两行，再长就截断。 */}
      <dd
        className={cn(
          "mt-2 font-serif leading-snug text-foreground",
          wide ? "line-clamp-2 text-xl sm:text-2xl" : "text-2xl tabular-nums",
        )}
        title={wide ? value : undefined}
      >
        {value}
      </dd>
      <dd className="mt-1 text-xs text-muted-foreground">{note}</dd>
    </div>
  );
}

/**
 * 一份名单：第一批直接列出来，其余的收在一个可以点开的 <details> 里，点一次全出来。
 * 只套这一层，不再一批套一批：那样名单越长套得越深，最里面的卡片被挤得越来越窄，人也要连点好几次。
 * 没有脚本也能点开；有脚本时浏览器自己管，不用水合。
 */
function Reveal<T>({
  items,
  render,
  noun,
  className,
}: {
  items: T[];
  /** render 出来的得是带 key 的 <li>。 */
  render: (item: T) => ReactNode;
  /** 收起来的那几条叫什么：「再看 13 个日子」。 */
  noun: string;
  className?: string;
}) {
  const first = items.slice(0, BATCH);
  const rest = items.slice(BATCH);

  return (
    <div className={className}>
      <ol className="space-y-3">{first.map((item) => render(item))}</ol>
      {rest.length > 0 && (
        <details className="group mt-3 rounded-2xl border border-border bg-card shadow-card-sm">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center gap-1.5 px-5 py-3 text-center text-sm font-medium text-pink-dark transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            {`再看 ${rest.length} 个${noun}`}
            <ChevronDown
              className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <div className="border-t border-border px-3 py-3 sm:px-4">
            <ol className="space-y-3">{rest.map((item) => render(item))}</ol>
          </div>
        </details>
      )}
    </div>
  );
}

function TimelineEntry({ item }: { item: Anniversary }) {
  const Icon = kindIcon(item.kind);
  const date = dotted(item.originalDate);

  return (
    <li className="relative grid grid-cols-1 gap-2 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-4">
      {/* 日期块：手机上并进卡片的标签行（见下），宽屏上单独占左边一栏。 */}
      <div className="relative z-10 hidden justify-center self-start sm:flex">
        <time
          dateTime={item.originalDate}
          className="flex w-[6rem] flex-col items-center rounded-2xl border border-border bg-card py-2.5 text-foreground shadow-card-sm"
        >
          <strong className="font-serif text-3xl leading-none tabular-nums">
            {date.slice(8)}
          </strong>
          <span className="mt-1 text-[0.6875rem] font-semibold tracking-[0.1em] text-pink-dark tabular-nums">
            {date.slice(0, 7)}
          </span>
        </time>
      </div>

      <Link
        href={item.url}
        prefetch={false}
        className="group flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-card p-4 text-foreground shadow-card-sm transition-shadow hover:shadow-card-md sm:p-5"
      >
        <span className="flex flex-wrap gap-1.5">
          <span className="inline-flex sm:hidden">
            <MetaTag icon={CalendarHeart}>
              <time dateTime={item.originalDate}>{date}</time>
            </MetaTag>
          </span>
          <MetaTag icon={Icon}>{item.kindName}</MetaTag>
          {item.calendarType === "lunar" && item.lunarDate && (
            <MetaTag icon={Sparkles}>{item.lunarDate}</MetaTag>
          )}
          {item.isPrivate && (
            <MetaTag icon={Lock} tone="locked">
              私密
            </MetaTag>
          )}
        </span>
        <span className="font-serif text-xl leading-snug">{item.title}</span>
        {item.coverUrl && (
          <Cover
            src={item.cover}
            alt=""
            className="aspect-[16/9] w-full rounded-xl"
          />
        )}
        {item.summary && (
          <span className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {item.summary}
          </span>
        )}
        <span className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2 text-xs text-muted-foreground">
          <span>{occurrenceText(item)}</span>
          <span className="inline-flex items-center gap-1 text-pink-dark">
            查看这个日子
            <ChevronRight
              className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </span>
        </span>
      </Link>
    </li>
  );
}

function UpcomingEntry({ item }: { item: Anniversary }) {
  const days = item.daysUntil ?? 0;

  return (
    <li>
      <Link
        href={item.url}
        prefetch={false}
        className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-3 text-foreground shadow-card-sm transition-shadow hover:shadow-card-md sm:p-4"
      >
        <span className="grid w-17 shrink-0 place-items-center rounded-xl bg-pink-softer px-1.5 py-2 text-center text-accent-foreground">
          {days === 0 ? (
            <span className="font-serif text-lg leading-none">今天</span>
          ) : (
            <>
              <span className="font-serif text-2xl leading-none tabular-nums">
                {days}
              </span>
              <span className="mt-0.5 text-[0.6875rem] leading-none">天后</span>
            </>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-serif text-lg leading-snug">
            {item.title}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {item.calendarType === "lunar"
              ? item.lunarDate
              : dotted(item.originalDate)}
            {/* 接口给的年数是按下一次发生的日期算的，所以这里不用再加一。 */}
            {item.years > 0 && ` · ${item.years} 周年`}
          </span>
        </span>
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </Link>
    </li>
  );
}

function AnniversaryCalendarView({ calendar }: { calendar: CalendarMonth }) {
  const lunar = calendar.lunar;
  const monthLabel = calendar.months.find(
    (option) => option.value === calendar.monthKey,
  )?.label;
  const monthTitle = lunar
    ? `${calendar.year} 年 ${monthLabel ?? `${calendar.month} 月`}`
    : `${calendar.year} 年 ${calendar.month} 月`;
  const rows = chunked(calendar.cells, 7);
  const agendaDays = calendar.cells.filter((cell) => cell.records.length > 0);
  // 年份从最早的纪念日到十年后（接口已经把正在看的年份夹在这个范围里），从新到旧
  const years = Array.from(
    { length: calendar.maximumYear - calendar.minimumYear + 1 },
    (_, index) => calendar.minimumYear + index,
  ).sort((a, b) => b - a);

  const iconButton = cn(
    buttonVariants({ variant: "ghost", size: "icon" }),
    "rounded-full",
  );

  return (
    <section aria-labelledby="anniversaries-calendar" className="mt-14">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2
            id="anniversaries-calendar"
            className="font-serif text-2xl leading-tight sm:text-3xl"
          >
            纪念日日历
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            按公历或者农历翻一翻，看看哪一天有日子要过。
          </p>
        </div>
        <div
          role="group"
          aria-label="按哪种历法看"
          className="flex rounded-full border border-border bg-card p-1"
        >
          <CalendarMode current={!lunar} href={calendarPath({ lunar: false })}>
            公历
          </CalendarMode>
          <CalendarMode current={lunar} href={calendarPath({ lunar: true })}>
            农历
          </CalendarMode>
        </div>
      </div>

      <div className="mt-5 rounded-3xl border border-border bg-card p-4 shadow-card-sm sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="切换月份" className="flex items-center gap-1">
            <Link
              href={calendarPath({ lunar, ...calendar.previous })}
              prefetch={false}
              scroll={false}
              aria-label="上一个月"
              className={iconButton}
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </Link>
            <Link
              href={calendarPath({ lunar, ...calendar.next })}
              prefetch={false}
              scroll={false}
              aria-label="下一个月"
              className={iconButton}
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          </nav>

          {/* 选年份和月份：一张靠地址参数工作的表单，没有脚本也能提交。 */}
          <QueryForm
            basePath="/anniversaries"
            aria-label="选择月份"
            className="flex flex-wrap items-center gap-2"
          >
            {lunar && <input type="hidden" name="calendar" value="lunar" />}
            <label htmlFor="calendar-year" className="sr-only">
              年份
            </label>
            {/* 两个下拉的 key 跟着地址里的年月走：翻月、换历法是站内跳转，这个表单不会重新挂载，
                而非受控的下拉只在挂载时认一次 defaultValue，不给 key 的话月历翻了、下拉还停在旧月份。 */}
            <select
              key={calendar.year}
              id="calendar-year"
              name="year"
              defaultValue={calendar.year}
              className={cn(selectClass, "w-28")}
            >
              {years.map((year) => (
                <option key={year} value={year}>
                  {year} 年
                </option>
              ))}
            </select>
            <label htmlFor="calendar-month" className="sr-only">
              月份
            </label>
            <select
              key={calendar.monthKey}
              id="calendar-month"
              name="month"
              defaultValue={calendar.monthKey}
              className={selectClass}
            >
              {calendar.months.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-11 rounded-xl",
              )}
            >
              查看
            </button>
          </QueryForm>

          <Link
            href={calendarPath({ lunar })}
            prefetch={false}
            scroll={false}
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "h-11 rounded-full text-muted-foreground",
            )}
          >
            回到今天
          </Link>
          <p
            className="ml-auto font-serif text-xl tabular-nums"
            aria-live="polite"
          >
            {monthTitle}
          </p>
        </div>

        <table className="anniversary-calendar-desktop mt-4 w-full table-fixed border-separate border-spacing-1 text-left">
          <caption className="sr-only">
            {monthTitle}
            {lunar ? "，农历" : "，公历"}
          </caption>
          <thead>
            <tr>
              {WEEKDAYS.map(([short, full]) => (
                <th
                  key={full}
                  scope="col"
                  className="pb-1.5 text-center text-xs font-medium text-muted-foreground"
                >
                  {/* 表头只写一个字省地方；全称写给读屏（得是真正的文字，光有 aria-label 会被当成空表头）。 */}
                  <span aria-hidden="true">{short}</span>
                  <span className="sr-only">{full}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {row.map((cell) => (
                  <CalendarDay key={cell.solarDate} cell={cell} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        <div
          className="anniversary-agenda mt-5"
          role="region"
          aria-label={`${monthTitle}，${lunar ? "农历" : "公历"}`}
        >
          <h3 className="font-serif text-lg">当月记录</h3>
          {agendaDays.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              这个月没有纪念日。
            </p>
          ) : (
            <ol className="mt-3 grid gap-3">
              {agendaDays.map((cell) => (
                <li
                  key={cell.solarDate}
                  className="rounded-2xl bg-surface-soft p-3"
                >
                  <p className="text-xs text-muted-foreground">
                    {cell.solarLabel} · {cell.lunarLabel}
                  </p>
                  <ul className="mt-2 grid gap-1.5">
                    {cell.records.map((record) => (
                      <li key={record.id}>
                        <Link
                          href={record.url}
                          prefetch={false}
                          className="flex min-h-11 items-center rounded-xl bg-card px-3 py-2 text-sm font-medium text-accent-foreground transition-colors hover:bg-pink-softer"
                        >
                          {record.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}

function CalendarMode({
  current,
  href,
  children,
}: {
  current: boolean;
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      scroll={false}
      aria-current={current ? "true" : undefined}
      className={cn(
        "inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none",
        current
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
      )}
    >
      {children}
    </Link>
  );
}

function CalendarDay({ cell }: { cell: CalendarCell }) {
  return (
    <td className="align-top">
      <div
        className={cn(
          "flex min-h-16 flex-col gap-0.5 rounded-xl px-1.5 py-1.5 sm:min-h-20 sm:px-2 sm:py-2",
          cell.isToday && "bg-pink-softer ring-1 ring-pink",
        )}
      >
        <span className="sr-only">
          {cell.solarLabel}，{cell.weekday}，{cell.lunarLabel}
          {cell.isToday ? "，今天" : ""}
        </span>
        <span aria-hidden="true" className="flex flex-col">
          {/* 不属于这个月的日子把数字变成次要色。不用整体调淡透明度：那样下面的农历小字对比度不够。 */}
          <span
            className={cn(
              "leading-5 tabular-nums",
              cell.isToday
                ? "font-medium text-accent-foreground"
                : cell.outside
                  ? "font-normal text-muted-foreground"
                  : "font-medium",
            )}
          >
            {cell.primary}
          </span>
          <span className="truncate text-[0.6875rem] leading-4 text-muted-foreground">
            {cell.secondary}
          </span>
        </span>
        {cell.records.length > 0 && (
          <ul className="mt-0.5 space-y-0.5">
            {cell.records.map((record) => (
              <li key={record.id}>
                {/* 悬停时用深一档的粉：白字压在普通的粉上只有 3:1，这里字小，要够 4.5:1。 */}
                <Link
                  href={record.url}
                  prefetch={false}
                  className="block truncate rounded-md bg-pink-soft px-1 text-[0.6875rem] leading-5 font-medium text-accent-foreground transition-colors hover:bg-pink-dark hover:text-primary-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {record.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </td>
  );
}
