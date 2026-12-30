import type { Metadata } from "next";
import { AdminAccountPageView } from "@/features/admin/account/admin-account-page";
import { getAdminAccount } from "@/lib/api";

export const metadata: Metadata = { title: "账号" };

/** 两个人的账号和当前账号的口令。 */
export default async function AdminAccountPage() {
  const data = await getAdminAccount();
  return <AdminAccountPageView data={data} />;
}
