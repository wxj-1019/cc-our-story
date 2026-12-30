import type { Metadata } from "next";
import { AdminAnniversariesPageView } from "@/features/admin/anniversaries/admin-anniversaries-page";
import { getAdminAnniversaries } from "@/lib/api";
import { pageNumber } from "@/lib/pagination";

export const metadata: Metadata = { title: "纪念日管理" };

/** 后台的纪念日列表。 */
export default async function AdminAnniversariesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page } = await searchParams;
  const data = await getAdminAnniversaries(String(pageNumber(page)));
  return <AdminAnniversariesPageView data={data} />;
}
