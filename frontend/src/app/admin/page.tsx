import type { Metadata } from "next";
import { AdminHomePage } from "@/features/admin/admin-home";
import { getAdminMoments, getBootstrap } from "@/lib/api";

export const metadata: Metadata = { title: "总览 · 后台" };

export default async function AdminHome() {
  // 引导数据布局已经取过一次，同一次渲染里这里不会再向后端要。
  const [bootstrap, moments] = await Promise.all([
    getBootstrap(),
    getAdminMoments(1),
  ]);

  return (
    <AdminHomePage personal={bootstrap.site.personalMode} moments={moments} />
  );
}
