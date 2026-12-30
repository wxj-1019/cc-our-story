"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, AdminCommentData } from "@/lib/api-types";

/** 放出/压下和删除一条留言；删除先问一句。 */
export function CommentActions({ comment }: { comment: AdminCommentData }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function call(path: string, body: unknown, message: string) {
    if (busy) return;
    setBusy(true);
    try {
      await apiSend<Ack>(path, body);
      toast.success(message);
      router.refresh();
    } catch (cause) {
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex items-center gap-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() =>
          void call(
            `/api/v1/admin/comments/${comment.id}/toggle`,
            { approved: !comment.isApproved },
            comment.isApproved
              ? "这条留言已被压下（不可见）"
              : "这条留言已放出（可见）",
          )
        }
        className="rounded-full"
        data-js-only=""
      >
        {comment.isApproved ? "压下" : "放出"}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() => setDeleting(true)}
        className="rounded-full text-destructive"
        data-js-only=""
      >
        删除
      </Button>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="删除留言"
        description="删掉之后找不回来了哦~"
        confirmText="删除"
        tone="destructive"
        busy={busy}
        onConfirm={() => {
          setDeleting(false);
          void call(
            `/api/v1/admin/comments/${comment.id}/delete`,
            {},
            "留言已经删掉了。",
          );
        }}
      />
    </span>
  );
}
