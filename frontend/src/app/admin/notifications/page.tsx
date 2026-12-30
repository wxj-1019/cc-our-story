import type { Metadata } from "next";
import { NotificationsPageView } from "@/features/admin/notifications/notifications-page";
import { getBootstrap, getNotifications } from "@/lib/api";

export const metadata: Metadata = { title: "通知设置" };

/** 当前账号的通知偏好与设备。 */
export default async function AdminNotificationsPage() {
  const [data, bootstrap] = await Promise.all([
    getNotifications(),
    getBootstrap(),
  ]);
  return (
    <NotificationsPageView data={data} personal={bootstrap.site.personalMode} />
  );
}
