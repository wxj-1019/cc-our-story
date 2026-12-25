import type { Metadata } from "next";
import { SearchPageView } from "@/features/search/search-page";
import { searchApiQuery, searchQueryOf } from "@/features/search/search-query";
import { getSearch } from "@/lib/api";
import type { RawParams } from "@/lib/route-params";

type SearchRouteProps = { searchParams: Promise<RawParams> };

// 搜索结果页不进搜索引擎：每个关键词一页，内容还跟着访问者能看到的东西变。
export async function generateMetadata({
  searchParams,
}: SearchRouteProps): Promise<Metadata> {
  const query = searchQueryOf(await searchParams);
  return {
    title: query ? `「${query}」的搜索结果` : "搜索",
    description: query
      ? `和「${query}」有关的记录。`
      : "在点点滴滴和纪念日里找一段回忆。",
    robots: { index: false, follow: true },
  };
}

export default async function SearchRoute({ searchParams }: SearchRouteProps) {
  const params = await searchParams;
  // 以接口认下来的关键词为准（它也照 100 个字符截），页面和翻页链接里带的都是这一个。
  const data = await getSearch(searchApiQuery(params));

  return <SearchPageView data={data} />;
}
