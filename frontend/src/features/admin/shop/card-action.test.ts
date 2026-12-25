import { describe, expect, it } from "vitest";
import { cardAction } from "./card-action";
import { card } from "@/features/shop/shop-fixtures";

describe("cardAction", () => {
  it("上架中：自己发布的等待兑换，对方的可以立即兑换", () => {
    const mine = cardAction(card({ sellerRole: "boy" }), "boy");
    expect(mine.url).toBeUndefined();
    expect(mine.hint).toBe("等待兑换");
    expect(mine.tip).toContain("正在等待对方兑换");

    const other = cardAction(card({ id: 7, sellerRole: "boy" }), "girl");
    expect(other.url).toBe("/shop?focus=7");
    expect(other.hint).toBe("立即兑换");
  });

  it("可使用：自己是买家就去使用，发布者只能等", () => {
    const buyer = cardAction(
      card({ status: "redeemed", buyerRole: "girl", id: 7 }),
      "girl",
    );
    expect(buyer.url).toBe("/shop/warehouse?focus=7");
    const seller = cardAction(
      card({ status: "redeemed", buyerRole: "girl" }),
      "boy",
    );
    expect(seller.hint).toBe("等待使用");
  });

  it("待履约：发布者去确认，买家等待确认", () => {
    const seller = cardAction(card({ status: "pendingConfirm", id: 7 }), "boy");
    expect(seller.url).toBe("/shop/warehouse?focus=7");
    const buyer = cardAction(card({ status: "pendingConfirm" }), "girl");
    expect(buyer.hint).toBe("等待确认");
  });

  it("已使用和已过期：都是终态，不给链接", () => {
    expect(cardAction(card({ status: "used" }), "girl").done).toBe(true);
    expect(cardAction(card({ status: "listingExpired" }), "boy").done).toBe(
      true,
    );
    expect(cardAction(card({ status: "expired" }), "boy").done).toBe(true);
  });
});
