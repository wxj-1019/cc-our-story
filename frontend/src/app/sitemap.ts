import type { MetadataRoute } from "next";
import { getBootstrap } from "@/lib/api";
import { siteOrigin } from "@/lib/seo";

const PUBLIC_PATHS = [
  "/",
  "/moments",
  "/album",
  "/anniversaries",
  "/review",
  "/shop",
] as const;

/** 只列公开的固定栏目；动态记录通过站内链接继续发现，私密模式不输出任何地址。 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { site } = await getBootstrap();
  if (site.membersOnly) return [];

  return PUBLIC_PATHS.filter(
    (path) => !site.personalMode || path !== "/shop",
  ).map((path) => ({
    url: new URL(path, siteOrigin()).toString(),
    changeFrequency: path === "/" ? ("daily" as const) : ("weekly" as const),
    priority: path === "/" ? 1 : 0.6,
  }));
}
