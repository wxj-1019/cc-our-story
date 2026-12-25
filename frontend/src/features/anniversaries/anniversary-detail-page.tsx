import { ArrowLeft, ArrowRight, Lock, UserRound } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";
import { Cover } from "@/components/ui/cover";
import { Kicker } from "@/components/ui/kicker";
import { MetaTag } from "@/components/ui/meta-tag";
import { ArticleBody } from "@/features/moments/article-body";
import { ArticleLightbox } from "@/features/moments/article-lightbox";
import type { AnniversaryDetail, AnniversaryLink } from "@/lib/api-types";
import { dotted, longDate } from "@/lib/format";
import { kindIcon } from "./anniversary-kind";
import { daysUntilText } from "./anniversary-query";

/**
 * 一条纪念日的完整故事。
 * 正文是后端渲染、改写过图片的 HTML，原样输出（和记录详情同一套做法）；配图由 ArticleLightbox 接管。
 */
export function AnniversaryDetailPageView({
  data,
}: {
  data: AnniversaryDetail;
}) {
  const { item, storyHtml, previous, next } = data;
  const Icon = kindIcon(item.kind);

  return (
    <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <header className="text-center">
        <Kicker>ANNIVERSARY</Kicker>
        <h1 className="mt-4 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
          {item.title}
        </h1>
        <div className="mt-4 flex flex-wrap justify-center gap-1.5">
          <MetaTag icon={Icon}>{item.kindName}</MetaTag>
          {item.isPrivate && (
            <MetaTag icon={Lock} tone="locked">
              私密
            </MetaTag>
          )}
          <MetaTag icon={UserRound}>由 {item.authorName} 记下</MetaTag>
        </div>
      </header>

      <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Fact label="公历日期">{longDate(item.originalDate)}</Fact>
        {item.lunarDate && <Fact label="农历">{item.lunarDate}</Fact>}
        <Fact label={item.repeatYearly ? "下一次" : "这个日子"}>
          {item.nextDate
            ? `${dotted(item.nextDate)}，${daysUntilText(item.daysUntil)}`
            : "已经过去"}
        </Fact>
        <Fact label="已经走过">
          第 {item.dayNumber} 天{item.years > 0 && `，${item.years} 周年`}
        </Fact>
      </dl>

      {item.coverUrl && (
        <Cover
          src={item.cover}
          alt=""
          eager
          className="mt-8 aspect-[16/9] rounded-3xl shadow-card-md"
        />
      )}

      {storyHtml ? (
        <ArticleBody html={storyHtml} />
      ) : (
        <p className="mt-10 rounded-3xl border border-border bg-card px-6 py-14 text-center font-serif text-xl text-muted-foreground shadow-card-sm">
          这一天的故事，还等着慢慢写下来。
        </p>
      )}
      <ArticleLightbox group={`anniversary-${item.id}`} />

      {(previous || next) && (
        <nav
          aria-label="前后篇"
          className="mt-12 grid gap-3 sm:grid-cols-2 print:hidden"
        >
          {previous ? (
            <Neighbor side="上一个" link={previous} />
          ) : (
            <span className="hidden sm:block" aria-hidden="true" />
          )}
          {next && <Neighbor side="下一个" link={next} align="end" />}
        </nav>
      )}
    </article>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-4 py-4 text-center shadow-card-sm">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1.5 text-sm leading-relaxed text-foreground tabular-nums">
        {children}
      </dd>
    </div>
  );
}

function Neighbor({
  side,
  link,
  align = "start",
}: {
  side: string;
  link: AnniversaryLink;
  align?: "start" | "end";
}) {
  const end = align === "end";
  const Arrow = end ? ArrowRight : ArrowLeft;

  return (
    <Link
      href={link.url}
      prefetch={false}
      className={cn(
        "group flex min-w-0 flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-foreground shadow-card-sm transition-shadow hover:shadow-card-md",
        end && "text-right",
      )}
    >
      <span
        className={cn(
          "inline-flex items-center gap-1 text-xs text-muted-foreground",
          end && "justify-end",
        )}
      >
        {!end && <Arrow className="size-4" aria-hidden="true" />}
        {side}
        {end && <Arrow className="size-4" aria-hidden="true" />}
      </span>
      <span className="truncate font-serif text-lg leading-snug">
        {link.title}
      </span>
    </Link>
  );
}
