import type { MetadataRoute } from "next";
import { getBootstrap } from "@/lib/api";
import { siteOrigin } from "@/lib/seo";

/** 整站私密时也必须能读到 robots.txt，才能明确告诉搜索引擎不要抓。 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const { site } = await getBootstrap();
  if (site.membersOnly) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }

  const disallowed = [
    "/admin",
    "/api/",
    "/media/",
    "/uploads/",
    "/login",
    "/affinity",
    "/cycles",
    "/shop/warehouse",
    "/search",
  ];
  if (site.personalMode) disallowed.push("/shop");

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: disallowed,
    },
    sitemap: new URL("/sitemap.xml", siteOrigin()).toString(),
  };
}
