"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack } from "@/lib/api-types";

/** 删除一个纪念日：先问一句，确认后从列表里消失。 */
export function DeleteAnniversaryButton({
  id,
  title,
}: {
  id: number;
  title: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      await apiSend<Ack>(`/api/v1/admin/anniversaries/${id}/delete`, {});
      toast.success("这个纪念日已经删掉了。");
      setOpen(false);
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
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        className="rounded-full text-destructive pointer-coarse:min-h-11"
        data-js-only=""
      >
        删除
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="删除纪念日"
        description={`删除后无法恢复「${title}」，确定继续吗？`}
        confirmText="删除"
        tone="destructive"
        busy={busy}
        onConfirm={() => void remove()}
      />
    </>
  );
}
