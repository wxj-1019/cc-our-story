"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { ShopActionData, ShopCardData } from "@/lib/api-types";

/**
 * 「立即兑换」。自己发布的不能兑换，心意不够就说还差多少；
 * 能不能点由页面按当前身份算，和旧页面 BuyHint 的口径一致。
 */
export function BuyButton({
  item,
  myRole,
  balance,
}: {
  item: ShopCardData;
  myRole: string;
  balance: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const guest = myRole === "guest";
  const mine = item.sellerRole === myRole;
  const canBuy = !guest && !mine && item.isOnSale && balance >= item.price;

  if (guest) {
    return <p className="text-xs text-foreground/80">登录后才能兑换</p>;
  }
  if (mine) {
    return <p className="text-xs text-foreground/80">你发布的心愿</p>;
  }
  if (!item.isOnSale) {
    return <p className="text-xs text-foreground/80">{item.statusName}</p>;
  }
  if (!canBuy) {
    return (
      <p className="text-xs text-foreground/80">
        还差 {item.price - balance} 心意
      </p>
    );
  }

  async function buy() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await apiSend<ShopActionData>(
        `/api/v1/shop/${item.id}/purchase`,
        {},
      );
      toast.success(result.message);
      setConfirming(false);
      router.refresh();
    } catch (cause) {
      setConfirming(false);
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
        disabled={busy}
        onClick={() => setConfirming(true)}
        className="rounded-full"
        data-js-only=""
      >
        {busy ? "正在兑换…" : "立即兑换"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="确认兑换这件心愿？"
        description={
          <>
            <p>
              将使用 {item.price} 心意兑换「{item.title}」，确认后进入心愿仓库。
            </p>
            <p>
              当前余额 {balance} 心意，兑换后剩余 {balance - item.price} 心意。
            </p>
          </>
        }
        confirmText="确认兑换"
        busyText="正在兑换…"
        busy={busy}
        onConfirm={() => void buy()}
      />
    </>
  );
}
