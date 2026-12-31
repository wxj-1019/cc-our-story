import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { TarotReadingPageView } from "@/features/tarot/tarot-reading-page";
import { ApiError, getBootstrap, getTarotReading } from "@/lib/api";

type TarotReadingRouteProps = { params: Promise<{ id: string }> };

// 编号只认一串数字，而且得大于 0：0 不是任何一次占卜的编号，不用去问后端。
const parseId = (value: string) =>
  /^\d{1,12}$/.test(value) && Number(value) > 0 ? Number(value) : null;

export const metadata: Metadata = {
  title: "一次占卜",
  robots: { index: false, follow: false },
};

/** 一次占卜的详情 `/tarot/readings/[id]`：从塔罗页的记录里点进来，另一人也能看。 */
export default async function TarotReadingRoute({
  params,
}: TarotReadingRouteProps) {
  const bootstrap = await getBootstrap();
  if (!bootstrap.authenticated || !bootstrap.user) {
    redirect(`/login?returnUrl=${encodeURIComponent("/tarot")}`);
  }

  const id = parseId((await params).id);
  if (id === null) notFound();

  let data;
  try {
    data = await getTarotReading(id);
  } catch (error) {
    // 不存在的、个人模式下别人的占卜，后端都回 404：一视同仁。
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }

  return (
    <TarotReadingPageView reading={data.reading} aiEnabled={data.aiEnabled} />
  );
}
