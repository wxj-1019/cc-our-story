"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type {
  Ack,
  EmailTestData,
  NotificationPreferencesData,
} from "@/lib/api-types";
import { PushSubscriptionButton } from "./push-subscription-button";

const fieldClass =
  "mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink disabled:cursor-not-allowed disabled:opacity-60 md:text-sm";

const TOPICS = [
  ["moments", "新记录"],
  ["anniversaries", "纪念日"],
  ["shop", "心意商城"],
  ["missYou", "想念"],
  ["comments", "留言"],
  ["affinity", "心有灵犀"],
  ["cycle", "花信"],
] as const;

/** 当前账号的通知偏好；测试邮件使用表单里正在编辑的地址。 */
export function NotificationPreferencesForm({
  preferences,
  emailConfigured,
  publicKey,
}: {
  preferences: NotificationPreferencesData;
  emailConfigured: boolean;
  publicKey: string;
}) {
  const router = useRouter();
  const { hasEmailAddress, ...storedPreferences } = preferences;
  const [values, setValues] = useState({
    ...storedPreferences,
    // 邮箱只写不读：服务器只给 hasEmailAddress，不把原地址放进 RSC。
    emailAddress: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function set<K extends keyof typeof values>(
    key: K,
    value: (typeof values)[K],
  ) {
    setValues((old) => ({ ...old, [key]: value }));
    setErrors((old) => {
      const next = { ...old };
      delete next[key];
      return next;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors({});
    setFailure(null);
    try {
      await apiSend<Ack>("/api/v1/admin/notifications", values);
      toast.success("通知偏好已经保存。");
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError) {
        setErrors(cause.fields);
        setFailure(cause.message);
      } else {
        setFailure(GENERIC_ERROR_MESSAGE);
      }
    } finally {
      setPending(false);
    }
  }

  async function testEmail() {
    if (pending) return;
    setPending(true);
    try {
      // 和旧后台一致：测试邮件先用表单里的偏好保存，再发给当前账号填写的地址。
      await apiSend<Ack>("/api/v1/admin/notifications", values);
      const result = await apiSend<EmailTestData>(
        "/api/v1/admin/notifications/test-email",
        {
          address: values.emailAddress,
        },
      );
      if (result.sent) toast.success(result.message);
      else toast.error(result.message);
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError) setErrors(cause.fields);
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={save}
      className="mt-8 grid gap-6 rounded-3xl border border-border bg-card p-5 shadow-card-sm sm:p-6"
      data-js-only=""
      aria-busy={pending}
    >
      <section aria-labelledby="notification-channels">
        <h2 id="notification-channels" className="font-serif text-xl">
          接收方式
        </h2>
        <div className="mt-4 grid gap-3">
          <Toggle
            label="开启通知"
            checked={values.enabled}
            onChange={(value) => set("enabled", value)}
          />
          <Toggle
            label="浏览器推送"
            checked={values.webPushEnabled}
            onChange={(value) => set("webPushEnabled", value)}
          />
          <Toggle
            label="邮件通知"
            checked={values.emailEnabled}
            onChange={(value) => set("emailEnabled", value)}
            disabled={!emailConfigured}
          />
        </div>
        <PushSubscriptionButton
          publicKey={publicKey}
          onChanged={() => router.refresh()}
        />
      </section>

      <section aria-labelledby="notification-topics">
        <h2 id="notification-topics" className="font-serif text-xl">
          哪些事情要提醒
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {TOPICS.map(([key, label]) => (
            <Toggle
              key={key}
              label={label}
              checked={values[key]}
              onChange={(value) => set(key, value)}
            />
          ))}
        </div>
      </section>

      <section
        aria-labelledby="notification-email"
        className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end"
      >
        <div>
          <h2 id="notification-email" className="font-serif text-xl">
            邮件与时间
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <label className="text-sm font-medium">
              接收通知的邮箱
              <input
                type="email"
                value={values.emailAddress}
                disabled={!emailConfigured}
                aria-invalid={errors.emailAddress ? true : undefined}
                aria-describedby={
                  errors.emailAddress
                    ? "notification-email-error"
                    : "notification-email-hint"
                }
                onChange={(event) => set("emailAddress", event.target.value)}
                className={fieldClass}
                autoComplete="email"
              />
              <span
                id="notification-email-hint"
                className="mt-1 block text-xs font-normal text-muted-foreground"
              >
                {emailConfigured
                  ? hasEmailAddress
                    ? "已保存一个邮箱；留空表示不变。邮箱只写不读，不会回显到页面。"
                    : "只写不读，保存后也不会在页面上回显。"
                  : "站点还没配好邮件渠道；邮箱保持原样。"}
              </span>
              {errors.emailAddress && (
                <span
                  id="notification-email-error"
                  className="mt-1 block text-xs text-destructive"
                >
                  {errors.emailAddress}
                </span>
              )}
            </label>
            <label className="text-sm font-medium">
              每天提醒时间
              <input
                type="time"
                required
                value={values.remindAt}
                aria-invalid={errors.remindAt ? true : undefined}
                aria-describedby={
                  errors.remindAt ? "notification-remindAt-error" : undefined
                }
                onChange={(event) => set("remindAt", event.target.value)}
                className={fieldClass}
              />
              {errors.remindAt && (
                <span
                  id="notification-remindAt-error"
                  className="mt-1 block text-xs text-destructive"
                >
                  {errors.remindAt}
                </span>
              )}
            </label>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={
            !emailConfigured ||
            pending ||
            (!hasEmailAddress && !values.emailAddress.trim())
          }
          onClick={() => void testEmail()}
          className="rounded-full"
        >
          {pending ? "正在发送…" : "发一封测试邮件"}
        </Button>
      </section>

      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending} className="rounded-full px-5">
          {pending ? "正在保存…" : "保存通知偏好"}
        </Button>
      </div>
    </form>
  );
}

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 accent-pink-dark"
      />
      {label}
    </label>
  );
}
