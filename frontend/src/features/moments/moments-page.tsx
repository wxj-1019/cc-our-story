import {
  ArrowRight,
  Camera,
  Heart,
  PenLine,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Cover } from "@/components/ui/cover";
import { ButtonLink } from "@/components/ui/button-link";
import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import type {
  MomentCard,
  MomentsPage as MomentsPageData,
} from "@/lib/api-types";
import { dotted, monthShort, parts } from "@/lib/format";
import { CoverPlaceholder } from "./moment-tile";
import { MomentTags } from "./moment-tags";

type Group = { year: string; items: MomentCard[] };

/** 记录按时间从新到旧排着，年份相同的挨在一起；这里只是把连续的同一年归成一组。 */
function groupByYear(items: MomentCard[]): Group[] {
  const groups: Group[] = [];
  for (const moment of items) {
    const year = parts(moment.momentDate)?.year ?? "";
    const last = groups.at(-1);
    if (last && last.year === year) last.items.push(moment);
    else groups.push({ year, items: [moment] });
  }
  return groups;
}

function Stat({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm text-muted-foreground shadow-card-sm">
      <Icon className="size-4 text-pink" aria-hidden="true" />
      {children}
    </span>
  );
}

function TimelineEntry({ moment }: { moment: MomentCard }) {
  const date = parts(moment.momentDate);
  return (
    <li className="relative grid grid-cols-1 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-5">
      {/* 日期块压在时间轴上，盖住从它后面穿过去的那一段；顶对齐，不跟着卡片拉长。
          手机上没有这一栏：屏幕窄，日期并进卡片的标签行（见下）。 */}
      <div className="relative z-10 hidden justify-center self-start sm:flex">
        {date && (
          <time
            dateTime={moment.momentDate}
            className="flex w-[6rem] flex-col items-center rounded-2xl border border-border bg-card py-3 text-foreground shadow-card-sm"
          >
            <strong className="font-serif text-3xl leading-none tabular-nums">
              {date.day}
            </strong>
            <span className="mt-1 text-[0.6875rem] font-semibold tracking-[0.1em] text-pink-dark">
              {monthShort(moment.momentDate)}
            </span>
            <small className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {date.year}
            </small>
          </time>
        )}
      </div>

      <Link
        href={moment.url}
        prefetch={false}
        className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-card-sm transition-shadow hover:shadow-card-md sm:flex-row"
      >
        {moment.cover ? (
          <Cover
            src={moment.cover}
            alt=""
            className="aspect-[16/9] sm:aspect-auto sm:w-56 sm:shrink-0"
          />
        ) : (
          <CoverPlaceholder
            locked={moment.isLocked}
            className="hidden aspect-[16/9] sm:block sm:w-56 sm:shrink-0"
          />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-2.5 p-4 sm:p-5">
          <MomentTags
            moment={moment}
            leading={
              date && (
                <time
                  dateTime={moment.momentDate}
                  className="inline-flex min-h-7 items-center pr-1 text-xs font-medium text-pink-dark tabular-nums sm:hidden"
                >
                  {dotted(moment.momentDate)}
                </time>
              )
            }
          />
          <h3 className="font-serif text-xl leading-snug">{moment.title}</h3>
          {moment.excerpt && (
            <span className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
              {moment.excerpt}
            </span>
          )}
          <span className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <UserRound className="size-3.5" aria-hidden="true" />由{" "}
              {moment.authorName} 记录
            </span>
            <span className="inline-flex items-center gap-1 text-pink-dark">
              {moment.isLocked ? "输入密码打开" : "查看这段回忆"}
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * 点点滴滴的时间轴：按年份分组，左边是日期块，右边是记录卡片。
 * 个人模式下接口给的「在一起第几天」是 0，那一项自然不显示。
 */
export function MomentsPageView({
  data,
  page,
  authenticated,
}: {
  data: MomentsPageData;
  page: number;
  authenticated: boolean;
}) {
  const groups = groupByYear(data.items);
  // 翻到了最后一页之后：不是还没有记录，只是这一页没有。
  const outOfRange =
    data.items.length === 0 && data.totalPages > 0 && page > data.totalPages;

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
      <header className="text-center">
        <Kicker>OUR MOMENTS</Kicker>
        <h1 className="mt-4 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
          点点滴滴
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          日子没有大小，和你有关的每一刻都值得收藏。
        </p>
        {data.totalCount > 0 && (
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Stat icon={Camera}>{data.totalCount} 个瞬间</Stat>
            {data.loveDays > 0 && (
              <Stat icon={Heart}>相恋第 {data.loveDays} 天</Stat>
            )}
          </div>
        )}
        {authenticated && (
          <div className="mt-6">
            {/* 去新后台的「写一篇」。 */}
            <ButtonLink href="/admin/moments/edit" className="rounded-full">
              <PenLine className="size-4" aria-hidden="true" />
              记录这一刻
            </ButtonLink>
          </div>
        )}
      </header>

      {groups.length > 0 ? (
        <div className="relative mt-12 before:absolute before:top-2 before:bottom-2 before:left-[3.25rem] before:hidden before:w-px before:bg-border sm:mt-16 sm:before:block">
          {groups.map((group, index) => {
            // 按序号编号：万一接口给的同一年不连在一起，也不会出现两个同名的标题 id。
            const headingId = `moments-year-${index}`;
            return (
              <section
                key={headingId}
                aria-labelledby={headingId}
                className="mb-10 last:mb-0"
              >
                <h2
                  id={headingId}
                  className="relative z-10 mb-5 inline-flex min-h-10 items-center rounded-full border border-border bg-card px-5 font-serif text-xl leading-none shadow-card-sm"
                >
                  {group.year}
                </h2>
                <ol className="space-y-6">
                  {group.items.map((moment) => (
                    <TimelineEntry key={moment.id} moment={moment} />
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      ) : (
        <section className="mt-12 rounded-3xl border border-border bg-card px-6 py-14 text-center shadow-card-sm sm:mt-16">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-pink-softer text-pink-dark">
            <Heart className="size-7" aria-hidden="true" />
          </span>
          <h2 className="mt-5 font-serif text-2xl">
            {outOfRange ? "这一页还没有记录" : "第一段回忆，等你来写"}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {outOfRange
              ? "翻得太远了，回到最前面看看吧。"
              : "登录后台，在「点点滴滴」里写下第一条记录。"}
          </p>
          <div className="mt-6">
            {outOfRange ? (
              <ButtonLink
                href="/moments"
                variant="outline"
                className="rounded-full"
              >
                回到第一页
              </ButtonLink>
            ) : (
              authenticated && (
                <ButtonLink href="/admin/moments/edit" className="rounded-full">
                  <PenLine className="size-4" aria-hidden="true" />
                  现在就写一条
                </ButtonLink>
              )
            )}
          </div>
        </section>
      )}

      <Pagination
        page={page}
        totalPages={data.totalPages}
        basePath="/moments"
      />
    </div>
  );
}
