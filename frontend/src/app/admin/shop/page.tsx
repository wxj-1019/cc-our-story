import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminShopPageView } from "@/features/admin/shop/admin-shop-page";
import { getAdminShop, getBootstrap } from "@/lib/api";

export const metadata: Metadata = { title: "心意商城管理" };

/** 后台的心意商城：全部状态的心愿、预设和余额。 */
export default async function AdminShopPage({
  searchParams,
}: {
  searchParams: Promise<{ seller?: string; status?: string; page?: string }>;
}) {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();

  const { seller, status, page } = await searchParams;
  const query = new URLSearchParams();
  if (seller) query.set("seller", seller);
  if (status) query.set("status", status);
  if (page) query.set("page", page);
  const data = await getAdminShop(query.toString());
  return (
    <AdminShopPageView data={data} myRole={bootstrap.user?.role ?? "guest"} />
  );
}
