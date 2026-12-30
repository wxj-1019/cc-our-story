"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, CycleProbeData, CycleSettingsData } from "@/lib/api-types";

const fieldClass =
  "mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm";

type Values = {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKey: string;
  tone: string;
  timeoutSeconds: string;
  maxOutputTokens: string;
  refreshHours: string;
};

/** 花信小结的配置表单，加上「试写一次」：API Key 只写不读，留空就是不变。 */
export function CycleSettingsForm({
  settings,
}: {
  settings: CycleSettingsData;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Values>({
    enabled: settings.enabled,
    baseUrl: settings.baseUrl ?? "",
    model: settings.model ?? "",
    apiKey: "",
    tone: settings.tone ?? "",
    timeoutSeconds: String(settings.timeoutSeconds),
    maxOutputTokens: String(settings.maxOutputTokens),
    refreshHours: String(settings.refreshHours),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<CycleProbeData | null>(null);

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((old) => ({ ...old, [key]: value }));
    setErrors((old) => {
      const next = { ...old };
      delete next[key];
      return next;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      await apiSend<Ack>("/api/v1/admin/cycles", {
        enabled: values.enabled,
        baseUrl: values.baseUrl,
        model: values.model,
        apiKey: values.apiKey,
        tone: values.tone,
        timeoutSeconds: Number(values.timeoutSeconds),
        maxOutputTokens: Number(values.maxOutputTokens),
        refreshHours: Number(values.refreshHours),
      });
      toast.success("花信如期设置已经保存。");
      setValues((old) => ({ ...old, apiKey: "" }));
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError) {
        setErrors(cause.fields);
        setFailure(cause.message);
      } else {
        setFailure(GENERIC_ERROR_MESSAGE);
      }
    } finally {
      setBusy(false);
    }
  }

  async function runProbe() {
    if (probing) return;
    setProbing(true);
    setProbe(null);
    try {
      const result = await apiSend<CycleProbeData>(
        "/api/v1/admin/cycles/probe",
        {},
      );
      setProbe(result);
      if (!result.ok) toast.error(result.message);
    } catch (cause) {
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setProbing(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-8 grid gap-5" data-js-only="">
      <label className="flex min-h-11 flex-wrap items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={values.enabled}
          onChange={(event) => set("enabled", event.target.checked)}
          className="size-4 accent-pink-dark"
        />
        启用模型小结
        <span className="text-xs text-muted-foreground">
          （{settings.usesModel ? "当前由模型生成" : "当前由站内规则生成"}）
        </span>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="服务地址" error={errors.baseUrl}>
          <input
            type="url"
            value={values.baseUrl}
            onChange={(event) => set("baseUrl", event.target.value)}
            placeholder="https://…"
            className={fieldClass}
          />
        </Field>
        <Field label="模型名称" error={errors.model}>
          <input
            type="text"
            value={values.model}
            onChange={(event) => set("model", event.target.value)}
            className={fieldClass}
          />
        </Field>
      </div>

      <Field
        label="API Key"
        hint={
          settings.hasApiKey
            ? "已保存一份；留空表示不变"
            : "只写不读，保存后不再回显"
        }
        error={errors.apiKey}
      >
        <input
          type="password"
          value={values.apiKey}
          onChange={(event) => set("apiKey", event.target.value)}
          autoComplete="new-password"
          placeholder={
            settings.hasApiKey ? "留空表示不变" : "填入模型服务的 API Key"
          }
          className={fieldClass}
        />
      </Field>

      <Field label="语气偏好" error={errors.tone}>
        <textarea
          rows={3}
          maxLength={500}
          value={values.tone}
          onChange={(event) => set("tone", event.target.value)}
          placeholder="附加在站点统一写作要求之后，比如：温柔一点，别用医学术语"
          className={fieldClass}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="调用超时（秒）" error={errors.timeoutSeconds}>
          <input
            type="number"
            min={5}
            max={300}
            value={values.timeoutSeconds}
            onChange={(event) => set("timeoutSeconds", event.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label="输出上限（Token）" error={errors.maxOutputTokens}>
          <input
            type="number"
            min={64}
            max={8192}
            value={values.maxOutputTokens}
            onChange={(event) => set("maxOutputTokens", event.target.value)}
            className={fieldClass}
          />
        </Field>
        <Field label="补写间隔（小时）" error={errors.refreshHours}>
          <input
            type="number"
            min={1}
            max={168}
            value={values.refreshHours}
            onChange={(event) => set("refreshHours", event.target.value)}
            className={fieldClass}
          />
        </Field>
      </div>

      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy} className="rounded-full px-5">
          {busy ? "正在保存…" : "保存设置"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={probing}
          onClick={() => void runProbe()}
          className="rounded-full"
        >
          {probing ? "正在试写…" : "试写一次小结"}
        </Button>
        <span className="text-xs text-muted-foreground">
          {settings.isUsable ? "当前配置可以调用模型" : "还没有配齐模型服务"}
        </span>
      </div>

      {probe && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-border bg-surface-soft p-4"
        >
          <p className="text-sm">{probe.message}</p>
          {probe.text && (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {probe.text}
            </p>
          )}
        </section>
      )}
    </form>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      {children}
      {hint && (
        <span className="mt-1 block text-xs font-normal text-muted-foreground">
          {hint}
        </span>
      )}
      {error && (
        <span className="mt-1 block text-xs font-normal text-destructive">
          {error}
        </span>
      )}
    </label>
  );
}
