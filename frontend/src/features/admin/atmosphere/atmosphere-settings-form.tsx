"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, AtmosphereSettingsData } from "@/lib/api-types";

const fieldClass =
  "mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm";

/** 几条对所有角色都生效的规矩。 */
export function AtmosphereSettingsForm({
  settings,
}: {
  settings: AtmosphereSettingsData;
}) {
  const router = useRouter();
  const [values, setValues] = useState(settings);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  function set<K extends keyof AtmosphereSettingsData>(
    key: K,
    value: AtmosphereSettingsData[K],
  ) {
    setValues((old) => ({ ...old, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    try {
      await apiSend<Ack>("/api/v1/admin/atmosphere", values);
      toast.success("氛围组设置已经保存。");
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError) {
        setErrors(cause.fields);
        toast.error(cause.message);
      } else {
        toast.error(GENERIC_ERROR_MESSAGE);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-8 grid gap-4 rounded-3xl border border-border bg-surface-soft p-5"
      data-js-only=""
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={values.enabled}
            onChange={(event) => set("enabled", event.target.checked)}
            className="size-4 accent-pink-dark"
          />
          启用氛围组
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={values.includeProtected}
            onChange={(event) => set("includeProtected", event.target.checked)}
            className="size-4 accent-pink-dark"
          />
          上锁的记录也发给模型
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberField
          label="一条记录最多留几条"
          value={values.maxCommentsPerMoment}
          min={1}
          max={50}
          error={errors.maxCommentsPerMoment}
          onChange={(value) => set("maxCommentsPerMoment", value)}
        />
        <NumberField
          label="两条留言至少隔几分钟"
          value={values.quietMinutes}
          min={0}
          max={1440}
          error={errors.quietMinutes}
          onChange={(value) => set("quietMinutes", value)}
        />
        <NumberField
          label="回看多少天"
          value={values.recentDays}
          min={1}
          max={90}
          error={errors.recentDays}
          onChange={(value) => set("recentDays", value)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberField
          label="巡检间隔（分钟）"
          value={values.sweepMinutes}
          min={1}
          max={720}
          error={errors.sweepMinutes}
          onChange={(value) => set("sweepMinutes", value)}
        />
        <NumberField
          label="调用超时（秒）"
          value={values.timeoutSeconds}
          min={5}
          max={300}
          error={errors.timeoutSeconds}
          onChange={(value) => set("timeoutSeconds", value)}
        />
        <NumberField
          label="一次最多发几张图"
          value={values.maxImages}
          min={0}
          max={10}
          error={errors.maxImages}
          onChange={(value) => set("maxImages", value)}
        />
      </div>
      <div>
        <Button
          type="submit"
          size="sm"
          disabled={busy}
          className="rounded-full"
        >
          {busy ? "正在保存…" : "保存公用规矩"}
        </Button>
      </div>
    </form>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  error,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  error?: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(Number(event.target.value))}
        className={fieldClass}
      />
      {error && (
        <span className="mt-1 block text-xs text-destructive">{error}</span>
      )}
    </label>
  );
}
