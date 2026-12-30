import {
  ArrowLeft,
  ArrowRight,
  Lock,
  MessageCircleHeart,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import type {
  CommentsTree,
  MomentDetailResponse,
  MomentLink,
} from "@/lib/api-types";
import { longDate } from "@/lib/format";
import { ArticleBody } from "./article-body";
import { ArticleLightbox } from "./article-lightbox";
import { CommentsSection } from "./comments/comments-section";
import { MomentTags } from "./moment-tags";
import { UnlockForm } from "./unlock-form";
import { ViewRecorder } from "./view-recorder";

/** 上一篇 / 下一篇。没有可去的那一篇时留一个位置，说明已经到头了。 */
function Neighbour({
  label,
  link,
  emptyText,
  next = false,
}: {
  label: string;
  link: MomentLink | null;
  emptyText: string;
  next?: boolean;
}) {
  const Arrow = next ? ArrowRight : ArrowLeft;
  const align = next ? "sm:text-right" : "";

  const body = (
    <>
      <span
        className={`inline-flex items-center gap-1 text-xs tracking-[0.1em] text-muted-foreground${
          next ? "flex-row-reverse" : ""
        }`}
      >
        <Arrow className="size-4" aria-hidden="true" />
        {label}
      </span>
      <span className="mt-1.5 block font-serif text-lg leading-snug [overflow-wrap:anywhere]">
        {link ? link.title : emptyText}
      </span>
    </>
  );

  if (!link) {
    return (
      <div
        className={`rounded-2xl border border-dashed border-border px-5 py-4 text-muted-foreground ${align}`}
      >
        {body}
      </div>
    );
  }

  return (
    <Link
      href={link.url}
      rel={next ? "next" : "prev"}
      prefetch={false}
      className={`group rounded-2xl border border-border bg-card px-5 py-4 text-foreground shadow-card-sm transition-shadow hover:shadow-card-md ${align}`}
    >
      {body}
    </Link>
  );
}

/**
 * 一篇记录。
 *
 * 上锁又没解开时后端不给正文，这里换成密码表单；留言同样不给，所以那一块整段不渲染。
 * 浏览次数不靠「页面被取了几次」来记，而是正文显示出来以后由 ViewRecorder 明确报一次。
 *
 * comments 省略时不渲染留言区（单独渲染页面的测试这么做）；给了就按它画，null 表示留言没能取回来。
 */
export function MomentDetailPageView({
  data,
  comments,
  member = null,
  replyTo = null,
  returnTo,
}: {
  data: MomentDetailResponse;
  comments?: CommentsTree | null;
  /** 已登录成员在页面上的称呼；没登录是 null。 */
  member?: { displayName: string } | null;
  /** 地址里带的回复对象（?replyTo=3）。 */
  replyTo?: { id: number; name: string } | null;
  /** 从照片墙带来的筛选和页码来源。 */
  returnTo?: string;
}) {
  const { detail } = data;
  // 留言数在列表和详情里都是原样给的（上锁也一样），解锁前后不会突然变多。
  const commentsCount = detail.commentCount;

  return (
    // 卡片由样式层画出来（见 globals.css 里 main > article 的规则），顶上得自己留出和页头的距离。
    <article className="mx-auto mt-6 max-w-3xl px-4 py-10 sm:mt-10 sm:px-6 sm:py-14">
      <Link
        href={returnTo ?? "/moments"}
        prefetch={false}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {returnTo ? "返回照片墙" : "返回点点滴滴"}
      </Link>

      <header className="mt-8 text-center sm:mt-10">
        <div className="flex justify-center">
          <MomentTags moment={detail} />
        </div>
        <time
          dateTime={detail.momentDate}
          className="mt-5 block text-xs tracking-[0.14em] text-muted-foreground"
        >
          {longDate(detail.momentDate)}
        </time>
        <h1
          id="moment-title"
          tabIndex={-1}
          className="mt-3 font-serif text-3xl leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-5xl"
        >
          {detail.title}
        </h1>
        <p className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <UserRound className="size-4" aria-hidden="true" />由{" "}
            {detail.authorName} 记录
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MessageCircleHeart className="size-4" aria-hidden="true" />
            {commentsCount > 0 ? `${commentsCount} 条留言` : "暂无留言"}
          </span>
        </p>
      </header>

      {detail.isLocked ? (
        <section className="mt-10 rounded-3xl border border-pink/30 bg-pink-softer px-6 py-12 text-center sm:px-10 sm:py-14">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-card text-pink-dark shadow-card-sm">
            <Lock className="size-6" aria-hidden="true" />
          </span>
          <h2 className="mt-5 font-serif text-2xl">这是一段上了锁的回忆</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            输入密码后才能看到这段内容。
          </p>
          <UnlockForm slug={detail.slug} />
          <noscript>
            <p className="noscript-note mx-auto mt-6 max-w-sm rounded-xl">
              解锁需要启用 JavaScript。
            </p>
          </noscript>
        </section>
      ) : (
        <>
          <ArticleBody html={data.contentHtml} />
          <ViewRecorder slug={detail.slug} />
          <ArticleLightbox group={`moment-${detail.slug}`} />
          {comments !== undefined && (
            <CommentsSection
              slug={detail.slug}
              comments={comments}
              config={data.comments}
              member={member}
              replyTo={replyTo}
            />
          )}
        </>
      )}

      {/* 两头都没有可去的记录（比如全站只有这一篇）时，两个「已经到头了」的占位没有信息量，整块不渲染。 */}
      {(detail.previous || detail.next) && (
        <nav
          aria-label="更早和更新的记录"
          className="mt-16 grid gap-3 sm:grid-cols-2"
        >
          <Neighbour
            label="更早的一篇"
            link={detail.previous}
            emptyText="已经是最早的记录了"
          />
          <Neighbour
            label="更新的一篇"
            link={detail.next}
            emptyText="已经是最新的记录了"
            next
          />
        </nav>
      )}
    </article>
  );
}
