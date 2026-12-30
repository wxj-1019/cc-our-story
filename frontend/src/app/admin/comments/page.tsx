import type { Metadata } from "next";
import { AdminCommentsPageView } from "@/features/admin/comments/admin-comments-page";
import { getAdminComments } from "@/lib/api";
import { pageNumber } from "@/lib/pagination";

export const metadata: Metadata = { title: "留言管理" };

/** 后台留言列表。 */
export default async function AdminCommentsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page } = await searchParams;
  const data = await getAdminComments(String(pageNumber(page)));
  return <AdminCommentsPageView data={data} />;
}
