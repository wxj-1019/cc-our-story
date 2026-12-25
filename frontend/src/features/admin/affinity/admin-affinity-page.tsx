import {
  ArrowRight,
  CalendarDays,
  Hourglass,
  ListChecks,
  Lock,
  MessageCircleHeart,
  Plus,
  Sparkles,
  Tag,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button-link";
import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import { adminTypeLabel, dayLabel } from "@/features/affinity/affinity-text";
import { dottedTime } from "@/lib/format";
import type {
  AffinityAdminPage,
  AffinityAnsweredQuestion,
  AffinityQuestion,
} from "@/lib/api-types";

/**
 * 后台的心有灵犀：待启封的题和共同作答记录。
 * 封存题没有题干可看、不能改也不能删，所以卡片上只有元数据。
 */
export function AdminAffinityPageView({ data }: { data: AffinityAdminPage }) {
  const { questions, answered } = data;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>AFFINITY ARCHIVE</Kicker>
          <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
            心有灵犀题目
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            题目创建即封存，之后不能改也不能删。
          </p>
        </div>
        <ButtonLink href="/admin/affinity/create" className="rounded-full px-5">
          <Plus className="size-4" aria-hidden="true" />
          创建题目
        </ButtonLink>
      </header>

      <section
        id="waiting-questions"
        className="mt-8"
        aria-labelledby="waiting-questions-title"
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="waiting-questions-title" className="font-serif text-2xl">
              待启封题库
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              共 {questions.totalCount}{" "}
              道尚未使用的题目。启封前不会公开，也不能编辑或删除。
            </p>
          </div>
          <Link
            href="/affinity"
            prefetch={false}
            className="inline-flex min-h-11 items-center gap-1 text-sm text-pink-dark"
          >
            去前台答题
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </header>

        {questions.items.length === 0 ? (
          <p className="mt-5 rounded-3xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
            暂无待启封题目。可以继续创建题目，为下一次心有灵犀做好准备。
          </p>
        ) : (
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {questions.items.map((question) => (
              <QuestionCard key={question.id} question={question} />
            ))}
          </ul>
        )}

        <Pagination
          page={questions.page}
          totalPages={questions.totalPages}
          basePath="/admin/affinity"
          query={
            answered.page > 1 ? { answeredPage: String(answered.page) } : {}
          }
          label="待启封题目翻页"
        />
      </section>

      <section
        id="answered-records"
        className="mt-12"
        aria-labelledby="answered-records-title"
      >
        <header>
          <h2 id="answered-records-title" className="font-serif text-2xl">
            共同作答记录
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            共 {answered.totalCount} 份双方都已完成的答案。记录仅供查看。
          </p>
        </header>

        {answered.items.length === 0 ? (
          <p className="mt-5 rounded-3xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
            两个人都完成同一道题后，会在这里留下只读记录。
          </p>
        ) : (
          <ul className="mt-5 grid gap-3">
            {answered.items.map((item) => (
              <AnsweredCard key={item.dailyQuestionId} item={item} />
            ))}
          </ul>
        )}

        <Pagination
          page={answered.page}
          totalPages={answered.totalPages}
          basePath="/admin/affinity"
          query={questions.page > 1 ? { page: String(questions.page) } : {}}
          param="answeredPage"
          label="共同作答记录翻页"
        />
      </section>
    </div>
  );
}

function QuestionCard({ question }: { question: AffinityQuestion }) {
  return (
    <li className="flex flex-col rounded-3xl border border-border bg-card p-5 shadow-card-sm">
      <header className="flex items-start justify-between gap-2">
        <span className="flex items-center gap-2 text-sm">
          <Lock className="size-4 text-pink" aria-hidden="true" />
          <strong className="font-medium">
            待启封题目 #{String(question.id).padStart(3, "0")}
          </strong>
        </span>
        <span className="rounded-full bg-pink-softer px-2.5 py-1 text-xs text-accent-foreground">
          待使用
        </span>
      </header>
      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <Meta
          icon={<Tag className="size-3.5" aria-hidden="true" />}
          label="分类"
          value={question.category}
        />
        <Meta
          icon={<Sparkles className="size-3.5" aria-hidden="true" />}
          label="题型"
          value={adminTypeLabel(question.type)}
        />
        <Meta
          icon={<ListChecks className="size-3.5" aria-hidden="true" />}
          label="选项"
          value={
            question.type === "openEnded"
              ? "无需选项"
              : `${question.optionCount} 项`
          }
        />
        <Meta
          icon={<UserRound className="size-3.5" aria-hidden="true" />}
          label="创建者"
          value={question.creatorName}
        />
      </dl>
      <footer className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <CalendarDays className="size-3" aria-hidden="true" />
          创建于 {dottedTime(question.createdAt)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Hourglass className="size-3" aria-hidden="true" />
          等待使用
        </span>
        <span className="inline-flex items-center gap-1">
          <Lock className="size-3" aria-hidden="true" />
          封存只读
        </span>
      </footer>
    </li>
  );
}

function Meta({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {icon}
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate">{value}</dd>
    </div>
  );
}

function AnsweredCard({ item }: { item: AffinityAnsweredQuestion }) {
  return (
    <li>
      <Link
        href={item.historyUrl}
        prefetch={false}
        className="flex items-center gap-3 rounded-3xl border border-border bg-card p-5 shadow-card-sm transition-colors hover:border-pink"
      >
        <MessageCircleHeart
          className="size-6 shrink-0 text-pink"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 font-serif text-lg leading-snug [overflow-wrap:anywhere]">
            {item.question}
            <ArrowRight
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3" aria-hidden="true" />
              {dayLabel(item.day)}
            </span>
            <span>{item.category}</span>
            <span>{adminTypeLabel(item.type)}</span>
            <span>{item.creatorName} 出题</span>
            <span>{dottedTime(item.revealedAt)} 揭晓</span>
          </span>
        </div>
      </Link>
    </li>
  );
}
