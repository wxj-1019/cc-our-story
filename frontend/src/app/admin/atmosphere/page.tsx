import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AtmospherePageView } from "@/features/admin/atmosphere/atmosphere-page";
import { getAtmosphere, getBootstrap } from "@/lib/api";

export const metadata: Metadata = { title: "氛围组" };

/** 氛围组总览：公用规矩、角色清单和试写。 */
export default async function AdminAtmospherePage() {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();

  const data = await getAtmosphere();
  return <AtmospherePageView data={data} />;
}
