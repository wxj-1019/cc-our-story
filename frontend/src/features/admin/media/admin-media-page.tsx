import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Cover } from "@/components/ui/cover";
import { MediaDeleteButton } from "./media-delete-button";
import { MediaCopyButton } from "./media-copy-button";
import { MediaUploadForm } from "./media-upload-form";
import { dottedTime } from "@/lib/format";
import type { MediaPage } from "@/lib/api-types";

function sizeText(size: number): string {
  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(1)} KB`
    : `${(size / 1024 / 1024).toFixed(2)} MB`;
}

/** 后台的图片库：上传、复制地址、删除（有引用的地方先拦住）。 */
export function AdminMediaPageView({ data }: { data: MediaPage }) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <PageHeader
        align="left"
        kicker="MEDIA LIBRARY"
        title="图片库"
        description={`一共 ${data.totalCount} 张，存在${data.driverName}。`}
      />

      <MediaUploadForm />

      {data.items.length === 0 ? (
        <p className="mt-8 rounded-3xl border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
          还没有图片，先传一张吧。
        </p>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {data.items.map((item) => (
            <li
              key={item.objectKey}
              className="flex flex-col rounded-3xl border border-border bg-card p-4 shadow-card-sm"
            >
              <Cover
                src={item.thumbUrl}
                alt={item.name}
                className="aspect-[4/3] rounded-2xl"
              />
              <p
                className="mt-3 line-clamp-2 text-sm [overflow-wrap:anywhere]"
                title={item.objectKey}
              >
                {item.name}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {sizeText(item.size)} · {dottedTime(item.uploadedAt)}
              </p>
              <div className="mt-3 flex flex-wrap items-start gap-2">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center text-xs text-pink-dark underline underline-offset-2"
                >
                  原图
                </a>
                <MediaCopyButton url={item.url} />
                <MediaDeleteButton objectKey={item.objectKey} />
              </div>
            </li>
          ))}
        </ul>
      )}

      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        basePath="/admin/media"
        label="图片翻页"
      />
    </div>
  );
}
