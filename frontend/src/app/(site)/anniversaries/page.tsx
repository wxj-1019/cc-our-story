import type { Metadata } from "next";
import { AnniversariesPageView } from "@/features/anniversaries/anniversaries-page";
import { anniversaryApiQuery } from "@/features/anniversaries/anniversary-query";
import { getAnniversaries, getBootstrap } from "@/lib/api";
import type { RawParams } from "@/lib/route-params";
import { canonical } from "@/lib/seo";

export const metadata: Metadata = {
  title: "纪念日",
  description: "一些日子经过以后，仍然值得被重新看见。",
  ...canonical("/anniversaries"),
};

type AnniversariesRouteProps = {
  // 月历看哪个月写在地址里（calendar / year / month）。
  searchParams: Promise<RawParams>;
};

export default async function AnniversariesRoute({
  searchParams,
}: AnniversariesRouteProps) {
  const [params, bootstrap] = await Promise.all([searchParams, getBootstrap()]);
  const data = await getAnniversaries(anniversaryApiQuery(params));

  return (
    <AnniversariesPageView
      data={data}
      authenticated={bootstrap.authenticated}
    />
  );
}
