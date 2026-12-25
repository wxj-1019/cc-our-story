import Link from "next/link";
import { LockKeyhole, MessageCircleHeart } from "lucide-react";
import type { CommentsConfig, CommentsTree } from "@/lib/api-types";
import { CommentForm } from "./comment-form";
import { CommentList } from "./comment-list";
import { commentNames } from "./comment-tree";

type Props = {
  slug: string;
  /** 接口没把留言取回来时是 null：这时不给写，免得写完了却看不见。 */
  comments: CommentsTree | null;
  config: CommentsConfig;
  /** 已登录成员在页面上的称呼；没登录是 null。 */
  member: { displayName: string } | null;
  /** 地址里带的回复对象（?replyTo=3）；没有或者对不上就是 null。 */
  replyTo?: { id: number; name: string } | null;
};

/**
 * 一篇记录下面的留言。列表由服务端渲染、读的人和搜索引擎直接看得到；
 * 写留言要靠脚本（表单只在脚本接上之后才显示）。
 */
export function CommentsSection({
  slug,
  comments,
  config,
  member,
  replyTo = null,
}: Props) {
  const items = comments?.items ?? [];
  const count = comments?.totalCount ?? 0;
  const canWrite =
    config.allowComment && (member !== null || config.allowGuestComments);

  return (
    <section
      id="comments"
      aria-labelledby="comments-title"
      className="mt-16 border-t border-border pt-10"
    >
      <header className="text-center">
        <p
          aria-hidden="true"
          className="text-xs tracking-[0.2em] text-muted-foreground"
        >
          OUR WORDS
        </p>
        <h2
          id="comments-title"
          className="mt-2 inline-flex items-center gap-2 font-serif text-2xl sm:text-3xl"
        >
          <MessageCircleHeart
            className="size-6 text-pink sm:size-7"
            aria-hidden="true"
          />
          {count === 0 ? "还没有留言" : `${count} 条留言`}
        </h2>
      </header>

      {comments === null ? (
        <p
          role="status"
          className="mt-8 text-center text-sm text-muted-foreground"
        >
          留言暂时没能加载出来，刷新一下再试试。
        </p>
      ) : (
        <>
          {items.length > 0 && <CommentList items={items} slug={slug} />}

          {config.allowComment ? (
            canWrite ? (
              <div id="respond" className="mt-10 scroll-mt-24">
                <CommentForm
                  slug={slug}
                  authenticated={member !== null}
                  displayName={member?.displayName ?? ""}
                  requireMail={config.requireMail}
                  replyTo={replyTo}
                  replyNames={commentNames(items)}
                />
                <noscript>
                  <p className="noscript-note mx-auto mt-6 max-w-xl rounded-xl">
                    写留言需要启用 JavaScript。
                  </p>
                </noscript>
              </div>
            ) : (
              <p className="mt-8 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm text-muted-foreground">
                <LockKeyhole className="size-4" aria-hidden="true" />
                这篇记录只接受成员的留言。
                <Link
                  href={`/login?returnUrl=${encodeURIComponent(`/moments/${slug}`)}`}
                  prefetch={false}
                  className="text-pink-dark underline underline-offset-4"
                >
                  登录后再来
                </Link>
              </p>
            )
          ) : (
            <p className="mt-8 flex items-center justify-center gap-2 text-center text-sm text-muted-foreground">
              <LockKeyhole className="size-4" aria-hidden="true" />
              这篇记录暂时关闭了留言。
            </p>
          )}
        </>
      )}
    </section>
  );
}
