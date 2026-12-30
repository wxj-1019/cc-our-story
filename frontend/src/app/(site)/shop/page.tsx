import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShopPageView } from "@/features/shop/shop-page";
import { getBootstrap, getShop } from "@/lib/api";
import { canonical } from "@/lib/seo";

export const metadata: Metadata = {
  title: "心意商城",
  ...canonical("/shop"),
};

/** 心意商城 `/shop`。个人模式的站点没有这个栏目；访客只能看公开的心愿。 */
export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ seller?: string; page?: string; focus?: string }>;
}) {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();

  const { seller, page, focus } = await searchParams;
  const query = new URLSearchParams();
  if (seller) query.set("seller", seller);
  if (page) query.set("page", page);
  if (focus) query.set("focus", focus);
  const data = await getShop(query.toString());
  return <ShopPageView data={data} seller={seller ?? ""} focus={focus} />;
}
