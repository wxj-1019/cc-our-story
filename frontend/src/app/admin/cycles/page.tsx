import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CycleSettingsForm } from "@/features/admin/cycles/cycle-settings-form";
import { Kicker } from "@/components/ui/kicker";
import { getBootstrap, getCycleSettings } from "@/lib/api";

export const metadata: Metadata = { title: "花信如期设置" };

/** 花信如期的模型小结配置；API Key 只写不读。 */
export default async function AdminCyclesPage() {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();

  const data = await getCycleSettings();
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>CYCLE INSIGHT</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        花信如期
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        每次周期的小结由站内规则生成；配置了兼容 Responses
        协议的模型服务后，也可以由模型来写。
      </p>
      <CycleSettingsForm settings={data} />
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          保存配置和试写小结需要启用 JavaScript。
        </p>
      </noscript>
    </div>
  );
}
