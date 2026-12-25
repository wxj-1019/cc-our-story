"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
  const guest = myRole === "guest";
  const mine = item.sellerRole === myRole;
  const canBuy = !guest && !mine && item.isOnSale && balance >= item.price;

  if (guest) {
    return <p className="text-xs text-muted-foreground">登录后才能兑换</p>;
  }
  if (mine) {
    return <p className="text-xs text-muted-foreground">你发布的心愿</p>;
  }
  if (!item.isOnSale) {
    return <p className="text-xs text-muted-foreground">{item.statusName}</p>;
  }
  if (!canBuy) {
    return (
      <p className="text-xs text-muted-foreground">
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
      disabled={busy}
      onClick={() => void buy()}
      className="rounded-full"
      data-js-only=""
    >
      {busy ? "正在兑换…" : "立即兑换"}
    </Button>
  );
}
