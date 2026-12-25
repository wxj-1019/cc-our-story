import {
  BookHeart,
  CalendarHeart,
  CircleAlert,
  Clock,
  History,
  Sparkles,
} from "lucide-react";
import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import { SectionHeading } from "@/components/ui/section-heading";
import type {
  CycleCurrentData,
  CyclePage,
  CycleRecordPayload,
} from "@/lib/api-types";
import { CycleCalendar } from "./cycle-calendar";
import { CycleRecordActions } from "./cycle-record-actions";
import { dayOfMonth, monthParts, shortDay } from "./cycle-text";

/** 花信如期：当前状态、动态统计、月历和历史时间轴。 */
export function CyclesPageView({ data }: { data: CyclePage }) {
  const { current, statistics, calendar } = data;
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="text-center">
        <Kicker>FLOWER LETTER</Kicker>
        <h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">
          花信如期
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          花信有时，关心有迹，记录每一次如期而至。
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs">
          <span
            className={`cycle-tag ${current.phaseName && "phase-current"} rounded-full bg-pink-softer px-3 py-1 font-medium text-accent-foreground`}
          >
            {current.phaseName}
          </span>
          {current.activeDay > 0 ? (
            <span className="rounded-full bg-surface-muted px-3 py-1">
              经期第 {current.activeDay} 天
            </span>
          ) : current.dayOfCycle !== null ? (
            <span className="rounded-full bg-surface-muted px-3 py-1">
              周期第 {current.dayOfCycle} 天
            </span>
          ) : null}
          {statistics.nextPrediction && (
            <span
              className={`rounded-full px-3 py-1 ${
                current.isLate
                  ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                  : "bg-surface-muted"
              }`}
            >
              {current.isLate && current.daysUntilExpectedStart !== null
                ? `已超过预计日期 ${-current.daysUntilExpectedStart} 天`
                : `预计 ${shortDay(statistics.nextPrediction.expectedStart)}`}
            </span>
          )}
          {statistics.nextPrediction?.ovulation &&
            statistics.nextPrediction.ovulation >= calendar.today && (
              <span className="rounded-full bg-surface-muted px-3 py-1">
                排卵日 {shortDay(statistics.nextPrediction.ovulation)}
              </span>
            )}
        </div>
        <CycleRecordActions current={current} />
      </header>

      <CurrentCard current={current} />

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat
          icon={<History className="size-4" aria-hidden="true" />}
          label="平均周期"
          value={statistics.averageCycleDays}
          unit="天"
          note={
            statistics.averageCycleDays === null
              ? "记录 2 次开始日期后可计算"
              : `范围 ${statistics.shortestCycleDays}–${statistics.longestCycleDays} 天，波动 ±${statistics.cycleSwingDays ?? 0} 天`
          }
        />
        <Stat
          icon={<Clock className="size-4" aria-hidden="true" />}
          label="平均时长"
          value={statistics.averagePeriodDays}
          unit="天"
          note="根据已结束的记录实时计算"
        />
        <Stat
          icon={<CalendarHeart className="size-4" aria-hidden="true" />}
          label="下次参考"
          text={
            statistics.nextPrediction
              ? shortDay(statistics.nextPrediction.expectedStart)
              : "—"
          }
          note={
            statistics.nextPrediction
              ? statistics.nextPrediction.windowDays <= 1
                ? `规律稳定，参考窗口为 ${statistics.nextPrediction.windowDays} 天`
                : `窗口 ${statistics.nextPrediction.windowDays} 天 · 可信度 ${statistics.nextPrediction.confidence}%`
              : "继续共同记录后即可生成"
          }
        />
        <Stat
          icon={<Sparkles className="size-4" aria-hidden="true" />}
          label="排卵日参考"
          text={
            statistics.nextPrediction?.ovulation
              ? shortDay(statistics.nextPrediction.ovulation)
              : "—"
          }
          note={
            statistics.nextPrediction?.fertileStart &&
            statistics.nextPrediction.fertileEnd
              ? `易孕期 ${shortDay(statistics.nextPrediction.fertileStart)} – ${shortDay(statistics.nextPrediction.fertileEnd)}`
              : "积累更多共同记录后可推算"
          }
        />
      </dl>

      <CycleCalendar
        initialMonth={calendar}
        options={data.options}
        page={data.page}
      />

      <aside className="mt-6 flex items-start gap-2 rounded-2xl border border-border bg-surface-soft px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          <strong className="text-foreground">一起了解，一起安心。</strong>
          周期信息根据已有记录进行估算，旨在帮助双方了解变化、给予照顾。它不能替代专业诊疗，也不建议作为避孕或备孕的唯一依据。
        </p>
      </aside>

      <section
        id="history"
        className="mt-12"
        aria-labelledby="cycle-history-title"
      >
        <SectionHeading
          id="cycle-history-title"
          kicker="HISTORY"
          title="历史时间轴"
          note={`共 ${data.totalCount} 次记录`}
        />
        {data.history.length === 0 ? (
          <p className="mt-6 rounded-3xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
            等待第一封花信。可以从今天开始，也可以一起补记一段过往记录。
          </p>
        ) : (
          <>
            <ol className="mt-6 grid gap-4">
              {data.history.map((item) => (
                <HistoryItem key={item.id} item={item} />
              ))}
            </ol>
            <Pagination
              page={data.page}
              totalPages={data.totalPages}
              basePath="/cycles"
              query={{
                year: String(calendar.year),
                month: String(calendar.month),
              }}
              label="历史时间轴翻页"
            />
          </>
        )}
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
  icon: React.ReactNode;
  label: string;
  value?: number | null;
  unit?: string;
  text?: string;
  note: string;
}) {
  return (
    <div className="rounded-3xl border border-border bg-card px-4 py-5 shadow-card-sm">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="mt-2 font-serif text-2xl tabular-nums">
        {text ?? (value === null || value === undefined ? "—" : value)}
        {unit && <small className="ml-1 text-sm font-normal">{unit}</small>}
      </dd>
      <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {note}
      </dd>
    </div>
  );
}

function CurrentCard({ current }: { current: CycleCurrentData }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  // 接口文档里 double 是 number | string（NaN、Infinity 会写成字符串），先转成数字
  const progress = Number(current.progress);
  const dash = circumference * (1 - (Number.isFinite(progress) ? progress : 0));
  return (
    <section
      aria-labelledby="current-status-title"
      className="mt-8 flex flex-col items-center gap-6 rounded-3xl border border-border bg-card p-6 shadow-card-sm sm:flex-row sm:items-center sm:gap-8 sm:p-8"
    >
      <div
        className="relative size-36 shrink-0"
        role="img"
        aria-label={current.headline}
      >
        <svg
          viewBox="0 0 120 120"
          className="size-36 -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            strokeWidth="9"
            className="stroke-surface-muted"
          />
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            strokeWidth="9"
            strokeLinecap="round"
            className="stroke-pink"
            strokeDasharray={circumference}
            strokeDashoffset={dash}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <strong className="font-serif text-4xl tabular-nums">
            {current.activeDay > 0
              ? current.activeDay
              : (current.dayOfCycle ?? "—")}
          </strong>
          <span className="mt-1 text-xs text-muted-foreground">
            {current.activeDay > 0
              ? "本次经期"
              : current.dayOfCycle !== null
                ? "本轮周期"
                : "等待记录"}
          </span>
        </div>
      </div>
      <div className="min-w-0 flex-1 text-center sm:text-left">
        <p className="text-xs tracking-[0.2em] text-muted-foreground">
          CURRENT STATUS
        </p>
        <h2
          id="current-status-title"
          className="mt-2 font-serif text-2xl leading-snug sm:text-3xl"
        >
          {current.headline}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {current.detail}
        </p>
        {current.summary && (
          <figure className="mt-4 rounded-2xl bg-surface-soft p-4">
            <figcaption className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <BookHeart className="size-3.5" aria-hidden="true" />
              本次小结
              <em className="not-italic">
                （{current.summaryFromModel ? "模型生成" : "系统生成"}）
              </em>
            </figcaption>
            <details className="cycle-summary mt-2 text-sm leading-relaxed">
              <summary className="cursor-pointer text-xs text-pink-dark">
                展开本次小结
              </summary>
              <p className="mt-2">{current.summary}</p>
            </details>
          </figure>
        )}
      </div>
    </section>
  );
}

function HistoryItem({ item }: { item: CycleRecordPayload }) {
  const { year, month } = monthParts(item.start);
  return (
    <li className="flex gap-3 sm:gap-4">
      <div className="w-12 shrink-0 pt-1 text-center" aria-hidden="true">
        <b className="block font-serif text-2xl tabular-nums">
          {dayOfMonth(item.start)}
        </b>
        <small className="text-xs text-muted-foreground">
          {year}.{String(month).padStart(2, "0")}
        </small>
      </div>
      <article className="min-w-0 flex-1 rounded-3xl border border-border bg-card p-5 shadow-card-sm">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-serif text-lg">{item.range}</h3>
          <div className="flex flex-wrap gap-1.5">
            {item.tags.map((tag) => (
              <span
                key={tag.text}
                className={`cycle-tag tone-${tag.tone} rounded-full bg-surface-muted px-2.5 py-0.5 text-xs`}
              >
                {tag.text}
              </span>
            ))}
          </div>
        </header>
        <details className="cycle-summary mt-3 text-sm leading-relaxed text-muted-foreground">
          <summary className="cursor-pointer text-xs text-pink-dark">
            展开本次小结
          </summary>
          <p className="mt-2">{item.summary}</p>
        </details>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">持续</dt>
            <dd className="mt-0.5">{item.duration} 天</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">周期</dt>
            <dd className="mt-0.5">
              {item.cycleDays === null ? "首次" : `${item.cycleDays} 天`}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">经量峰值</dt>
            <dd className="mt-0.5">{item.peakFlowName}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">补充记录</dt>
            <dd className="mt-0.5">{item.logCount} 条</dd>
          </div>
        </dl>
        {item.symptomNames.length > 0 && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            <CircleAlert className="size-3.5" aria-hidden="true" />
            {item.symptomNames.join("、")}
          </p>
        )}
        {item.note && (
          <blockquote className="mt-3 border-l-2 border-pink/50 pl-3 text-sm leading-relaxed">
            {item.note}
          </blockquote>
        )}
        <footer className="mt-3 text-xs text-muted-foreground">
          {item.createdByName} 记录
          {item.fromModel && " · 小结由模型生成"}
        </footer>
      </article>
    </li>
  );
}
