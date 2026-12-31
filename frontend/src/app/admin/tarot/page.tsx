import type { Metadata } from "next";
import { Kicker } from "@/components/ui/kicker";
import { TarotSettingsForm } from "@/features/admin/tarot/tarot-settings-form";
import { getBootstrap, getTarotSettings } from "@/lib/api";

export const metadata: Metadata = { title: "塔罗占卜设置" };

/** 塔罗占卜的模型解读配置；个人模式和双人模式都能用。 */
export default async function AdminTarotPage() {
  // 个人模式也开放塔罗占卜，这里只确认登录成员能取到后台配置，不按模式拦截。
  await getBootstrap();

  const data = await getTarotSettings();
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>TAROT</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        塔罗占卜
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        每次占卜先给固定牌义；配置了兼容 Responses
        协议的模型服务后，可以让模型再写一段解读。
      </p>
      <TarotSettingsForm settings={data} />
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          保存配置和试写解读需要启用 JavaScript。
        </p>
      </noscript>
    </div>
  );
}
