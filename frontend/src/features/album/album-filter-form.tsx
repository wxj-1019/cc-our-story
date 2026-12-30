import Link from "next/link";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { QueryForm } from "@/components/ui/query-form";
import type { AlbumCount, AlbumOptions } from "@/lib/api-types";
import { isFiltered, type FilterValues } from "./album-query";

/**
 * 照片墙的筛选：年份、心情、地点三个下拉。
 * 是一张靠地址参数工作的表单（见 QueryForm）：没有脚本也能提交；换筛选就回到第 1 页。
 */
export function AlbumFilterForm({
  filters,
  options,
}: {
  filters: FilterValues;
  options: AlbumOptions;
}) {
  return (
    <QueryForm
      basePath="/album"
      aria-label="筛选照片"
      // 手机上排成 2×2：三个下拉加一个筛选按钮，第一张照片不用被挤到首屏之外；宽屏还是横排。
      className="album-filter mt-6 grid grid-cols-2 gap-3 p-4 sm:mt-8 sm:flex sm:flex-row sm:flex-wrap sm:items-end sm:p-5"
    >
      <FilterSelect
        label="年份"
        name="year"
        value={filters.year === null ? "" : String(filters.year)}
        options={options.years}
        allLabel="全部年份"
        format={(value) => `${value} 年`}
      />
      <FilterSelect
        label="心情"
        name="mood"
        value={filters.mood ?? ""}
        options={options.moods}
        allLabel="全部心情"
      />
      <FilterSelect
        label="地点"
        name="location"
        value={filters.location ?? ""}
        options={options.locations}
        allLabel="全部地点"
      />
      <div className="album-filter-actions flex flex-wrap gap-2 self-end sm:ml-auto">
        <button
          type="submit"
          className={buttonVariants({
            className: "album-filter-submit rounded-full",
          })}
        >
          筛选
        </button>
        {isFiltered(filters) && (
          <Link
            href="/album"
            prefetch={false}
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "album-filter-clear rounded-full text-muted-foreground",
            )}
          >
            清除筛选
          </Link>
        )}
      </div>
    </QueryForm>
  );
}

function FilterSelect({
  label,
  name,
  value,
  options,
  allLabel,
  format,
}: {
  label: string;
  name: string;
  value: string;
  options: AlbumCount[];
  allLabel: string;
  /** 年份这类要补一个单位的。 */
  format?: (value: string) => string;
}) {
  const id = `album-filter-${name}`;
  const show = (option: AlbumCount) =>
    `${format ? format(option.value) : option.value} · ${option.count} 张`;

  return (
    <div className="album-filter-field flex min-w-0 flex-col gap-1.5 sm:w-44 sm:flex-none">
      <label
        htmlFor={id}
        className="album-filter-label text-xs font-medium text-muted-foreground"
      >
        {label}
      </label>
      {/* key 跟着选中的值走：站内跳转（比如点「清除筛选」）时这个表单不会重新挂载，
          而非受控的下拉只在挂载时认一次 defaultValue，不给 key 的话页面已经换了、下拉还停在旧值。 */}
      <select
        key={value}
        id={id}
        name={name}
        defaultValue={value}
        className="album-filter-select h-11 w-full rounded-xl border border-input px-3 text-sm text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
      >
        <option value="">{allLabel}</option>
        {/* 地址里选中的值哪怕一张不剩，接口也会把它列在可选项里，这里一定显示得出它 */}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {show(option)}
          </option>
        ))}
      </select>
    </div>
  );
}
