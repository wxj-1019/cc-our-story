import { Coins, Store } from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button-link";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { StatPill } from "@/components/ui/stat-pill";
import { ShopItemCard } from "./shop-item-card";
import { BuyButton } from "./buy-button";
import { ShopFocus } from "./shop-focus";
import type { ShopPage } from "@/lib/api-types";

/** 心意商城：上架中的心愿、按发布者筛选、自己的余额。 */
export function ShopPageView({
  data,
  seller = "",
  focus,
}: {
  data: ShopPage;
  seller?: string;
  focus?: string;
}) {
  const sellerName = (role: string) =>
    role === "boy" ? "他发布的" : "她发布的";
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <ShopFocus focus={focus} />
      <PageHeader
        align="left"
        kicker="WISH STORE"
        title="心意商城"
        description={`上架中的心愿有 ${data.onSaleCount} 件。把平时攒下的心意，换成一件件想一起做的事。`}
        actions={
          <ButtonLink
            href="/shop/warehouse"
            variant="outline"
            className="rounded-full"
          >
            心愿仓库和账单
          </ButtonLink>
        }
      >
        <StatPill icon={Coins}>
          我的心意 <strong>{data.balance}</strong>
        </StatPill>
      </PageHeader>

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
            className={`inline-flex min-h-11 items-center rounded-full border px-4 transition-colors hover:border-pink hover:text-pink-dark ${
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
        <EmptyState
          icon={Store}
          title="暂时没有上架中的心愿"
          description="这个筛选下暂时没有上架中的心愿。"
        />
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
