"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { useId } from "react";
import { useForm, useWatch, type UseFormRegister } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { UnsavedGuard } from "@/features/admin/unsaved-guard";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, AdminSettingsData } from "@/lib/api-types";
import { settingsSchema, type SettingsValues } from "./settings-schema";

const fieldClass =
  "mt-2 w-full rounded-2xl border border-border bg-background px-4 py-3 text-base leading-relaxed outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink disabled:cursor-not-allowed disabled:opacity-60 md:text-sm";
const sectionClass =
  "rounded-3xl border border-border bg-card p-5 shadow-card-sm sm:p-6";

type FieldIds = {
  hintId?: string;
  errorId?: string;
  describedBy?: string;
};

type Register = UseFormRegister<SettingsValues>;
type NumberName = {
  [Key in keyof SettingsValues]: SettingsValues[Key] extends number
    ? Key
    : never;
}[keyof SettingsValues];

/** 站点设置完整表单。密钥只写不读；保存成功后以当前值重新建立表单的干净基线。 */
export function SettingsForm({ settings }: { settings: AdminSettingsData }) {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const [hasOssSecret, setHasOssSecret] = useState(
    settings.hasOssAccessKeySecret ?? false,
  );
  const [hasEmailUsername, setHasEmailUsername] = useState(
    settings.hasEmailUsername ?? false,
  );
  const [hasEmailPassword, setHasEmailPassword] = useState(
    settings.hasEmailPassword ?? false,
  );
  const [hasEmailSenderEmail, setHasEmailSenderEmail] = useState(
    settings.hasEmailSenderEmail ?? false,
  );
  const resolver = useMemo(
    () =>
      zodResolver(
        settingsSchema(hasEmailPassword, hasEmailSenderEmail, hasEmailUsername),
      ),
    [hasEmailPassword, hasEmailSenderEmail, hasEmailUsername],
  );
  const {
    register,
    handleSubmit,
    control,
    reset,
    setError,
    setFocus,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<SettingsValues>({
    resolver,
    defaultValues: formDefaults(settings),
    shouldUnregister: false,
  });
  const storageDriver = useWatch({ control, name: "storageDriver" });
  const emailEnabled = useWatch({ control, name: "emailEnabled" });

  async function submit(values: SettingsValues) {
    setFailure(null);
    try {
      await apiSend<Ack>("/api/v1/admin/settings", values);
      setHasOssSecret(
        hasOssSecret || Boolean(values.ossAccessKeySecret.trim()),
      );
      setHasEmailUsername(
        hasEmailUsername || Boolean(values.emailUsername.trim()),
      );
      setHasEmailPassword(
        hasEmailPassword || Boolean(values.emailPassword.trim()),
      );
      setHasEmailSenderEmail(
        hasEmailSenderEmail || Boolean(values.emailSenderEmail.trim()),
      );
      reset({
        ...values,
        ossAccessKeySecret: "",
        emailUsername: "",
        emailPassword: "",
        emailSenderEmail: "",
      });
      toast.success("设置已经保存。");
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError) {
        for (const [field, message] of Object.entries(cause.fields)) {
          if (field in values) {
            setError(field as keyof SettingsValues, {
              type: "server",
              message,
            });
          }
        }
        const firstInvalid = Object.keys(values).find(
          (field) => cause.fields[field],
        );
        if (firstInvalid) {
          setError(firstInvalid as keyof SettingsValues, {
            type: "server",
            message: cause.fields[firstInvalid],
          });
          setFocus(firstInvalid as keyof SettingsValues);
        }
        setFailure(cause.message);
      } else {
        setFailure(GENERIC_ERROR_MESSAGE);
      }
    }
  }

  return (
    <UnsavedGuard dirty={isDirty}>
      <form
        aria-label="站点设置"
        onSubmit={handleSubmit(submit)}
        className="settings-form mt-8 grid gap-6"
        data-js-only=""
        noValidate
      >
        {failure && (
          <div
            role="alert"
            tabIndex={-1}
            className="rounded-2xl bg-destructive/10 p-4 text-sm text-destructive"
          >
            {failure}
          </div>
        )}
        <section aria-labelledby="settings-site" className={sectionClass}>
          <h2 id="settings-site" className="font-serif text-xl">
            站点
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            站点名称、默认外观和回忆列表的基础展示方式。
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <TextField
              label="站点名称"
              name="siteTitle"
              register={register}
              error={errors.siteTitle?.message}
            />
            <TextField
              label="站点描述"
              name="siteDescription"
              register={register}
              error={errors.siteDescription?.message}
            />
            <SelectField
              label="默认配色"
              name="colorMode"
              register={register}
              error={errors.colorMode?.message}
              options={[
                ["auto", "跟随系统"],
                ["light", "始终浅色"],
                ["dark", "始终深色"],
              ]}
            />
            <NumberField
              label="点点滴滴每页条数"
              name="momentsPageSize"
              register={register}
              error={errors.momentsPageSize?.message}
              min={1}
              max={100}
            />
            <TextField
              label="站点时区"
              name="timeZone"
              register={register}
              error={errors.timeZone?.message}
              placeholder="Asia/Shanghai"
              hint="使用 IANA 时区名称；留空时恢复 Asia/Shanghai。"
            />
          </div>
        </section>

        <section aria-labelledby="settings-couple" className={sectionClass}>
          <h2 id="settings-couple" className="font-serif text-xl">
            两个人
          </h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <TextField
              label="男主名字"
              name="boyName"
              register={register}
              error={errors.boyName?.message}
            />
            <TextField
              label="女主名字"
              name="girlName"
              register={register}
              error={errors.girlName?.message}
            />
            <TextField
              label="男主头像地址"
              name="boyAvatar"
              register={register}
              error={errors.boyAvatar?.message}
            />
            <TextField
              label="女主头像地址"
              name="girlAvatar"
              register={register}
              error={errors.girlAvatar?.message}
            />
            <TextField
              label="男主个性短句"
              name="boySentence"
              register={register}
              error={errors.boySentence?.message}
            />
            <TextField
              label="女主个性短句"
              name="girlSentence"
              register={register}
              error={errors.girlSentence?.message}
            />
            <TextField
              label="在一起的时间"
              name="loveStartedAt"
              register={register}
              error={errors.loveStartedAt?.message}
              type="datetime-local"
            />
            <NumberField
              label="每天最多记多少次心动"
              name="heartbeatDailyLimit"
              register={register}
              error={errors.heartbeatDailyLimit?.message}
              min={1}
              max={9999}
            />
          </div>
        </section>

        <section aria-labelledby="settings-home" className={sectionClass}>
          <h2 id="settings-home" className="font-serif text-xl">
            首页文案
          </h2>
          <div className="mt-5 grid gap-4">
            <TextAreaField
              label="首页介绍"
              name="homeSentence"
              register={register}
              error={errors.homeSentence?.message}
              rows={2}
            />
            <TextAreaField
              label="今日恋爱小记"
              name="dailyNote"
              register={register}
              error={errors.dailyNote?.message}
              rows={3}
              hint="换行会原样保留；首尾的空行会自动去掉。"
            />
            <TextAreaField
              label="随机情话"
              name="loveLetters"
              register={register}
              error={errors.loveLetters?.message}
              rows={7}
              hint="一行一句；全部留空时恢复默认情话。"
            />
          </div>
        </section>

        <section aria-labelledby="settings-privacy" className={sectionClass}>
          <h2 id="settings-privacy" className="font-serif text-xl">
            隐私与留言
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Toggle
              label="整站仅情侣可见"
              name="membersOnly"
              register={register}
              error={errors.membersOnly?.message}
            />
            <Toggle
              label="个人记录模式"
              name="personalMode"
              register={register}
              error={errors.personalMode?.message}
              hint="隐藏情侣互动入口，已有内容不会删除。"
            />
            <Toggle
              label="留言必须填写邮箱"
              name="commentsRequireMail"
              register={register}
              error={errors.commentsRequireMail?.message}
            />
            <Toggle
              label="允许游客发表评论"
              name="allowGuestComments"
              register={register}
              error={errors.allowGuestComments?.message}
            />
          </div>
        </section>

        <section aria-labelledby="settings-storage" className={sectionClass}>
          <h2 id="settings-storage" className="font-serif text-xl">
            附件存储
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {storageDriver === "local"
              ? "强制使用本地目录；已填写的 OSS 参数会保留，但不参与上传。"
              : storageDriver === "aliyunOss"
                ? "选择阿里云 OSS 后，请填齐 Region、Bucket、AccessKey ID、Secret 和对外访问域名；配置不完整时实际仍使用本地目录。"
                : "自动选择：OSS 配置完整时自动使用 OSS，否则使用本地目录。"}
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <SelectField
              label="存储策略"
              name="storageDriver"
              register={register}
              error={errors.storageDriver?.message}
              options={[
                ["", "自动"],
                ["local", "本地目录"],
                ["aliyunOss", "阿里云 OSS"],
              ]}
            />
            <TextField
              label="OSS Region"
              name="ossRegion"
              register={register}
              error={errors.ossRegion?.message}
              placeholder="cn-beijing"
            />
            <TextField
              label="OSS Bucket"
              name="ossBucket"
              register={register}
              error={errors.ossBucket?.message}
            />
            <TextField
              label="OSS AccessKey ID"
              name="ossAccessKeyId"
              register={register}
              error={errors.ossAccessKeyId?.message}
              autoComplete="off"
            />
            <TextField
              label="OSS AccessKey Secret"
              name="ossAccessKeySecret"
              register={register}
              error={errors.ossAccessKeySecret?.message}
              type="password"
              autoComplete="new-password"
              placeholder="留空以保留现有 Secret"
              hint={
                hasOssSecret
                  ? "已保存一份；留空表示不变"
                  : "尚未保存；只写不读，保存后不再回显"
              }
            />
            <TextField
              label="OSS 对外访问域名"
              name="ossPublicBaseUrl"
              register={register}
              error={errors.ossPublicBaseUrl?.message}
              type="url"
              placeholder="https://img.example.com"
            />
            <TextField
              label="OSS 自定义 API Endpoint"
              name="ossApiEndpoint"
              register={register}
              error={errors.ossApiEndpoint?.message}
              type="url"
              placeholder="留空时根据 Region 自动生成"
            />
          </div>
        </section>

        <section aria-labelledby="settings-email" className={sectionClass}>
          <h2 id="settings-email" className="font-serif text-xl">
            邮件通知
          </h2>
          <div className="mt-4">
            <Toggle
              label="启用站点邮件通知服务"
              name="emailEnabled"
              register={register}
              error={errors.emailEnabled?.message}
            />
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {emailEnabled
              ? "启用后必须填写 SMTP Host、合法的通知发送邮箱和站点公开地址；使用 SMTP 用户名时需要密码。"
              : "邮件通知当前未启用；可以先保存 SMTP 参数，启用前再检查。"}
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <TextField
              label="SMTP Host"
              name="emailHost"
              register={register}
              error={errors.emailHost?.message}
              autoComplete="off"
            />
            <NumberField
              label="SMTP Port"
              name="emailPort"
              register={register}
              error={errors.emailPort?.message}
              min={1}
              max={65535}
            />
            <SelectField
              label="连接加密"
              name="emailSecurity"
              register={register}
              error={errors.emailSecurity?.message}
              options={[
                ["startTls", "STARTTLS（常用端口 587）"],
                ["sslTls", "SSL/TLS（常用端口 465）"],
                ["none", "不加密"],
              ]}
            />
            <TextField
              label="SMTP 用户名"
              name="emailUsername"
              register={register}
              error={errors.emailUsername?.message}
              autoComplete="off"
              placeholder="留空以保留现有用户名"
              hint={
                hasEmailUsername
                  ? "已保存一个用户名；留空表示不变"
                  : "尚未设置；只写不读，保存后不再回显"
              }
            />
            <TextField
              label="SMTP 密码 / 邮箱授权码"
              name="emailPassword"
              register={register}
              error={errors.emailPassword?.message}
              type="password"
              autoComplete="new-password"
              placeholder="留空以保留现有密码"
              hint={
                hasEmailPassword
                  ? "已保存一份；留空表示不变"
                  : "尚未保存；只写不读，保存后不再回显"
              }
            />
            <TextField
              label="通知发送邮箱（From）"
              name="emailSenderEmail"
              register={register}
              error={errors.emailSenderEmail?.message}
              type="email"
              autoComplete="off"
              placeholder="留空以保留现有发送邮箱"
              hint={
                hasEmailSenderEmail
                  ? "已保存一个发送邮箱；留空表示不变"
                  : "尚未设置；启用邮件通知前请填写，保存后不再回显"
              }
            />
            <TextField
              label="发件人显示名称"
              name="emailSenderName"
              register={register}
              error={errors.emailSenderName?.message}
              hint="留空时使用 Our Story。"
            />
            <TextField
              label="站点公开地址"
              name="emailSiteBaseUrl"
              register={register}
              error={errors.emailSiteBaseUrl?.message}
              type="url"
              placeholder="https://love.example.com"
              hint="用于生成邮件中的记录链接；保存时会去掉末尾斜杠。"
            />
          </div>
        </section>

        {settings.canEditRewards && (
          <section aria-labelledby="settings-rewards" className={sectionClass}>
            <h2 id="settings-rewards" className="font-serif text-xl">
              心意与商城规则
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              四项普通奖励可设为 0–20，答题奖励为
              1–20；只有男方账号可以编辑这一组。
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <NumberField
                label="每日来访"
                name="rewardVisit"
                register={register}
                error={errors.rewardVisit?.message}
                min={0}
                max={20}
              />
              <NumberField
                label="每日首次想你"
                name="rewardHeartbeat"
                register={register}
                error={errors.rewardHeartbeat?.message}
                min={0}
                max={20}
              />
              <NumberField
                label="发布点点滴滴"
                name="rewardMoment"
                register={register}
                error={errors.rewardMoment?.message}
                min={0}
                max={20}
              />
              <NumberField
                label="发布纪念日"
                name="rewardAnniversary"
                register={register}
                error={errors.rewardAnniversary?.message}
                min={0}
                max={20}
              />
              <NumberField
                label="心有灵犀答题"
                name="rewardAffinity"
                register={register}
                error={errors.rewardAffinity?.message}
                min={1}
                max={20}
              />
              <NumberField
                label="心愿最低价格"
                name="shopPriceMin"
                register={register}
                error={errors.shopPriceMin?.message}
                min={1}
                max={99999}
              />
              <NumberField
                label="心愿最高价格"
                name="shopPriceMax"
                register={register}
                error={errors.shopPriceMax?.message}
                min={1}
                max={99999}
              />
              <NumberField
                label="默认上架天数"
                name="shopListingDays"
                register={register}
                error={errors.shopListingDays?.message}
                min={1}
                max={3650}
              />
              <NumberField
                label="兑换后有效天数"
                name="shopValidDays"
                register={register}
                error={errors.shopValidDays?.message}
                min={1}
                max={3650}
              />
            </div>
          </section>
        )}

        <div className="settings-form-actions">
          <Button
            type="submit"
            disabled={isSubmitting}
            className="rounded-full px-5"
          >
            {isSubmitting ? "正在保存…" : "保存设置"}
          </Button>
          <p className="text-xs text-muted-foreground">
            {isDirty
              ? "有未保存的修改，记得保存。"
              : "密钥和现有 SMTP 邮箱信息均为只写不读；留空表示保留。"}
          </p>
        </div>
      </form>
    </UnsavedGuard>
  );
}

function formDefaults(settings: AdminSettingsData): SettingsValues {
  return {
    siteTitle: settings.siteTitle ?? "",
    siteDescription: settings.siteDescription ?? "",
    boyName: settings.boyName ?? "",
    girlName: settings.girlName ?? "",
    boyAvatar: settings.boyAvatar ?? "",
    girlAvatar: settings.girlAvatar ?? "",
    boySentence: settings.boySentence ?? "",
    girlSentence: settings.girlSentence ?? "",
    loveStartedAt: settings.loveStartedAt ?? "",
    homeSentence: settings.homeSentence ?? "",
    dailyNote: settings.dailyNote ?? "",
    loveLetters: settings.loveLetters ?? "",
    membersOnly: settings.membersOnly ?? false,
    personalMode: settings.personalMode ?? false,
    colorMode:
      settings.colorMode === "light" || settings.colorMode === "dark"
        ? settings.colorMode
        : "auto",
    momentsPageSize: settings.momentsPageSize ?? 10,
    heartbeatDailyLimit: settings.heartbeatDailyLimit ?? 99,
    commentsRequireMail: settings.commentsRequireMail ?? false,
    allowGuestComments: settings.allowGuestComments ?? true,
    rewardVisit: settings.rewardVisit ?? 3,
    rewardHeartbeat: settings.rewardHeartbeat ?? 2,
    rewardMoment: settings.rewardMoment ?? 8,
    rewardAnniversary: settings.rewardAnniversary ?? 12,
    rewardAffinity: settings.rewardAffinity ?? 5,
    shopPriceMin: settings.shopPriceMin ?? 5,
    shopPriceMax: settings.shopPriceMax ?? 500,
    shopListingDays: settings.shopListingDays ?? 30,
    shopValidDays: settings.shopValidDays ?? 30,
    timeZone: settings.timeZone ?? "",
    storageDriver:
      settings.storageDriver === "local" ||
      settings.storageDriver === "aliyunOss"
        ? settings.storageDriver
        : "",
    ossRegion: settings.ossRegion ?? "",
    ossBucket: settings.ossBucket ?? "",
    ossAccessKeyId: settings.ossAccessKeyId ?? "",
    ossAccessKeySecret: "",
    ossPublicBaseUrl: settings.ossPublicBaseUrl ?? "",
    ossApiEndpoint: settings.ossApiEndpoint ?? "",
    emailEnabled: settings.emailEnabled ?? false,
    emailHost: settings.emailHost ?? "",
    emailPort: settings.emailPort ?? 587,
    emailSecurity:
      settings.emailSecurity === "sslTls" || settings.emailSecurity === "none"
        ? settings.emailSecurity
        : "startTls",
    emailUsername: "",
    emailPassword: "",
    emailSenderEmail: "",
    emailSenderName: settings.emailSenderName ?? "",
    emailSiteBaseUrl: settings.emailSiteBaseUrl ?? "",
  };
}

function TextField({
  label,
  name,
  register,
  error,
  hint,
  type = "text",
  placeholder,
  autoComplete,
}: {
  label: string;
  name: keyof SettingsValues;
  register: Register;
  error?: string;
  hint?: string;
  type?: "text" | "password" | "email" | "url" | "datetime-local";
  placeholder?: string;
  autoComplete?: string;
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      {({ describedBy }) => (
        <input
          {...register(name)}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          type={type}
          placeholder={placeholder}
          autoComplete={autoComplete}
          className={fieldClass}
        />
      )}
    </Field>
  );
}

function TextAreaField({
  label,
  name,
  register,
  error,
  hint,
  rows,
}: {
  label: string;
  name: keyof SettingsValues;
  register: Register;
  error?: string;
  hint?: string;
  rows: number;
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      {({ describedBy }) => (
        <textarea
          {...register(name)}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          rows={rows}
          className={fieldClass}
        />
      )}
    </Field>
  );
}

function NumberField({
  label,
  name,
  register,
  error,
  min,
  max,
}: {
  label: string;
  name: NumberName;
  register: Register;
  error?: string;
  min: number;
  max: number;
}) {
  return (
    <Field label={label} error={error}>
      {({ describedBy }) => (
        <input
          {...register(name, { valueAsNumber: true })}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          type="number"
          min={min}
          max={max}
          step={1}
          className={fieldClass}
        />
      )}
    </Field>
  );
}

function SelectField({
  label,
  name,
  register,
  error,
  options,
}: {
  label: string;
  name: keyof SettingsValues;
  register: Register;
  error?: string;
  options: readonly (readonly [string, string])[];
}) {
  return (
    <Field label={label} error={error}>
      {({ describedBy }) => (
        <select
          {...register(name)}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={fieldClass}
        >
          {options.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function Toggle({
  label,
  name,
  register,
  error,
  hint,
}: {
  label: string;
  name: keyof SettingsValues;
  register: Register;
  error?: string;
  hint?: string;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
        <input
          {...register(name)}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          type="checkbox"
          className="size-4 accent-pink-dark"
        />
        {label}
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode | ((ids: FieldIds) => ReactNode);
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <label className="block text-sm font-medium">
      {label}
      {typeof children === "function"
        ? children({ hintId, errorId, describedBy })
        : children}
      {hint && (
        <span
          id={hintId}
          className="mt-1 block text-xs font-normal text-muted-foreground"
        >
          {hint}
        </span>
      )}
      {error && (
        <span
          id={errorId}
          className="mt-1 block text-xs font-normal text-destructive"
        >
          {error}
        </span>
      )}
    </label>
  );
}
