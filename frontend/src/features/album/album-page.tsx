import { Image as ImageIcon, SearchX } from "lucide-react";
import type { CSSProperties } from "react";
import { ButtonLink } from "@/components/ui/button-link";
import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import type { AlbumPage as AlbumPageData, AlbumPhoto } from "@/lib/api-types";
import { ArticleLightbox } from "@/features/moments/article-lightbox";
import { dotted } from "@/lib/format";
import { albumRatio, albumRows, filterParams, isFiltered } from "./album-query";
import { AlbumFilterForm } from "./album-filter-form";

/**
 * 照片墙：点点滴滴和纪念日里的照片按日子从近到远排在一面墙上，每张按它自己的长宽比占位。
 *
 * 排版不靠脚本（见 globals.css 的 .album-grid）。每张照片是一个链到所属记录的链接：
 * 没有脚本时点进去是那篇记录，有脚本时留在墙上看大图（见 ArticleLightbox）。
 */
export function AlbumPageView({
  data,
  authenticated,
}: {
  data: AlbumPageData;
  authenticated: boolean;
}) {
  const photos = data.items;
  const filtered = isFiltered(data.filters);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
      <header className="text-center">
        <Kicker>PHOTO WALL</Kicker>
        <h1 className="mt-4 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
          照片墙
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          点点滴滴和纪念日里的每一张照片，按记下的日子排在一面墙上。
        </p>
        {data.totalCount > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {filtered
              ? `这个筛选下有 ${data.totalCount} 张`
              : `一共 ${data.totalCount} 张`}
          </p>
        )}
      </header>

      {data.options.years.length > 0 && (
        <AlbumFilterForm filters={data.filters} options={data.options} />
      )}

      {photos.length > 0 ? (
        <>
          <div className="album-wall mt-8 sm:mt-10">
            <ul className="album-grid" aria-label="照片">
              {photos.map((photo) => (
                <PhotoTile
                  key={`${photo.source}:${photo.sourceId}:${photo.imageUrl}`}
                  photo={photo}
                />
              ))}
            </ul>
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            basePath="/album"
            query={filterParams(data.filters)}
          />
          <ArticleLightbox group="album" />
          {/* 有脚本时点一张是放大看，没有脚本时是去它所属的记录。 */}
          <noscript>
            <style>{".album-grid [data-lightbox]{cursor:pointer}"}</style>
          </noscript>
        </>
      ) : (
        <section className="mt-8 rounded-3xl border border-border bg-card px-6 py-14 text-center shadow-card-sm sm:mt-10">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-pink-softer text-pink-dark">
            {filtered ? (
              <SearchX className="size-7" aria-hidden="true" />
            ) : (
              <ImageIcon className="size-7" aria-hidden="true" />
            )}
          </span>
          <h2 className="mt-5 font-serif text-2xl">
            {filtered ? "这个筛选下没有照片" : "墙上还没有照片"}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {filtered
              ? "换个年份、心情或地点试试。"
              : "写一篇带图的记录，或者给纪念日加一张封面，照片就会出现在这里。"}
          </p>
          <div className="mt-6">
            {filtered ? (
              <ButtonLink
                href="/album"
                variant="outline"
                className="rounded-full"
              >
                清除筛选
              </ButtonLink>
            ) : (
              authenticated && (
                <ButtonLink href="/admin/moments/edit" className="rounded-full">
                  去写一篇
                </ButtonLink>
              )
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function PhotoTile({ photo }: { photo: AlbumPhoto }) {
  const ratio = albumRatio(photo.width, photo.height);

  return (
    <li style={{ "--album-span": albumRows(ratio) } as CSSProperties}>
      <a
        href={photo.url}
        data-lightbox="album"
        // 墙上铺的是缩略图，点开看的是等比的大图。不看原图：原图动辄好几 MB，一面墙点起来太慢。
        data-full={photo.preview}
        data-caption={[photo.title, dotted(photo.date), photo.location]
          .filter(Boolean)
          .join(" · ")}
        className="group relative block h-full overflow-hidden rounded-xl bg-surface-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- 私密图片要带 Cookie，不能走图片优化器 */}
        <img
          src={photo.thumb}
          alt=""
          width={photo.width ?? undefined}
          height={photo.height ?? undefined}
          loading="lazy"
          decoding="async"
          className="block h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transition-none"
        />
        {/* 标题和日子压在照片下沿上，不另外占高度：每张照片的高度只由它的长宽比决定。 */}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-0.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3 pt-10 pb-2.5 text-white">
          {/* 段落之间留一个真正的空格：读屏把链接的名字连起来念时，标题和日子才不会粘成一句。 */}
          <span className="truncate text-sm font-medium drop-shadow-[0_1px_2px_rgb(0_0_0/0.8)]">
            {photo.title}
          </span>{" "}
          <span className="flex items-center gap-1.5 text-xs text-white/90">
            <time dateTime={photo.date} className="shrink-0 tabular-nums">
              {dotted(photo.date)}
            </time>
            {photo.location && (
              <>
                <span className="sr-only">，</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{photo.location}</span>
              </>
            )}
          </span>
        </span>
      </a>
    </li>
  );
}
