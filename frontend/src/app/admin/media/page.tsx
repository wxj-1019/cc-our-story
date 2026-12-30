import type { Metadata } from "next";
import { AdminMediaPageView } from "@/features/admin/media/admin-media-page";
import { getAdminMedia } from "@/lib/api";
import { pageNumber } from "@/lib/pagination";

export const metadata: Metadata = { title: "图片库" };

/** 后台的图片库。 */
export default async function AdminMediaPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page } = await searchParams;
  const data = await getAdminMedia(String(pageNumber(page)));
  return <AdminMediaPageView data={data} />;
}
