import { headers } from "next/headers";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { SiteShell } from "@/components/layout/site-shell";
import { getBootstrap } from "@/lib/api";
import { safeReturnUrl } from "@/lib/return-url";

export default async function SiteLayout({
  children,
}: {
  children: ReactNode;
}) {
  const bootstrap = await getBootstrap();

  // 整站仅成员可见时，后端会对接口返回 401；这里在渲染之前就把匿名访客送去登录，回来还停在这一页。
  if (bootstrap.site.membersOnly && !bootstrap.authenticated) {
    // 当前地址由 proxy.ts 通过请求头传进来；仍然过一遍站内地址检查，不直接信任请求头。
    const current = safeReturnUrl((await headers()).get("x-url") ?? "/", "/");
    redirect(`/login?returnUrl=${encodeURIComponent(current)}`);
  }

  return <SiteShell year={bootstrap.today.slice(0, 4)}>{children}</SiteShell>;
}
