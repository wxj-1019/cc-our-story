import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/layout/admin-shell";
import { getBootstrap } from "@/lib/api";
import { safeReturnUrl } from "@/lib/return-url";

// 后台页面不进搜索引擎。
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * 所有后台页面的外壳。
 *
 * 后台只给登了录的成员：在取任何数据之前就把匿名访客送去登录，回来还停在原来那一页。
 * 这只是让人少看一次报错；真正的把关在后端——每个后台接口对没登录的请求都回 401。
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const bootstrap = await getBootstrap();

  if (!bootstrap.authenticated || !bootstrap.user) {
    // 当前地址由 proxy.ts 通过请求头传进来；仍然过一遍站内地址检查，不直接信任请求头。
    const current = safeReturnUrl(
      (await headers()).get("x-url") ?? "/admin",
      "/admin",
    );
    redirect(`/login?returnUrl=${encodeURIComponent(current)}`);
  }

  return (
    <AdminShell site={bootstrap.site} user={bootstrap.user}>
      {children}
    </AdminShell>
  );
}
