"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { ShopActionData } from "@/lib/api-types";

type Action = "use" | "confirm" | "cancel";

/** 仓库里的三个动作：使用、确认完成、撤回。做完重新取这一页，状态就是最新的。 */
export function WarehouseAction({
  id,
  action,
  label,
  variant = "default",
}: {
  id: number;
  action: Action;
  label: string;
  variant?: "default" | "ghost" | "outline";
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function run() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await apiSend<ShopActionData>(
        `/api/v1/shop/${id}/${action}`,
        {},
      );
      toast.success(result.message);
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
    <Button
      type="button"
      size="sm"
      variant={variant}
      disabled={busy}
      onClick={() => void run()}
      className="rounded-full"
      data-js-only=""
    >
      {busy ? "正在处理…" : label}
    </Button>
  );
}
