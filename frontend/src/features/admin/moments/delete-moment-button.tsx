"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import type { Ack } from "@/lib/api-types";
import { apiSend } from "@/lib/client-api";

/**
 * 删除一篇记录。先问一句，确认了才真的删。
 * 列表是服务端渲染的：删完让 Next 重新取一遍，那一行才会消失。
 */
export function DeleteMomentButton({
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
    setBusy(true);
    try {
      await apiSend<Ack>(`/api/v1/admin/moments/${id}/delete`, {});
      toast.success("这条记录已经删掉了。");
      setOpen(false);
      router.refresh();
    } catch (error) {
      // 没删成：对话框留着，那一行也还在，可以再试。
      toast.error(
        error instanceof ApiError ? error.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="text-destructive hover:bg-destructive/10 hover:text-destructive [@media(hover:none)]:h-11"
        aria-label={`删除 ${title}`}
        onClick={() => setOpen(true)}
      >
        <Trash2 className="size-4" aria-hidden="true" />
        删除
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="删除这篇记录？"
        description={
          <>
            「<span className="text-foreground">{title}</span>
            」下面的留言会一并删除， 删掉之后找不回来了。
          </>
        }
        confirmText="删除"
        tone="destructive"
        busy={busy}
        busyText="正在删除…"
        onConfirm={remove}
      />
    </>
  );
}
