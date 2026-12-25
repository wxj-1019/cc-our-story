import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import { SectionHeading } from "@/components/ui/section-heading";
import { ShopItemCard } from "./shop-item-card";
import { WarehouseAction } from "./warehouse-action";
import { dottedTime } from "@/lib/format";
import type { ShopCardData, WarehousePage } from "@/lib/api-types";

/** 心愿仓库：兑换到手的、要由自己履约的，以及心意账单。 */
export function WarehousePageView({ data }: { data: WarehousePage }) {
  const usable = data.holdings.filter(
    (item) => item.status === "redeemed",
  ).length;
  const waiting = data.promises.filter(
    (item) => item.status === "pendingConfirm",
  ).length;
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>MY WISHES</Kicker>
          <h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">
            心愿仓库
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            能用的 {usable} 件 · 等对方确认 {waiting} 件 · 当前心意{" "}
            {data.balance}
          </p>
        </div>
      </header>

      <section className="mt-8" aria-labelledby="warehouse-promises-title">
        <SectionHeading
          id="warehouse-promises-title"
          kicker="TO FULFILL"
          title="等我履约"
          note="对方发起了使用，等我点头才算完成"
        />
        {data.promises.length === 0 ? (
          <p className="mt-5 rounded-3xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
            现在没有等我确认的心愿。
          </p>
        ) : (
          <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {data.promises.map((item) => (
              <ShopItemCard key={item.id} item={item}>
                {item.status === "pendingConfirm" ? (
                  <>
                    <WarehouseAction
                      id={item.id}
                      action="confirm"
                      label="确认完成"
                    />
                    <WarehouseAction
                      id={item.id}
                      action="cancel"
                      label="还没做到"
                      variant="ghost"
                    />
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {item.statusName}
                  </span>
                )}
              </ShopItemCard>
            ))}
          </div>
        )}
      </section>

      <section className="mt-12" aria-labelledby="warehouse-holdings-title">
        <SectionHeading
          id="warehouse-holdings-title"
          kicker="MY WISHES"
          title="我兑换到的心愿"
          note="能用就趁早用掉"
        />
        {data.holdings.length === 0 ? (
          <p className="mt-5 rounded-3xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
            仓库还空着。去商城挑一件想一起做的事吧。
          </p>
        ) : (
          <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {data.holdings.map((item) => (
              <ShopItemCard key={item.id} item={item}>
                <HoldingAction item={item} />
              </ShopItemCard>
            ))}
          </div>
        )}
      </section>

      <section className="mt-12" aria-labelledby="warehouse-ledger-title">
        <SectionHeading
          id="warehouse-ledger-title"
          kicker="LEDGER"
          title="心意账单"
          note={`共 ${data.ledger.totalCount} 条`}
        />
        {data.ledger.items.length === 0 ? (
          <p className="mt-5 rounded-3xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
            还没有心意变动。
          </p>
        ) : (
          <ol className="mt-5 divide-y divide-border rounded-3xl border border-border bg-card">
            {data.ledger.items.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm sm:px-5"
              >
                <span
                  className={`w-14 shrink-0 tabular-nums ${entry.changeAmount >= 0 ? "text-pink-dark" : "text-muted-foreground"}`}
                >
                  {entry.changeAmount >= 0
                    ? `+${entry.changeAmount}`
                    : entry.changeAmount}
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="font-medium">{entry.reasonName}</strong>
                  {entry.note && (
                    <span className="ml-2 text-muted-foreground">
                      {entry.note}
                    </span>
                  )}
                </span>
                <time
                  className="text-xs text-muted-foreground"
                  dateTime={entry.createdAt}
                >
                  {dottedTime(entry.createdAt)}
                </time>
              </li>
            ))}
          </ol>
        )}
        <Pagination
          page={data.ledger.page}
          totalPages={data.ledger.totalPages}
          basePath="/shop/warehouse"
          label="心意账单翻页"
        />
      </section>
    </div>
  );
}

function HoldingAction({ item }: { item: ShopCardData }) {
  if (item.status === "redeemed") {
    return <WarehouseAction id={item.id} action="use" label="使用" />;
  }
  if (item.status === "pendingConfirm") {
    return (
      <>
        <span className="text-xs text-muted-foreground">
          已发起使用，等待对方确认
        </span>
        <WarehouseAction
          id={item.id}
          action="cancel"
          label="撤回"
          variant="ghost"
        />
      </>
    );
  }
  return (
    <span className="text-xs text-muted-foreground">{item.statusName}</span>
  );
}
