import { Kicker } from "@/components/ui/kicker";
import type { NotificationsPage } from "@/lib/api-types";
import { NotificationPreferencesForm } from "./preferences-form";
import { DeviceList } from "./device-list";
import { DirectMessageForm } from "./direct-message-form";

/** 通知总览：自己的接收偏好、设备，以及对方是否已经能收到通知。 */
export function NotificationsPageView({
  data,
  personal,
}: {
  data: NotificationsPage;
  personal: boolean;
}) {
  const partner = data.partner;
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>NOTIFICATIONS</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        通知
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        新记录、纪念日和留言都可以提醒你。浏览器推送要在这台设备上单独开启；邮箱只用于接收通知，不会展示给访客。
      </p>

      {!personal && (
        <section
          aria-labelledby="partner-readiness"
          className="mt-8 rounded-3xl border border-border bg-surface-soft p-5"
        >
          <h2 id="partner-readiness" className="font-serif text-xl">
            对方能收到吗
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {!partner.enabled
              ? "对方还没有开启通知。"
              : [
                  partner.webPushEnabled && partner.devices > 0
                    ? `浏览器推送已开启，共 ${partner.devices} 台设备`
                    : null,
                  partner.emailEnabled && partner.emailAddressConfigured
                    ? "邮件通知已开启"
                    : null,
                ]
                  .filter(Boolean)
                  .join("；") || "通知总开关已开启，但还没有可用的接收渠道。"}
          </p>
        </section>
      )}

      <NotificationPreferencesForm
        preferences={data.preferences}
        emailConfigured={data.emailConfigured}
        publicKey={data.publicKey}
      />
      <DeviceList devices={data.devices} />
      {!personal && <DirectMessageForm />}
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          保存通知偏好、开启推送和发送测试邮件需要启用 JavaScript。
        </p>
      </noscript>
    </div>
  );
}
