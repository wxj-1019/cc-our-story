/**
 * 拼查询串：只留下有值的项，按给定的顺序排。
 *
 * 页面上拼链接和给后端拼地址共用，所以不依赖任何运行环境；
 * 取多出来的那一头是地址、一头是浏览器地址栏，用 URLSearchParams 转义两边都认。
 */
export function querystring(
  query: Record<string, string | number | undefined | null>,
): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(name, String(value));
    }
  }
  return params.toString();
}
