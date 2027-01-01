import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShopPublishForm } from "@/features/admin/shop/shop-publish-form";
import { Kicker } from "@/components/ui/kicker";
import { getAdminShop, getBootstrap } from "@/lib/api";

export const metadata: Metadata = { title: "发布心愿" };

/** 发布一件心愿；可以选还在启用的预设。 */
export default async function PublishShopItemPage() {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();

  const data = await getAdminShop("");
  const presets = data.presets.filter((preset) => preset.isActive);
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>NEW WISH</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        发布心愿
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        把一件想一起做的事写清楚：多少心意、多久有效、怎么核销。
      </p>
      <ShopPublishForm presets={presets} />
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          发布心愿需要启用 JavaScript。
        </p>
      </noscript>
    </div>
  );
}
