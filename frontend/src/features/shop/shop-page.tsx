import { Store } from "lucide-react";
import Link from "next/link";
import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import { ShopItemCard } from "./shop-item-card";
import { BuyButton } from "./buy-button";
import type { ShopPage } from "@/lib/api-types";

/** 心意商城：上架中的心愿、按发布者筛选、自己的余额。 */
export function ShopPageView({
  data,
  seller = "",
}: {
  data: ShopPage;
  seller?: string;
}) {
  const sellerName = (role: string) =>
    role === "boy" ? "他发布的" : "她发布的";
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>WISH STORE</Kicker>
          <h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">
            心意商城
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            上架中的心愿有 {data.onSaleCount}{" "}
            件。把平时攒下的心意，换成一件件想一起做的事。
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card px-4 py-3 text-sm">
          我的心意：
          <strong className="font-serif text-2xl tabular-nums">
            {data.balance}
          </strong>
          <Link
            href="/shop/warehouse"
            prefetch={false}
            className="ml-3 text-pink-dark underline underline-offset-4"
          >
            心愿仓库和账单
          </Link>
        </div>
      </header>

      <nav
        aria-label="按发布者筛选"
        className="mt-6 flex flex-wrap items-center gap-2 text-sm"
      >
        {[
          { value: "", label: "全部" },
          { value: "boy", label: sellerName("boy") },
          { value: "girl", label: sellerName("girl") },
        ].map(({ value, label }) => (
          <Link
            key={value || "all"}
            href={value ? `/shop?seller=${value}` : "/shop"}
            prefetch={false}
            aria-current={seller === value ? "page" : undefined}
            className={`rounded-full border px-3 py-1.5 transition-colors hover:border-pink hover:text-pink-dark ${
              seller === value
                ? "border-pink bg-pink-softer text-accent-foreground"
                : "border-border"
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {data.items.length === 0 ? (
        <p className="mt-10 rounded-3xl border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
          <Store className="mx-auto mb-3 size-7 text-pink" aria-hidden="true" />
          这个筛选下暂时没有上架中的心愿。
        </p>
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map((item) => (
            <ShopItemCard key={item.id} item={item}>
              <BuyButton
                item={item}
                myRole={data.myRole}
                balance={data.balance}
              />
            </ShopItemCard>
          ))}
        </div>
      )}

      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        basePath="/shop"
        query={seller ? { seller } : {}}
        label="商城翻页"
      />
    </div>
  );
}
