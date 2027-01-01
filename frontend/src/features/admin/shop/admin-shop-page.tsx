import Link from "next/link";
import { ButtonLink } from "@/components/ui/button-link";
import { Kicker } from "@/components/ui/kicker";
import { Pagination } from "@/components/ui/pagination";
import { SectionHeading } from "@/components/ui/section-heading";
import { ShopItemCard } from "@/features/shop/shop-item-card";
import { cardAction } from "./card-action";
import { PresetForm } from "./preset-form";
import { PresetButtons } from "./preset-buttons";
import type { AdminShopPage } from "@/lib/api-types";

/** 后台的心意商城：全部状态的心愿、预设和两个人的余额。 */
export function AdminShopPageView({
  data,
  myRole,
}: {
  data: AdminShopPage;
  myRole: string;
}) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>WISH ADMIN</Kicker>
          <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
            心意商城
          </h1>
          <p className="mt-2 text-sm text-foreground/80">
            一共 {data.totalCount}{" "}
            件心愿。发布之后不能改也不能删，只能等它走完。
          </p>
        </div>
        <ButtonLink href="/admin/shop/publish" className="rounded-full px-5">
          发布心愿
        </ButtonLink>
      </header>

      <div className="mt-5 flex flex-wrap gap-3 text-sm">
        {data.balances.map((balance) => (
          <span
            key={balance.role}
            className="rounded-2xl border border-border bg-card px-4 py-2"
          >
            {balance.name}：{balance.balance} 心意
            <span className="ml-2 text-xs text-foreground/80">
              累计 {balance.earned} / 已花 {balance.spent}
            </span>
          </span>
        ))}
      </div>

      <div className="mt-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {data.items.map((item) => {
          const action = cardAction(item, myRole);
          return (
            <ShopItemCard key={item.id} item={item}>
              {action.url ? (
                <Link
                  href={action.url}
                  prefetch={false}
                  // 负外边距抵消内边距：视觉位置不变，点击范围从 20px 高扩到 28px。
                  className="-my-1 inline-block py-1 text-sm text-pink-dark underline underline-offset-4"
                >
                  {action.hint}
                </Link>
              ) : (
                <span className="text-xs text-foreground/80" title={action.tip}>
                  {action.hint}
                </span>
              )}
            </ShopItemCard>
          );
        })}
      </div>
      {data.items.length === 0 && (
        <p className="mt-8 rounded-3xl border border-dashed border-border px-6 py-12 text-center text-sm text-foreground/80">
          还没有心愿。
        </p>
      )}

      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        basePath="/admin/shop"
        label="心愿翻页"
      />

      <section className="mt-12" aria-labelledby="shop-presets-title">
        <SectionHeading
          id="shop-presets-title"
          kicker="PRESETS"
          title="心愿预设"
          note="发布时可以直接带出来，改预设不影响已经发出去的心愿"
        />
        <PresetForm />
        {data.presets.length > 0 && (
          <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.presets.map((preset) => (
              <li
                key={preset.id}
                className="rounded-2xl border border-border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className="min-w-0 font-medium">
                    {preset.title}
                  </strong>
                  <span className="shrink-0 text-xs text-foreground/80">
                    {preset.isActive ? "启用中" : "已停用"}
                  </span>
                </div>
                {preset.description && (
                  <p className="mt-1 text-xs leading-relaxed text-foreground/80">
                    {preset.description}
                  </p>
                )}
                <PresetButtons preset={preset} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
