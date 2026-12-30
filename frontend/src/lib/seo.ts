import type { Metadata } from "next";

/** 公开页面的规范地址。筛选、分页和留言回复参数不写进 canonical。 */
export function canonical(path: string): Metadata {
  return { alternates: { canonical: path } };
}

/** 元数据里的绝对地址只认部署时显式给的站点源，测试沙箱会设成自己的地址。 */
export function siteOrigin(): string {
  return process.env.NEXT_PUBLIC_SITE_ORIGIN ?? "http://localhost:3000";
}
