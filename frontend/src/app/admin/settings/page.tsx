import type { Metadata } from "next";
import { Kicker } from "@/components/ui/kicker";
import { SettingsForm } from "@/features/admin/settings/settings-form";
import { WeatherSettingsForm } from "@/features/admin/weather/weather-settings-form";
import { getAdminSettings, getWeatherSettings } from "@/lib/api";

export const metadata: Metadata = { title: "站点设置" };

/** 站点内容、附件存储、邮件通知和心意规则；密钥只写不读。 */
export default async function AdminSettingsPage() {
  const [settings, weather] = await Promise.all([
    getAdminSettings(),
    getWeatherSettings(),
  ]);
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>SETTINGS</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        站点设置
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        管理站点内容、隐私、附件存储和邮件通知。OSS Secret、SMTP
        用户名、密码与发送邮箱只写不读，留空就会保留现有值。
      </p>
      <SettingsForm settings={settings} />
      <WeatherSettingsForm
        settings={weather}
        personalMode={settings.personalMode ?? false}
      />
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          修改并保存站点设置需要启用 JavaScript。
        </p>
      </noscript>
    </div>
  );
}
