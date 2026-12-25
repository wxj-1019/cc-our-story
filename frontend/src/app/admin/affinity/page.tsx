import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminAffinityPageView } from "@/features/admin/affinity/admin-affinity-page";
import { getAdminAffinity, getBootstrap } from "@/lib/api";

export const metadata: Metadata = { title: "心有灵犀题目" };

/** 后台的心有灵犀：两个分页各走各的参数，互不干扰。 */
export default async function AdminAffinityPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; answeredPage?: string }>;
}) {
  const bootstrap = await getBootstrap();
  // 个人模式的站点没有这个栏目，直接地址也当作没有这一页
  if (bootstrap.site.personalMode) notFound();

  const { page, answeredPage } = await searchParams;
  const query = new URLSearchParams();
  if (page) query.set("page", page);
  if (answeredPage) query.set("answeredPage", answeredPage);
  const data = await getAdminAffinity(query.toString());
  return <AdminAffinityPageView data={data} />;
}
