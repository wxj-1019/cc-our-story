import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  findComment,
  replyIdOf,
} from "@/features/moments/comments/comment-tree";
import { MomentDetailPageView } from "@/features/moments/moment-detail-page";
import type { MomentDetailResponse } from "@/lib/api-types";
import { ApiError, getBootstrap, getComments, getMoment } from "@/lib/api";
import { canonical } from "@/lib/seo";
import { albumReturnUrl } from "@/lib/return-url";

type MomentRouteProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    replyTo?: string | string[];
    from?: string | string[];
  }>;
};

export async function generateMetadata({
  params,
}: MomentRouteProps): Promise<Metadata> {
  const { slug } = await params;
  // 不存在的记录（含草稿）留给页面去返回 404；标题这里取不到就先放一句占位，别让整页变成 500。
  const data = await getMoment(slug).catch(() => null);
  return {
    title: data?.detail.title ?? "记录不存在",
    ...canonical(`/moments/${encodeURIComponent(slug)}`),
    ...(data?.detail.isLocked
      ? { robots: { index: false, follow: true } }
      : {}),
  };
}

export default async function MomentRoute({
  params,
  searchParams,
}: MomentRouteProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  let data: MomentDetailResponse;
  try {
    data = await getMoment(slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }

  // 引导数据根布局已经取过一次，同一次渲染里这里不会再向后端要。
  const [comments, bootstrap] = await Promise.all([
    // 留言取不回来不该让整篇打不开：给 null，页面上说明一句。
    getComments(slug).catch(() => null),
    getBootstrap(),
  ]);
  const wanted = replyIdOf(query);
  const returnTo = albumReturnUrl(query.from);

  return (
    <MomentDetailPageView
      data={data}
      returnTo={returnTo}
      // 上锁又没解开时后端不给留言，页面上那一块整段不画。
      comments={data.detail.isLocked ? undefined : comments}
      member={
        bootstrap.user ? { displayName: bootstrap.user.displayName } : null
      }
      replyTo={
        wanted === null ? null : findComment(comments?.items ?? [], wanted)
      }
    />
  );
}
