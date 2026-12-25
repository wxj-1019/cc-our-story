import type { ShopCardData } from "@/lib/api-types";

export function card(overrides: Partial<ShopCardData> = {}): ShopCardData {
  return {
    id: 1,
    title: "一起看一次日出",
    description: "挑一个周末，凌晨四点出发。",
    coverUrl: "/uploads/demo/dawn.jpg",
    cover: "/media/cover/demo/dawn.jpg",
    price: 20,
    isPrivate: false,
    status: "listed",
    statusName: "上架中",
    statusTone: "listed",
    sellerRole: "boy",
    sellerName: "阿明",
    buyerRole: null,
    buyerName: null,
    redeemMode: "mutualConfirm",
    redeemName: "双方确认",
    listedAt: "2026-12-20T10:00:00",
    deadline: null,
    daysLeft: null,
    usedAt: null,
    isOnSale: true,
    isFinal: false,
    isExpiringSoon: false,
    ...overrides,
  };
}
