import {
  CircleCheck,
  Clock,
  History,
  Lock,
  MessageCircleHeart,
  PenLine,
  Quote,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import { SectionHeading } from "@/components/ui/section-heading";
import type {
  AffinityHistoryItem,
  AffinityPage as AffinityData,
  AffinityToday,
} from "@/lib/api-types";
import { AnswerForm } from "./answer-form";
import {
  answerText,
  dayLabel,
  loveDayText,
  timeLabel,
  typeLabel,
} from "./affinity-text";

/** 心有灵犀：四个数字、今天这一题、两个人都答完的那些题。 */
export function AffinityPageView({ data }: { data: AffinityData }) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="text-center">
        <Kicker>DAILY HEART TALK</Kicker>
        <h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">
          心有灵犀
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          每天一个小问题，离彼此更近一点。
        </p>
        <Link
          href="/admin/affinity"
          prefetch={false}
          className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border px-4 text-sm text-muted-foreground transition-colors hover:border-pink hover:text-pink-dark"
        >
          <PenLine className="size-4" aria-hidden="true" />
          管理心有灵犀
        </Link>
      </header>

      <dl className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat
          icon={<MessageCircleHeart className="size-4" aria-hidden="true" />}
          label="累计答题"
          value={data.stats.totalAnswers}
          note="次认真写下自己的答案"
        />
        <Stat
          icon={<History className="size-4" aria-hidden="true" />}
          label="连续答题"
          value={data.stats.currentStreak}
          note="天一直在认真回答"
        />
        <Stat
          icon={<CircleCheck className="size-4" aria-hidden="true" />}
          label="答案相同"
          value={data.stats.sameChoiceAnswerDays}
          note="次在选择题中选择相同"
        />
        <Stat
          icon={<PenLine className="size-4" aria-hidden="true" />}
          label="我的出题"
          value={data.stats.createdQuestions}
          note="道由我留给彼此的问题"
        />
      </dl>

      {data.today ? (
        <TodayCard today={data.today} data={data} />
      ) : (
        <section className="mt-8 rounded-3xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <Sparkles className="mx-auto size-8 text-pink" aria-hidden="true" />
          <h2 className="mt-4 font-serif text-2xl">今天的题目还在路上</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            题库中暂时没有启用的题目，请先在后台添加或启用题目。
          </p>
          <Link
            href="/admin/affinity"
            prefetch={false}
            className="mt-5 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground"
          >
            管理题库
          </Link>
        </section>
      )}

      <section className="mt-14" aria-labelledby="affinity-history-title">
        <SectionHeading
          id="affinity-history-title"
          kicker="OUR ANSWERS"
          title="答题足迹"
          note="只展示两个人都完成的题目"
        />
        {data.history.length === 0 ? (
          <p className="mt-6 rounded-3xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
            第一份共同答案，会从这里开始被好好收藏。
          </p>
        ) : (
          <>
            <div className="mt-6 grid gap-4">
              {data.history.map((item) => (
                <HistoryCard
                  key={item.dailyQuestionId}
                  item={item}
                  myName={data.myName}
                  partnerName={data.partnerName}
                />
              ))}
            </div>
            <Pagination
              page={data.page}
              totalPages={data.totalPages}
              basePath="/affinity"
              label="答题足迹翻页"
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
  note,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  note: string;
}) {
  return (
    <div className="rounded-3xl border border-border bg-card px-4 py-5 text-center shadow-card-sm sm:px-6">
      <dt className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="mt-2 font-serif text-3xl tabular-nums">{value}</dd>
      <dd className="mt-1 text-xs text-muted-foreground">{note}</dd>
    </div>
  );
}

function TodayCard({
  today,
  data,
}: {
  today: AffinityToday;
  data: AffinityData;
}) {
  const waiting = today.myAnswer !== null && today.partnerAnswer === null;
  return (
    <section
      aria-labelledby="affinity-today-title"
      className="mt-8 rounded-3xl border border-border bg-card p-5 shadow-card-sm sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {today.creatorName} · {dayLabel(today.day)}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {loveDayText(today.loveDay) && (
            <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-1">
              <Clock className="size-3" aria-hidden="true" />
              {loveDayText(today.loveDay)}
            </span>
          )}
          <span className="rounded-full bg-pink-softer px-2.5 py-1 text-accent-foreground">
            {typeLabel(today.type)}
          </span>
          <span className="rounded-full bg-surface-muted px-2.5 py-1">
            {today.category}
          </span>
        </span>
      </div>

      <p className="mt-6 text-xs tracking-[0.2em] text-muted-foreground">
        TODAY&apos;S QUESTION
      </p>
      <h2
        id="affinity-today-title"
        className="mt-2 font-serif text-2xl leading-snug sm:text-3xl"
      >
        {today.question}
      </h2>

      {today.myAnswer === null ? (
        <>
          <AnswerForm today={today} />
          <noscript>
            <p className="noscript-note mt-4 rounded-xl">
              答题需要启用 JavaScript；题库和两个人都答过的题目可以直接阅读。
            </p>
          </noscript>
        </>
      ) : waiting ? (
        <div className="mt-6 rounded-2xl bg-surface-soft px-5 py-8 text-center">
          <Sparkles className="mx-auto size-7 text-pink" aria-hidden="true" />
          <h3 className="mt-3 font-serif text-xl">你的答案已经提交</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            等待 {data.partnerName} 回答……双方完成后会在这里一起揭晓。
          </p>
          <p className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Lock className="size-3" aria-hidden="true" />
              你的选择：{answerText(today.myAnswer, today.type, today.options)}
            </span>
            {timeLabel(today.myAnsweredAt) && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3" aria-hidden="true" />
                作答于 {timeLabel(today.myAnsweredAt)}
              </span>
            )}
          </p>
        </div>
      ) : (
        <div className="mt-6">
          <p className="text-center text-sm font-medium text-pink-dark">
            答案已揭晓
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <AnswerPanel
              name={data.myName}
              answeredAt={today.myAnsweredAt}
              text={answerText(today.myAnswer, today.type, today.options)}
            />
            <AnswerPanel
              name={data.partnerName}
              answeredAt={today.partnerAnsweredAt}
              text={answerText(today.partnerAnswer, today.type, today.options)}
            />
          </div>
          <p className="mt-5 flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
            <Sparkles className="size-3.5 text-pink" aria-hidden="true" />
            每一个答案，都在帮你们更了解彼此
            <Sparkles className="size-3.5 text-pink" aria-hidden="true" />
          </p>
        </div>
      )}
    </section>
  );
}

function AnswerPanel({
  name,
  answeredAt,
  text,
}: {
  name: string;
  answeredAt: string | null;
  text: string;
}) {
  return (
    <section className="rounded-2xl border border-border bg-surface-soft p-5">
      <header className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <strong className="text-sm text-foreground">{name}</strong>
        {timeLabel(answeredAt) && <time>{timeLabel(answeredAt)}</time>}
      </header>
      <Quote className="mt-3 size-4 text-pink" aria-hidden="true" />
      <p className="mt-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
        {text}
      </p>
    </section>
  );
}

function HistoryCard({
  item,
  myName,
  partnerName,
}: {
  item: AffinityHistoryItem;
  myName: string;
  partnerName: string;
}) {
  return (
    <article
      id={`affinity-history-${item.dailyQuestionId}`}
      className="scroll-mt-24 rounded-3xl border border-border bg-card p-5 shadow-card-sm sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <time dateTime={item.day}>{dayLabel(item.day)}</time>
          <span>{item.creatorName} 出题</span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {loveDayText(item.loveDay) && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden="true" />
              {loveDayText(item.loveDay)}
            </span>
          )}
          <span className="rounded-full bg-surface-muted px-2.5 py-1">
            {item.category}
          </span>
          <span
            className={`rounded-full px-2.5 py-1 font-medium ${
              item.hasSameAnswer
                ? "bg-pink-softer text-accent-foreground"
                : "bg-surface-muted"
            }`}
          >
            {item.hasSameAnswer ? "相同答案" : "不同答案"}
          </span>
        </span>
      </div>
      <h3 className="mt-3 font-serif text-xl leading-snug">{item.question}</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-surface-soft p-4">
          <header className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <strong className="text-foreground">{myName}</strong>
            <time>{timeLabel(item.myAnsweredAt)}</time>
          </header>
          <p className="mt-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
            {item.myAnswer}
          </p>
        </div>
        <div className="rounded-2xl bg-surface-soft p-4">
          <header className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <strong className="text-foreground">{partnerName}</strong>
            <time>{timeLabel(item.partnerAnsweredAt)}</time>
          </header>
          <p className="mt-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
            {item.partnerAnswer}
          </p>
        </div>
      </div>
    </article>
  );
}
