import type { Metadata } from "next";
import { ReviewPageView } from "@/features/review/review-page";
import { getReview } from "@/lib/api";
import { canonical } from "@/lib/seo";

// 不带年份看最近一个有记录的年份。标题里的年份来自接口，和 generateMetadata 里那一次取数是同一份。
export async function generateMetadata(): Promise<Metadata> {
  const review = await getReview();
  return {
    title: `${review.year} 年度回顾`,
    description: `${review.year} 年记下了多少日子、哪种心情最多。`,
    ...canonical(`/review/${review.year}`),
  };
}

export default async function ReviewRoute() {
  const review = await getReview();
  return <ReviewPageView review={review} />;
}
