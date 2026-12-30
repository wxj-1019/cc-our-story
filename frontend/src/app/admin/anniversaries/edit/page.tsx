import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnniversaryForm } from "@/features/admin/anniversaries/anniversary-form";
import { Kicker } from "@/components/ui/kicker";
import { ApiError, getAdminAnniversary } from "@/lib/api";
import { digitsParam } from "@/lib/route-params";
import type { AnniversaryEditData } from "@/lib/api-types";

export const metadata: Metadata = { title: "编辑纪念日" };

/** 写一个或改一个纪念日。 */
export default async function EditAnniversaryPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;
  const anniversaryId = id ? digitsParam(id) : null;
  if (id && (!anniversaryId || anniversaryId <= 0)) notFound();

  let item: AnniversaryEditData | null = null;
  if (anniversaryId) {
    try {
      item = await getAdminAnniversary(anniversaryId);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) notFound();
      throw error;
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>{item ? "EDIT DAY" : "NEW DAY"}</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        {item ? `编辑「${item.title}」` : "写一个日子"}
      </h1>
      <AnniversaryForm item={item} />
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          保存纪念日需要启用 JavaScript。
        </p>
      </noscript>
    </div>
  );
}
