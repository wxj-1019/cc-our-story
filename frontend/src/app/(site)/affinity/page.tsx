import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AffinityPageView } from "@/features/affinity/affinity-page";
import { getAffinity, getBootstrap } from "@/lib/api";
import { pageNumber } from "@/lib/pagination";

export const metadata: Metadata = {
  title: "心有灵犀",
  // 只有登录的两个人能看到的内容，不进搜索引擎
  robots: { index: false, follow: false },
};

/**
 * 心有灵犀 `/affinity`。
 * 个人模式的站点没有这个栏目；没登录的访客先去登录，回来还停在这一页。
 */
export default async function AffinityPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();
  if (!bootstrap.authenticated || !bootstrap.user) {
    redirect(`/login?returnUrl=${encodeURIComponent("/affinity")}`);
  }

  const { page } = await searchParams;
  const data = await getAffinity(String(pageNumber(page)));
  return <AffinityPageView data={data} />;
}
