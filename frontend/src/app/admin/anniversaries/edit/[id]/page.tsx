import EditAnniversaryPage, { metadata } from "../page";

export { metadata };

/** 兼容旧 Razor 的 /admin/anniversaries/edit/{id} 地址，复用同一份页面逻辑。 */
export default async function LegacyAnniversaryEditRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return EditAnniversaryPage({ searchParams: Promise.resolve({ id }) });
}
