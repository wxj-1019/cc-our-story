import {
  ArrowRight,
  CalendarDays,
  CalendarHeart,
  Camera,
  Clock,
  Lock,
  LockOpen,
  MapPin,
  Search,
  Smile,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { Cover } from "@/components/ui/cover";
import { Kicker } from "@/components/ui/kicker";
import { MetaTag } from "@/components/ui/meta-tag";
import { Pagination } from "@/components/ui/pagination";
import { CoverPlaceholder } from "@/features/moments/moment-tile";
import { kindIcon } from "@/features/anniversaries/anniversary-kind";
import type { SearchHit, SearchPage as SearchPageData } from "@/lib/api-types";
import { dotted } from "@/lib/format";
import { QUERY_LIMIT } from "./search-query";

/**
 * 搜索页。搜索是一张普通的 GET 表单，在服务端提交、服务端出结果，没有脚本也用得了。
 * 上锁又没解开的记录，接口只给标题、心情和地点：没有片段、没有封面，这里照着画，不会多露出东西。
 */
export function SearchPageView({ data }: { data: SearchPageData }) {
  const query = data.query;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <header className="text-center">
        <Kicker>SEARCH</Kicker>
        <h1 className="mt-4 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
          找一段回忆
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          在点点滴滴和纪念日里，按标题、心情、地点和正文找。
        </p>
      </header>

      <form
        role="search"
        method="get"
        action="/search"
        aria-label="搜索记录"
        className="mt-8 flex gap-2 sm:mt-10"
      >
        <label htmlFor="search-keyword" className="sr-only">
          关键词
        </label>
        <input
          id="search-keyword"
          type="search"
          name="q"
          key={query}
          defaultValue={query}
          maxLength={QUERY_LIMIT}
          autoComplete="off"
          // 专门来搜索的页面，光标直接落进输入框，不用再点一下。
          autoFocus
          enterKeyHint="search"
          placeholder="输入关键词，多个关键词用空格隔开"
          className="h-12 min-w-0 flex-1 rounded-full border border-input bg-card px-5 text-base text-foreground transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring dark:bg-input/30"
        />
        <button
          type="submit"
          className={cn(
            buttonVariants({ className: "h-12 rounded-full px-6" }),
          )}
        >
          <Search className="size-4" aria-hidden="true" />
          搜索
        </button>
      </form>

      {query === "" ? (
        <Notice
          title="想找点什么？"
          lead="输入一个词，比如去过的地方、那天的心情，或者正文里写过的一句话。"
        />
      ) : data.items.length === 0 ? (
        <Notice
          title={`没有找到「${query}」`}
          lead="换个说法试试，或者少用几个关键词。"
        />
      ) : (
        <>
          <p className="mt-8 text-sm text-muted-foreground">
            找到 {data.totalCount} 条和「{query}」有关的记录
          </p>
          <ol className="mt-5 space-y-4">
            {data.items.map((hit) => (
              <li key={`${hit.source}:${hit.id}`}>
                <SearchHitCard hit={hit} />
              </li>
            ))}
          </ol>
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            basePath="/search"
            query={{ q: query }}
          />
        </>
      )}
    </div>
  );
}

function Notice({ title, lead }: { title: string; lead: string }) {
  return (
    <section className="mt-8 rounded-3xl border border-border bg-card px-6 py-14 text-center shadow-card-sm sm:mt-10">
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-pink-softer text-pink-dark">
        <Search className="size-7" aria-hidden="true" />
      </span>
      <h2 className="mt-5 font-serif text-2xl">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {lead}
      </p>
    </section>
  );
}

function SearchHitCard({ hit }: { hit: SearchHit }) {
  const KindIcon = kindIcon(hit.kind);

  return (
    <article>
      <Link
        href={hit.url}
        prefetch={false}
        className="group flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 text-foreground shadow-card-sm transition-shadow hover:shadow-card-md sm:flex-row sm:p-5"
      >
        {hit.coverUrl ? (
          <Cover
            src={hit.cover}
            alt=""
            className="aspect-[16/10] w-full shrink-0 sm:aspect-square sm:w-36"
          />
        ) : (
          <CoverPlaceholder
            locked={hit.isLocked}
            className="hidden aspect-square shrink-0 sm:block sm:w-36"
          />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-2.5">
          <span className="flex flex-wrap gap-1.5">
            <MetaTag
              icon={hit.source === "anniversary" ? CalendarHeart : Camera}
            >
              {hit.sourceName}
            </MetaTag>
            {hit.kindName && <MetaTag icon={KindIcon}>{hit.kindName}</MetaTag>}
            <MetaTag icon={CalendarDays}>
              <time dateTime={hit.date}>{dotted(hit.date)}</time>
            </MetaTag>
            {hit.mood && <MetaTag icon={Smile}>{hit.mood}</MetaTag>}
            {hit.location && <MetaTag icon={MapPin}>{hit.location}</MetaTag>}
            {hit.loveDay > 0 && (
              <MetaTag icon={Clock}>第 {hit.loveDay} 天</MetaTag>
            )}
            {hit.isProtected && (
              <MetaTag
                icon={hit.isLocked ? Lock : LockOpen}
                tone={hit.isLocked ? "locked" : "unlocked"}
              >
                {hit.isLocked ? "已上锁" : "已解锁"}
              </MetaTag>
            )}
            {hit.isPrivate && (
              <MetaTag icon={Lock} tone="locked">
                私密
              </MetaTag>
            )}
          </span>
          <h2 className="font-serif text-xl leading-snug">{hit.title}</h2>
          {hit.snippet.match ? (
            // 命中的那个词高亮；前后两段原样显示。三段都是纯文本。
            // 底色用粉色本身的三成，而不是 pink-softer：后者压在白卡片上几乎看不出来。
            <span className="text-sm leading-relaxed text-muted-foreground">
              {hit.snippet.before}
              <mark className="rounded-sm bg-pink/30 [box-decoration-break:clone] px-1 font-medium text-foreground [-webkit-box-decoration-break:clone]">
                {hit.snippet.match}
              </mark>
              {hit.snippet.after}
            </span>
          ) : hit.excerpt ? (
            <span className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
              {hit.excerpt}
            </span>
          ) : null}
          <span className="mt-auto flex items-center justify-between gap-x-3 gap-y-1 pt-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <UserRound className="size-3.5" aria-hidden="true" />由{" "}
              {hit.authorName} 记录
            </span>
            <span className="inline-flex items-center gap-1 text-pink-dark">
              {hit.actionHint}
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </span>
          </span>
        </span>
      </Link>
    </article>
  );
}
