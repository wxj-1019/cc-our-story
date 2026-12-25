import type { Metadata } from "next";
import { MomentEditor } from "@/features/admin/moments/moment-editor";

export const metadata: Metadata = { title: "写一篇 · 后台" };

export default function NewMomentRoute() {
  return <MomentEditor moment={null} />;
}
