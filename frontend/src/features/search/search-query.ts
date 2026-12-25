import { pageNumber } from "@/lib/pagination";
import { querystring } from "@/lib/querystring";
import { textParam, type RawParams } from "@/lib/route-params";

/** 搜索框最多输入多少个字符（和输入框上的 maxLength 一致）；地址里带来的也按这个截。 */
export const QUERY_LIMIT = 100;

/** 地址里的关键词：首尾空白去掉，超过上限的截掉；没给就是空串。 */
export function searchQueryOf(params: RawParams): string {
  return textParam(params.q, QUERY_LIMIT) ?? "";
}

/** 地址参数 → 给搜索接口的查询串：关键词在前，页码在后。 */
export function searchApiQuery(params: RawParams): string {
  const page = pageNumber(params.page);
  return querystring({
    q: searchQueryOf(params),
    page: page > 1 ? page : undefined,
  });
}
