"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiDownload } from "@/lib/client-api";

type Kind = "export" | "download";

const LABELS: Record<Kind, { title: string; description: string }> = {
  export: {
    title: "导出可读内容",
    description: "Markdown 记录、JSON、图片和 site.json。",
  },
  download: {
    title: "下载完整备份",
    description: "数据库、上传目录、配置和 Data Protection 密钥，恢复站点用。",
  },
};

/** 下载两个 ZIP：和写操作一样要过防伪校验，先向浏览器要一对令牌再发请求。 */
export function BackupDownloads() {
  const [busy, setBusy] = useState<Kind | null>(null);

  async function download(kind: Kind) {
    if (busy) return;
    setBusy(kind);
    try {
      const response = await apiDownload(`/api/v1/admin/backup/${kind}`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download =
        response.headers
          .get("content-disposition")
          ?.match(/filename="?([^";]+)"?/)?.[1] ?? `cc-our-story-${kind}.zip`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success("备份已经开始下载。");
    } catch (cause) {
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-2" data-js-only="">
      {(["export", "download"] as Kind[]).map((kind) => (
        <section
          key={kind}
          className="rounded-3xl border border-border bg-card p-5 shadow-card-sm"
        >
          <h2 className="font-serif text-xl">{LABELS[kind].title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {LABELS[kind].description}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={() => void download(kind)}
            className="mt-4 rounded-full"
          >
            {busy === kind ? "正在打包…" : LABELS[kind].title}
          </Button>
        </section>
      ))}
    </div>
  );
}
