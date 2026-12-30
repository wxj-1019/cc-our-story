import Link from "next/link";
import { ArrowRight, Camera, PenLine } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { adminSections, type AdminSection } from "@/lib/admin-nav";
import { dotted } from "@/lib/format";
import type { AdminMomentsPage } from "@/lib/api-types";
import { cn } from "cn";

/**
 * 后台总览：先给最常用的一块（点点滴滴），其余栏目列出来当入口。
 * 更细的统计（心意、留言待审、通知发送情况）等各自那一块迁过来时再加。
 */
export function AdminHomePage({
  personal,
  moments,
}: {
  personal: boolean;
  moments: AdminMomentsPage;
}) {
  const latest = moments.items.slice(0, 5);
  const others = adminSections(personal).filter(
    (section) => section.href !== "/admin" && section.href !== "/admin/moments",
  );
  const drafts = moments.items.filter((item) => item.status === "draft").length;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <PageHeader
        align="left"
        kicker="DASHBOARD"
        title="总览"
        description="今天想留下点什么？"
      />

      <section
        aria-labelledby="moments-overview-title"
        className="mt-8 rounded-3xl border border-border bg-card p-6 shadow-card-sm sm:p-8"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="moments-overview-title"
              className="flex items-center gap-2 font-serif text-2xl"
            >
              <Camera className="size-5 text-pink" aria-hidden="true" />
              点点滴滴
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              一共{" "}
              <strong className="text-foreground tabular-nums">
                {moments.totalCount}
              </strong>{" "}
              篇
              {drafts > 0 && (
                <>
                  ，本页有{" "}
                  <strong className="text-foreground tabular-nums">
                    {drafts}
                  </strong>{" "}
                  篇草稿
                </>
              )}
            </p>
          </div>
          <Link
            href="/admin/moments/edit"
            prefetch={false}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover"
          >
            <PenLine className="size-4" aria-hidden="true" />
            写一篇
          </Link>
        </div>

        {latest.length > 0 ? (
          <ul className="mt-5 divide-y divide-border border-t border-border">
            {latest.map((moment) => (
              <li key={moment.id}>
                <Link
                  href={`/admin/moments/edit/${moment.id}`}
                  prefetch={false}
                  className="group flex min-h-12 items-center gap-3 py-2 text-sm"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="min-w-0 truncate">{moment.title}</span>
                    {moment.status === "draft" && (
                      <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted-foreground">
                        草稿
                      </span>
                    )}
                  </span>
                  <time
                    dateTime={moment.momentDate}
                    className="shrink-0 text-xs text-muted-foreground tabular-nums"
                  >
                    {dotted(moment.momentDate)}
                  </time>
                  <ArrowRight
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-5 border-t border-border pt-5 text-sm text-muted-foreground">
            还没有记录，从第一篇开始吧。
          </p>
        )}

        <Link
          href="/admin/moments"
          prefetch={false}
          className="mt-4 inline-flex min-h-11 items-center gap-1 rounded-full text-sm text-pink-dark hover:underline"
        >
          全部记录
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </section>

      <section aria-labelledby="other-sections-title" className="mt-8">
        <h2 id="other-sections-title" className="font-serif text-xl">
          其余栏目
        </h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {others.map((section, index) => (
            <SectionTile
              key={section.href}
              section={section}
              // 单数个的时候最后一张独占一行，比孤零零挂在左半边好看。
              className={
                index === others.length - 1 && others.length % 2 === 1
                  ? "sm:col-span-2"
                  : undefined
              }
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

function SectionTile({
  section,
  className,
}: {
  section: AdminSection;
  className?: string;
}) {
  const { href, label, icon: Icon, ready } = section;
  const body = (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-pink-softer text-pink-dark">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {ready ? (
        <ArrowRight
          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      ) : (
        <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-[0.68rem] text-muted-foreground">
          迁移中
        </span>
      )}
    </>
  );
  const shape =
    "flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-sm";

  // 还没迁到新前端的栏目不给链接（点开就是 404），只列出名字。
  return (
    <li className={className}>
      {ready ? (
        <Link
          href={href}
          prefetch={false}
          className={cn(shape, "group transition-shadow hover:shadow-card-md")}
        >
          {body}
        </Link>
      ) : (
        <span
          aria-disabled="true"
          title="这一块还在往新前台迁，暂时请回旧后台操作"
          className={cn(shape, "text-muted-foreground")}
        >
          {body}
        </span>
      )}
    </li>
  );
}
