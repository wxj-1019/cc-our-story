import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { WarehousePageView } from "@/features/shop/warehouse-page";
import { getBootstrap, getWarehouse } from "@/lib/api";
import { pageNumber } from "@/lib/pagination";

export const metadata: Metadata = {
  title: "心愿仓库",
  robots: { index: false, follow: false },
};

/** 心愿仓库 `/shop/warehouse`。只给登录的人。 */
export default async function WarehousePage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();
  if (!bootstrap.authenticated || !bootstrap.user) {
    redirect(`/login?returnUrl=${encodeURIComponent("/shop/warehouse")}`);
  }

  const { page } = await searchParams;
  const data = await getWarehouse(String(pageNumber(page)));
  return <WarehousePageView data={data} />;
}
