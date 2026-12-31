import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TarotPageView } from "@/features/tarot/tarot-page";
import { getBootstrap, getTarot } from "@/lib/api";
import { pageNumber } from "@/lib/pagination";

export const metadata: Metadata = {
  title: "塔罗占卜",
  robots: { index: false, follow: false },
};

/** 塔罗占卜 `/tarot`：两个人的页面，个人模式也保留；没登录先去登录。 */
export default async function TarotPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const bootstrap = await getBootstrap();
  if (!bootstrap.authenticated || !bootstrap.user) {
    redirect(`/login?returnUrl=${encodeURIComponent("/tarot")}`);
  }

  const { page } = await searchParams;
  const data = await getTarot(pageNumber(page));
  return <TarotPageView data={data} />;
}
