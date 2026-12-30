import type { Metadata } from "next";
import { BackupPageView } from "@/features/admin/backup/backup-page";

export const metadata: Metadata = { title: "导出备份" };

/** 内容导出和完整备份。 */
export default function AdminBackupPage() {
  return <BackupPageView />;
}
