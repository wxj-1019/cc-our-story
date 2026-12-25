import type { ShopCardData } from "@/lib/api-types";

export type CardAction = {
  url?: string;
  hint: string;
  tip?: string;
  done: boolean;
};

/**
 * 这张卡片现在该显示什么动作，和旧后台 CardAction 的口径一致：
 * 能去做的给链接，只能等的给一句说明，已经结束的标出来。
 */
export function cardAction(card: ShopCardData, myRole: string): CardAction {
  const isSeller = card.sellerRole === myRole;
  const isBuyer = card.buyerRole === myRole;

  switch (card.status) {
    case "listed":
      return isSeller
        ? {
            hint: "等待兑换",
            tip: `「${card.title}」已发布，正在等待对方兑换`,
            done: false,
          }
        : { url: `/shop?focus=${card.id}`, hint: "立即兑换", done: false };
    case "redeemed":
      return isBuyer
        ? {
            url: `/shop/warehouse?focus=${card.id}`,
            hint: "前往使用",
            done: false,
          }
        : {
            hint: "等待使用",
            tip: `「${card.title}」已由 ${card.buyerName} 兑换，等待对方发起使用`,
            done: false,
          };
    case "pendingConfirm":
      return isSeller
        ? {
            url: `/shop/warehouse?focus=${card.id}`,
            hint: "前往确认",
            done: false,
          }
        : {
            hint: "等待确认",
            tip: `使用申请已提交，等待 ${card.sellerName} 确认完成`,
            done: false,
          };
    case "used":
      return { hint: "已完成", tip: `「${card.title}」已完成使用`, done: true };
    case "listingExpired":
      return {
        hint: "已结束",
        tip: `「${card.title}」在上架期限内未被兑换，现已自动结束`,
        done: true,
      };
    default:
      return {
        hint: "已结束",
        tip: `「${card.title}」已过期，无法恢复`,
        done: true,
      };
  }
}
