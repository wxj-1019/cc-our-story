import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ReviewPageView } from "@/features/review/review-page";
import { ApiError, getReview } from "@/lib/api";
import { canonical } from "@/lib/seo";

type ReviewYearRouteProps = { params: Promise<{ year: string }> };

// 地址里的年份只认四位数字；其余的（不是数字、还没到来）后端回 404，这里回到 /review 看最近的一年。
function parseYear(value: string): number | null {
  return /^\d{4}$/.test(value) ? Number(value) : null;
}

export async function generateMetadata({
  params,
}: ReviewYearRouteProps): Promise<Metadata> {
  const year = parseYear((await params).year);
  // 不认的年份留给页面去跳转；标题这里取不到就先放一句占位。
  const review = year === null ? null : await getReview(year).catch(() => null);
  return {
    title: review ? `${review.year} 年度回顾` : "年度回顾",
    description: review
      ? `${review.year} 年记下了多少日子、哪种心情最多。`
      : "按年份回看记下的日子。",
    ...canonical(year === null ? "/review" : `/review/${year}`),
  };
}

export default async function ReviewYearRoute({
  params,
}: ReviewYearRouteProps) {
  const year = parseYear((await params).year);
  if (year === null) redirect("/review");

  let review;
  try {
    review = await getReview(year);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) redirect("/review");
    throw error;
  }

  return <ReviewPageView review={review} />;
}
