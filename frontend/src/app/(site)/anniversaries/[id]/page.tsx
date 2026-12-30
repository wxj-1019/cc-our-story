import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnniversaryDetailPageView } from "@/features/anniversaries/anniversary-detail-page";
import { ApiError, getAnniversary } from "@/lib/api";
import { canonical } from "@/lib/seo";

type AnniversaryRouteProps = { params: Promise<{ id: string }> };

// 编号只认一串数字，而且得大于 0：0 不是任何一条的编号，不用去问后端。
const parseId = (value: string) =>
  /^\d{1,9}$/.test(value) && Number(value) > 0 ? Number(value) : null;

export async function generateMetadata({
  params,
}: AnniversaryRouteProps): Promise<Metadata> {
  const id = parseId((await params).id);
  // 不存在的（含访客看不到的私密日子）留给页面去返回 404；标题这里取不到就先放一句占位。
  const data = id === null ? null : await getAnniversary(id).catch(() => null);
  return {
    title: data?.item.title ?? "这个日子不存在",
    description: data?.item.summary || undefined,
    ...(id === null ? {} : canonical(`/anniversaries/${id}`)),
  };
}

export default async function AnniversaryRoute({
  params,
}: AnniversaryRouteProps) {
  const id = parseId((await params).id);
  if (id === null) notFound();

  let data;
  try {
    data = await getAnniversary(id);
  } catch (error) {
    // 访客直接敲私密纪念日的地址也是 404，和不存在的那一视同仁。
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }

  return <AnniversaryDetailPageView data={data} />;
}
