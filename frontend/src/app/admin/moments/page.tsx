import type { Metadata } from "next";
import { AdminMomentsPageView } from "@/features/admin/moments/admin-moments-page";
import { getAdminMoments } from "@/lib/api";

export const metadata: Metadata = { title: "点点滴滴 · 后台" };

type AdminMomentsRouteProps = {
  searchParams: Promise<{ page?: string | string[] }>;
};

export default async function AdminMomentsRoute({
  searchParams,
}: AdminMomentsRouteProps) {
  const query = await searchParams;
  const raw = Array.isArray(query.page) ? query.page[0] : query.page;
  const requested = Number.parseInt(raw ?? "", 10);
  // 页码不对就当第 1 页；超出的页码后端会退到最后一页。
  const data = await getAdminMoments(
    Number.isFinite(requested) && requested > 0 ? requested : 1,
  );
  return <AdminMomentsPageView data={data} />;
}
