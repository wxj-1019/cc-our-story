import { MomentsPageView } from "@/features/moments/moments-page";
import { getBootstrap, getMoments } from "@/lib/api";
import { pageNumber } from "@/lib/pagination";
import { canonical } from "@/lib/seo";

export const metadata = {
  title: "点点滴滴",
  description: "日子没有大小，和你有关的每一刻都值得收藏。",
  ...canonical("/moments"),
};

type MomentsRouteProps = {
  searchParams: Promise<{ page?: string | string[] }>;
};

export default async function MomentsRoute({
  searchParams,
}: MomentsRouteProps) {
  const [{ page }, bootstrap] = await Promise.all([
    searchParams,
    getBootstrap(),
  ]);
  const data = await getMoments(pageNumber(page));

  return (
    <MomentsPageView
      data={data}
      // 以后端认下的页码为准：超出范围的页码后端会原样带回，页面据此提示「翻得太远了」。
      page={data.page}
      authenticated={bootstrap.authenticated}
    />
  );
}
