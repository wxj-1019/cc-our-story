import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MemberForm } from "@/features/admin/atmosphere/member-form";
import { Kicker } from "@/components/ui/kicker";
import { getAtmosphere, getBootstrap } from "@/lib/api";

export const metadata: Metadata = { title: "编辑氛围组角色" };

/** 添加或修改一个氛围组角色；改已有的从清单里带过来。 */
export default async function AtmosphereEditPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();

  const { id } = await searchParams;
  const data = await getAtmosphere();
  const member = id
    ? (data.members.find((item) => item.id === id) ?? null)
    : null;
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>{member ? "EDIT MEMBER" : "NEW MEMBER"}</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        {member ? `编辑「${member.name}」` : "添加角色"}
      </h1>
      <MemberForm member={member} />
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          保存角色需要启用 JavaScript。
        </p>
      </noscript>
    </div>
  );
}
