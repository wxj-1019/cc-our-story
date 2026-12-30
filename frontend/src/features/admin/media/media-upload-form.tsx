"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { uploadImages } from "@/features/admin/moments/image-upload";
import {
  IMAGE_ACCEPT,
  uploadToLibrary,
} from "@/features/admin/moments/media-requests";

/** 往图片库传几张图：逐张上传、逐张报进度，HEIC 在浏览器里先转成 JPEG。 */
export function MediaUploadForm() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{
    ratio: number;
    label: string;
  } | null>(null);

  async function upload(files: File[]) {
    if (files.length === 0 || busy) return;
    setBusy(true);
    try {
      const report = await uploadImages(files, {
        upload: uploadToLibrary,
        onProgress: (ratio, label) => setProgress({ ratio, label }),
      });
      if (report.uploaded > 0) toast.success(report.summary);
      if (report.failure) toast.error(report.failure);
      if (input.current) input.current.value = "";
      setProgress(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="上传图片"
      className="mt-6 rounded-3xl border border-dashed border-border bg-surface-soft p-5"
      data-js-only=""
    >
      <label className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium">选几张图传上去</span>
        <input
          ref={input}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          disabled={busy}
          onChange={(event) =>
            void upload(Array.from(event.target.files ?? []))
          }
          className="max-w-full text-xs file:mr-3 file:rounded-full file:border-0 file:bg-primary file:px-4 file:py-2 file:text-primary-foreground"
        />
        {busy && (
          <span className="text-xs text-muted-foreground">
            {progress?.label}
          </span>
        )}
      </label>
      {progress && (
        <progress
          value={progress.ratio}
          max={1}
          className="mt-3 h-1.5 w-full accent-pink-dark"
          aria-label="上传进度"
        />
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        一张一张地传，某张失败了也不会挡住其它的；HEIC 会在浏览器里转成 JPEG。
      </p>
    </section>
  );
}
