import Link from "next/link";
import { ButtonLink } from "@/components/ui/button-link";
import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import { DeleteAnniversaryButton } from "./delete-anniversary-button";
import { dotted } from "@/lib/format";
import type { AdminAnniversariesPage } from "@/lib/api-types";

/** 后台的纪念日：全部日子都在，私密标出来，可以改也可以删。 */
export function AdminAnniversariesPageView({
  data,
}: {
  data: AdminAnniversariesPage;
}) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>ANNIVERSARIES</Kicker>
          <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
            纪念日
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            一共 {data.totalCount} 个日子。
          </p>
        </div>
        <ButtonLink
          href="/admin/anniversaries/edit"
          className="rounded-full px-5"
        >
          写一个日子
        </ButtonLink>
      </header>

      {data.items.length === 0 ? (
        <p className="mt-8 rounded-3xl border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
          还没有纪念日，去写一个吧。
        </p>
      ) : (
        <ul className="mt-8 divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card shadow-card-sm">
          {data.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 sm:px-5"
            >
              <div className="min-w-0 flex-1">
                <Link
                  href={`/admin/anniversaries/edit?id=${item.id}`}
                  prefetch={false}
                  // 负外边距抵消内边距：视觉位置不变，但手指能点到的范围从 21px 高扩到 29px。
                  className="-my-1 inline-block py-1 font-serif text-lg leading-snug hover:text-pink-dark"
                >
                  {item.title}
                </Link>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{item.kindName}</span>
                  <time dateTime={item.originalDate}>
                    {dotted(item.originalDate)}
                  </time>
                  <span>{item.calendarName}</span>
                  <span>{item.repeatYearly ? "每年重复" : "仅一次"}</span>
                  {item.isPrivate && <span>私密</span>}
                  {item.isToday && <span>就在今天</span>}
                  {item.authorName && <span>{item.authorName}</span>}
                </p>
              </div>
              {/* 触屏上行操作按手指的尺寸走 44px 高；鼠标环境保持 sm 档的 36px，列表排得密一点。 */}
              <div className="flex shrink-0 items-center gap-1">
                <ButtonLink
                  href={`/anniversaries/${item.id}`}
                  variant="ghost"
                  size="sm"
                  className="rounded-full pointer-coarse:min-h-11"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  查看
                </ButtonLink>
                <ButtonLink
                  href={`/admin/anniversaries/edit?id=${item.id}`}
                  variant="ghost"
                  size="sm"
                  className="rounded-full pointer-coarse:min-h-11"
                >
                  编辑
                </ButtonLink>
                <DeleteAnniversaryButton id={item.id} title={item.title} />
              </div>
            </li>
          ))}
        </ul>
      )}

      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        basePath="/admin/anniversaries"
        label="纪念日翻页"
      />
    </div>
  );
}
