import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { pageHref, paginationItems } from "@/lib/pagination";
import { cn } from "cn";

const linkClass = buttonVariants({
  variant: "ghost",
  className: "h-11 min-w-11 rounded-full px-3 tabular-nums",
});

/**
 * 翻页器：上一页、页码（首尾两页和当前页左右各两页，中间用省略号隔开）、下一页。
 * 第 1 页和最后一页本身就在页码里，所以不再另设「首页」「尾页」，免得同一个目标出现两次。
 * 只有一页时什么都不显示。
 * query 是翻页时要一路带上的参数（搜索的关键词、照片墙的筛选条件）。
 * param 给第二个分页换一个参数名（默认 page）。
 */
export function Pagination({
  page,
  totalPages,
  basePath,
  query,
  label = "翻页",
  param,
}: {
  page: number;
  totalPages: number;
  basePath: string;
  query?: Record<string, string>;
  label?: string;
  param?: string;
}) {
  if (totalPages <= 1) return null;

  const href = (target: number) => pageHref(basePath, target, query, param);

  return (
    <nav aria-label={label} className="mt-12">
      <ol className="flex flex-wrap items-center justify-center gap-1">
        {page > 1 && (
          <li>
            <Link
              href={href(page - 1)}
              prefetch={false}
              className={linkClass}
              aria-label="上一页"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </Link>
          </li>
        )}

        {paginationItems(page, totalPages).map((item, index) =>
          item.type === "gap" ? (
            <li
              key={`gap-${index}`}
              aria-hidden="true"
              className={cn(
                "px-1 text-muted-foreground",
                item.narrowOnly && "sm:hidden",
              )}
            >
              …
            </li>
          ) : item.current ? (
            <li key={item.page}>
              <span
                aria-current="page"
                className="inline-flex h-11 min-w-11 items-center justify-center rounded-full bg-primary px-3 text-sm font-medium text-primary-foreground tabular-nums"
              >
                {item.page}
              </span>
            </li>
          ) : (
            <li key={item.page} className={cn(item.far && "hidden sm:block")}>
              <Link
                href={href(item.page)}
                prefetch={false}
                className={linkClass}
              >
                {item.page}
              </Link>
            </li>
          ),
        )}

        {page < totalPages && (
          <li>
            <Link
              href={href(page + 1)}
              prefetch={false}
              className={linkClass}
              aria-label="下一页"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </li>
        )}
      </ol>
    </nav>
  );
}
