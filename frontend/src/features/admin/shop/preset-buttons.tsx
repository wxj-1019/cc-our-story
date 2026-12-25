"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, ShopPresetData } from "@/lib/api-types";

/** 预设的启用/停用和删除；删掉只影响以后，已经发出去的心愿不受影响。 */
export function PresetButtons({ preset }: { preset: ShopPresetData }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function call(path: string, message: string, body: object = {}) {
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
    <div className="mt-3 flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() =>
          void call(
            `/api/v1/admin/shop/presets/${preset.id}/toggle`,
            preset.isActive ? "预设已经停用" : "预设已启用",
            { active: !preset.isActive },
          )
        }
        className="rounded-full"
        data-js-only=""
      >
        {preset.isActive ? "停用" : "启用"}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() => setConfirming(true)}
        className="rounded-full text-destructive"
        data-js-only=""
      >
        删除
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="删除预设"
        description={`确定删除「${preset.title}」吗？已经发布的心愿不受影响。`}
        confirmText="删除"
        tone="destructive"
        busy={busy}
        onConfirm={() => {
          setConfirming(false);
          void call(
            `/api/v1/admin/shop/presets/${preset.id}/delete`,
            "预设已删除，之前发布的心愿不受影响",
          );
        }}
      />
    </div>
  );
}
