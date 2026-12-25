import { Eye, Lock, PenLine, Plus } from "lucide-react";
import Link from "next/link";
import { Cover } from "@/components/ui/cover";
import { Kicker } from "@/components/ui/kicker";
import { ButtonLink } from "@/components/ui/button-link";
import { Pagination } from "@/components/ui/pagination";
import { CoverPlaceholder } from "@/features/moments/moment-tile";
import { dotted } from "@/lib/format";
import type { AdminMomentsPage } from "@/lib/api-types";
import { cn } from "cn";
import { DeleteMomentButton } from "./delete-moment-button";

/** 后台的点点滴滴列表：两个人的记录都在，草稿也列出来。 */
export function AdminMomentsPageView({ data }: { data: AdminMomentsPage }) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>MOMENTS</Kicker>
          <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
            点点滴滴
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            一共 {data.totalCount} 条记录。
          </p>
        </div>
        <Link
          href="/admin/moments/edit"
          prefetch={false}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85"
        >
          <Plus className="size-4" aria-hidden="true" />
          写一篇
        </Link>
      </header>

      {data.items.length === 0 ? (
        <p className="mt-8 rounded-3xl border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
          还没有任何记录。
        </p>
      ) : (
        <ul className="mt-8 divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card shadow-card-sm">
          {data.items.map((moment) => {
            const draft = moment.status === "draft";
            return (
              <li
                key={moment.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 sm:px-5"
              >
                <span className="w-20 shrink-0 sm:w-24">
                  {moment.cover ? (
                    <Cover
                      src={moment.cover}
                      alt=""
                      className="aspect-[4/3] rounded-xl"
                    />
                  ) : (
                    <CoverPlaceholder className="aspect-[4/3] rounded-xl" />
                  )}
                </span>

                <div className="min-w-48 flex-1 basis-48">
                  <Link
                    href={`/admin/moments/edit/${moment.id}`}
                    prefetch={false}
                    className="font-serif text-lg leading-snug [overflow-wrap:anywhere] hover:text-pink-dark"
                  >
                    {moment.title}
                  </Link>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <time dateTime={moment.momentDate}>
                      {dotted(moment.momentDate)}
                    </time>
                    <span>{moment.authorName}</span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5",
                        draft
                          ? "bg-surface-muted"
                          : "bg-pink-softer text-accent-foreground",
                      )}
                    >
                      {draft ? "草稿" : "已发布"}
                    </span>
                    {moment.isProtected && (
                      <span className="inline-flex items-center gap-1">
                        <Lock className="size-3" aria-hidden="true" />
                        上锁
                      </span>
                    )}
                  </p>
                </div>

                <div
                  role="group"
                  aria-label={`${moment.title} 的操作`}
                  className="flex shrink-0 items-center gap-0.5"
                >
                  {/* 草稿在前台看不到，所以不给「查看」。 */}
                  {draft ? (
                    <ButtonLink
                      href={`/admin/moments/edit/${moment.id}`}
                      variant="ghost"
                      size="sm"
                      className="[@media(hover:none)]:h-11"
                    >
                      <PenLine className="size-4" aria-hidden="true" />
                      编辑
                    </ButtonLink>
                  ) : (
                    <>
                      <ButtonLink
                        href={moment.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant="ghost"
                        size="sm"
                        className="[@media(hover:none)]:h-11"
                      >
                        <Eye className="size-4" aria-hidden="true" />
                        查看
                      </ButtonLink>
                      <ButtonLink
                        href={`/admin/moments/edit/${moment.id}`}
                        variant="ghost"
                        size="sm"
                        className="[@media(hover:none)]:h-11"
                      >
                        <PenLine className="size-4" aria-hidden="true" />
                        编辑
                      </ButtonLink>
                    </>
                  )}
                  <DeleteMomentButton id={moment.id} title={moment.title} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        basePath="/admin/moments"
        label="记录翻页"
      />
    </div>
  );
}
