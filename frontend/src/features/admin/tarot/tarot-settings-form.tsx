"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, TarotProbeData, TarotSettingsData } from "@/lib/api-types";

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
};

function channelStatus(settings: TarotSettingsData): string {
  let text: string;
  if (settings.source === "tarot") {
    text = `当前用的是塔罗自己的配置（模型：${settings.sourceModel}）。`;
  } else if (settings.source === "cycles") {
    text = `当前沿用「花信如期」的模型配置（模型：${settings.sourceModel}）。`;
  } else {
    text =
      "还没有可用的模型通道：填好这里的配置，或者打开「花信如期」里的模型配置。";
  }
  return settings.isUsable ? text : `${text}AI 解读暂时不会生成。`;
}

/** 塔罗解读的模型配置：自己没填全时沿用花信小结的通道；API Key 只写不读，留空就是不变。 */
export function TarotSettingsForm({
  settings,
}: {
  settings: TarotSettingsData;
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
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<TarotProbeData | null>(null);

  const probeUnavailable = !settings.isUsable
    ? "还没有可用的模型通道，暂时不能试写"
    : undefined;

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
      await apiSend<Ack>("/api/v1/admin/tarot", {
        enabled: values.enabled,
        baseUrl: values.baseUrl,
        model: values.model,
        apiKey: values.apiKey,
        tone: values.tone,
        timeoutSeconds: Number(values.timeoutSeconds),
        maxOutputTokens: Number(values.maxOutputTokens),
      });
      toast.success("塔罗占卜设置已经保存。");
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
    if (probing || busy || !settings.isUsable) return;
    setProbing(true);
    setProbe(null);
    try {
      const result = await apiSend<TarotProbeData>(
        "/api/v1/admin/tarot/probe",
        {},
      );
      setProbe(result);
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
      <p
        role="status"
        className="flex items-start gap-2 rounded-xl bg-surface-soft px-3 py-2 text-xs text-muted-foreground"
      >
        <Sparkles
          className="mt-0.5 size-3.5 shrink-0 text-pink-dark"
          aria-hidden="true"
        />
        <span>{channelStatus(settings)}</span>
      </p>

      <label className="flex min-h-11 flex-wrap items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={values.enabled}
          onChange={(event) => set("enabled", event.target.checked)}
          className="size-4 accent-pink-dark"
        />
        启用 AI 解读
        <span className="text-xs text-muted-foreground">
          （关掉后只用固定牌义）
        </span>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="服务地址"
          hint="留空则与模型名称一起沿用花信小结的配置"
          error={errors.baseUrl}
        >
          <input
            type="url"
            maxLength={300}
            value={values.baseUrl}
            onChange={(event) => set("baseUrl", event.target.value)}
            placeholder="https://…"
            className={fieldClass}
          />
        </Field>
        <Field label="模型名称" error={errors.model}>
          <input
            type="text"
            maxLength={120}
            value={values.model}
            onChange={(event) => set("model", event.target.value)}
            className={fieldClass}
          />
        </Field>
      </div>

      <Field
        label="API Key"
        hint="只写不读，保存后不再回显"
        error={errors.apiKey}
      >
        <input
          type="password"
          maxLength={300}
          value={values.apiKey}
          onChange={(event) => set("apiKey", event.target.value)}
          autoComplete="new-password"
          placeholder={
            settings.hasApiKey
              ? "已保存，留空则不修改"
              : "留空则沿用花信小结的配置"
          }
          className={fieldClass}
        />
      </Field>

      <Field label="语气偏好" error={errors.tone}>
        <textarea
          rows={3}
          maxLength={200}
          value={values.tone}
          onChange={(event) => set("tone", event.target.value)}
          placeholder="附加在固定牌义之后，比如：温柔一点，多给一点具体行动上的建议"
          className={fieldClass}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="超时（秒）" error={errors.timeoutSeconds}>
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
            min={256}
            max={2048}
            value={values.maxOutputTokens}
            onChange={(event) => set("maxOutputTokens", event.target.value)}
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
          disabled={busy || probing || !settings.isUsable}
          title={
            probeUnavailable ?? (probing ? "正在试写…" : "用已保存的配置试写")
          }
          onClick={() => void runProbe()}
          className="rounded-full"
        >
          {probing ? "正在试写…" : "试写一次"}
        </Button>
        <span className="text-xs text-muted-foreground">
          {probeUnavailable ?? "用已保存的模型配置写一段示例，不影响占卜记录"}
        </span>
      </div>

      {probe &&
        (probe.success ? (
          <section
            aria-live="polite"
            className="rounded-2xl border border-border bg-surface-soft p-4"
          >
            <h2 className="text-sm font-medium">模型写的示例解读</h2>
            <blockquote className="mt-2 border-l-2 border-pink pl-3 text-sm leading-relaxed text-muted-foreground">
              {probe.text}
            </blockquote>
          </section>
        ) : (
          <p role="alert" className="text-sm text-destructive">
            {probe.message}
          </p>
        ))}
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
