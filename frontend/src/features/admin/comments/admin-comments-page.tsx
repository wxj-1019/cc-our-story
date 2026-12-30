import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import { CommentActions } from "./comment-actions";
import { dottedTime } from "@/lib/format";
import type { AdminCommentsPage } from "@/lib/api-types";

/** 后台留言：放出/压下、删除；访客的邮箱和指纹不带出来。 */
export function AdminCommentsPageView({ data }: { data: AdminCommentsPage }) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>COMMENTS</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        留言
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        一共 {data.totalCount} 条留言。放出的才会显示在前台。
      </p>

      {data.items.length === 0 ? (
        <p className="mt-8 rounded-3xl border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
          还没有留言。
        </p>
      ) : (
        <ul className="mt-8 grid gap-3">
          {data.items.map((comment) => (
            <li
              key={comment.id}
              className="rounded-3xl border border-border bg-card p-4 shadow-card-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <strong className="text-sm text-foreground">
                    {comment.authorName}
                  </strong>
                  {comment.momentUrl && (
                    <a
                      href={comment.momentUrl}
                      className="text-pink-dark underline underline-offset-2"
                    >
                      {comment.momentTitle}
                    </a>
                  )}
                  <span className={comment.isApproved ? "text-pink-dark" : ""}>
                    {comment.isApproved ? "已放出" : "已压下"}
                  </span>
                  <span>
                    {comment.source === "llmAtmosphere"
                      ? "氛围组"
                      : comment.source === "owner"
                        ? "成员"
                        : "访客"}
                  </span>
                  <time dateTime={comment.createdAt}>
                    {dottedTime(comment.createdAt)}
                  </time>
                </span>
                <CommentActions comment={comment} />
              </div>
              <p className="mt-2 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
                {comment.content}
              </p>
            </li>
          ))}
        </ul>
      )}

      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        basePath="/admin/comments"
        label="留言翻页"
      />
    </div>
  );
}
