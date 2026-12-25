import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CyclesPageView } from "@/features/cycles/cycles-page";
import { getBootstrap, getCycles } from "@/lib/api";
import { pageNumber } from "@/lib/pagination";

export const metadata: Metadata = {
  title: "花信如期",
  robots: { index: false, follow: false },
};

/** 花信如期 `/cycles`。个人模式没有这一页；没登录先去登录。 */
export default async function CyclesPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; month?: string; page?: string }>;
}) {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();
  if (!bootstrap.authenticated || !bootstrap.user) {
    redirect(`/login?returnUrl=${encodeURIComponent("/cycles")}`);
  }

  const { year, month, page } = await searchParams;
  const query = new URLSearchParams();
  if (year) query.set("year", year);
  if (month) query.set("month", month);
  const number = pageNumber(page);
  if (number > 1) query.set("page", String(number));
  const data = await getCycles(query.toString());
  return <CyclesPageView data={data} />;
}
