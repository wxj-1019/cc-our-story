import { notFound } from "next/navigation";
import { MomentEditor } from "@/features/admin/moments/moment-editor";
import { ApiError, getAdminMoment } from "@/lib/api";

type EditMomentRouteProps = { params: Promise<{ id: string }> };

export default async function EditMomentRoute({
  params,
}: EditMomentRouteProps) {
  const { id } = await params;
  const momentId = Number.parseInt(id, 10);
  if (!Number.isFinite(momentId) || momentId <= 0) notFound();

  let moment;
  try {
    moment = await getAdminMoment(momentId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }

  return <MomentEditor moment={moment} />;
}
