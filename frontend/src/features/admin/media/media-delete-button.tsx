"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, MediaDeleteFailure } from "@/lib/api-types";

/** 删除一张图：先问一句；还有地方在用就把那些地方列出来。 */
export function MediaDeleteButton({ objectKey }: { objectKey: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<MediaDeleteFailure | null>(null);

  async function remove() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await apiSend<Ack>("/api/v1/admin/media/delete", { objectKey });
      toast.success("图片已删除，相关缓存也已清理。");
      setOpen(false);
      router.refresh();
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.data &&
        typeof cause.data === "object"
      ) {
        const data = cause.data as MediaDeleteFailure;
        if (Array.isArray(data.references)) {
          // 引用清单里有可点的「去改」链接；先收起对话框，别让焦点陷阱把清单隔在后面。
          setOpen(false);
          setFailure(data);
        } else {
          toast.error(cause.message);
        }
      } else {
        toast.error(
          cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        className="rounded-full text-destructive"
        data-js-only=""
      >
        删除
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="删除图片"
        description="删除后无法恢复，确定继续吗？"
        confirmText="删除"
        tone="destructive"
        busy={busy}
        onConfirm={() => void remove()}
      />
      {failure && (
        <section
          role="alert"
          className="mt-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-xs"
        >
          <p>{failure.message}</p>
          <p className="mt-1">先删除这些地方的引用：</p>
          <ul className="mt-1 list-disc pl-4">
            {failure.references.map((reference) => (
              <li key={`${reference.area}-${reference.description}`}>
                {reference.area}：{reference.description}
                <a
                  href={reference.editUrl}
                  className="ml-1 text-pink-dark underline underline-offset-2"
                >
                  去改
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
