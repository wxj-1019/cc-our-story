import type { Metadata } from "next";
import { albumApiQuery } from "@/features/album/album-query";
import { AlbumPageView } from "@/features/album/album-page";
import { getAlbum, getBootstrap } from "@/lib/api";
import { canonical } from "@/lib/seo";

export const metadata: Metadata = {
  title: "照片墙",
  description: "点点滴滴和纪念日里的每一张照片，按记下的日子排在一面墙上。",
  ...canonical("/album"),
};

type AlbumRouteProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AlbumRoute({ searchParams }: AlbumRouteProps) {
  const [params, bootstrap] = await Promise.all([searchParams, getBootstrap()]);
  // 筛选条件以接口认下来的为准：它会把选中的值原样带回，页面上据此显示下拉选中的是哪一项。
  const data = await getAlbum(albumApiQuery(params));

  return <AlbumPageView data={data} authenticated={bootstrap.authenticated} />;
}
