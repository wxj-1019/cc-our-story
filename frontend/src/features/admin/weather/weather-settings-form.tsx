"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CloudSun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { UnsavedGuard } from "@/features/admin/unsaved-guard";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, WeatherSettingsData } from "@/lib/api-types";
import {
  weatherSettingsSchema,
  type WeatherSettingsValues,
} from "./weather-settings-schema";

const fieldClass =
  "mt-2 w-full rounded-2xl border border-border bg-background px-4 py-3 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm";

const cityHint = "可填写城市、国家，例如：上海, 中国。这里不会读取或回显坐标。";

type WeatherSettingsWithCities = WeatherSettingsData & {
  boyCity?: string;
  girlCity?: string;
};

function formDefaults(settings: WeatherSettingsData): WeatherSettingsValues {
  const withCities = settings as WeatherSettingsWithCities;
  return {
    enabled: settings.enabled,
    defaultCity: settings.defaultCity,
    boyCity: withCities.boyCity ?? "",
    girlCity: withCities.girlCity ?? "",
    ambientEnabled: settings.ambientEnabled,
    nearbyEnabled: settings.nearbyEnabled,
    animationIntensity:
      settings.animationIntensity === "standard" ? "standard" : "subtle",
  };
}

/** 天气使用独立配置；服务端 provider 地址和坐标都不进入这张表单。 */
export function WeatherSettingsForm({
  settings,
  personalMode = false,
}: {
  settings: WeatherSettingsData;
  personalMode?: boolean;
}) {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const resolver = useMemo(
    () => zodResolver(weatherSettingsSchema(personalMode)),
    [personalMode],
  );
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setFocus,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<WeatherSettingsValues>({
    resolver,
    defaultValues: formDefaults(settings),
    shouldUnregister: false,
  });

  async function submit(values: WeatherSettingsValues) {
    setFailure(null);
    const payload = {
      ...values,
      defaultCity: values.defaultCity.trim(),
      boyCity: values.boyCity.trim(),
      girlCity: values.girlCity.trim(),
    };
    try {
      await apiSend<Ack>("/api/v1/admin/weather", payload);
      reset(payload);
      toast.success("天气与氛围设置已经保存。");
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError) {
        for (const [field, message] of Object.entries(cause.fields)) {
          if (field in values) {
            setError(field as keyof WeatherSettingsValues, {
              type: "server",
              message,
            });
          }
        }
        const firstInvalid = Object.keys(values).find(
          (field) => cause.fields[field],
        );
        if (firstInvalid) {
          setFocus(firstInvalid as keyof WeatherSettingsValues);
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
        aria-label="天气与氛围"
        onSubmit={handleSubmit(submit)}
        className="settings-form mt-8 rounded-3xl border border-border bg-card p-5 shadow-card-sm sm:p-6"
        data-js-only=""
        noValidate
      >
        <div className="flex items-start gap-3">
          <span className="rounded-2xl bg-pink-softer p-2.5 text-pink-dark">
            <CloudSun className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-serif text-xl">天气与氛围</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              天气会联动全站背景与界面光色；默认城市无需定位权限，附近天气只在访客主动点击后粗化定位。
            </p>
          </div>
        </div>

        {failure && (
          <p role="alert" className="mt-5 text-sm text-destructive">
            {failure}
          </p>
        )}

        <div className="mt-6 grid gap-5">
          <Toggle
            label="启用全站天气"
            hint={
              settings.isUsable
                ? "当前配置完整"
                : personalMode
                  ? "启用前需要填写默认城市"
                  : "启用前需要填写双方城市"
            }
            {...register("enabled")}
          />
          {personalMode ? (
            <Field
              label="默认城市"
              hint={cityHint}
              error={errors.defaultCity?.message}
              inputId="weather-default-city"
            >
              <input
                id="weather-default-city"
                type="text"
                maxLength={120}
                placeholder="城市, 国家"
                aria-invalid={errors.defaultCity ? "true" : "false"}
                aria-describedby={
                  errors.defaultCity ? "weather-default-city-error" : undefined
                }
                className={fieldClass}
                {...register("defaultCity")}
              />
            </Field>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                label="男生城市"
                hint={cityHint}
                error={errors.boyCity?.message}
                inputId="weather-boy-city"
              >
                <input
                  id="weather-boy-city"
                  type="text"
                  maxLength={120}
                  placeholder="城市, 国家"
                  aria-invalid={errors.boyCity ? "true" : "false"}
                  aria-describedby={
                    errors.boyCity ? "weather-boy-city-error" : undefined
                  }
                  className={fieldClass}
                  {...register("boyCity")}
                />
              </Field>
              <Field
                label="女生城市"
                hint={cityHint}
                error={errors.girlCity?.message}
                inputId="weather-girl-city"
              >
                <input
                  id="weather-girl-city"
                  type="text"
                  maxLength={120}
                  placeholder="城市, 国家"
                  aria-invalid={errors.girlCity ? "true" : "false"}
                  aria-describedby={
                    errors.girlCity ? "weather-girl-city-error" : undefined
                  }
                  className={fieldClass}
                  {...register("girlCity")}
                />
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Toggle label="启用天气动画" {...register("ambientEnabled")} />
            <Toggle label="允许使用附近天气" {...register("nearbyEnabled")} />
          </div>
          <Field label="动画强度" inputId="weather-animation-intensity">
            <select
              id="weather-animation-intensity"
              className={fieldClass}
              {...register("animationIntensity")}
            >
              <option value="subtle">柔和</option>
              <option value="standard">标准</option>
            </select>
          </Field>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={isSubmitting}
            className="min-h-11 rounded-full px-5"
          >
            {isSubmitting ? "正在保存…" : "保存天气设置"}
          </Button>
          <span className="text-xs text-muted-foreground">
            减少动态效果偏好始终优先于这里的动画开关。
          </span>
        </div>
      </form>
    </UnsavedGuard>
  );
}

function Field({
  label,
  hint,
  error,
  inputId,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  inputId: string;
  children: ReactNode;
}) {
  return (
    <div className="block text-sm font-medium">
      <label htmlFor={inputId}>{label}</label>
      {children}
      {hint && (
        <span className="mt-2 block text-xs leading-relaxed font-normal text-muted-foreground">
          {hint}
        </span>
      )}
      {error && (
        <span
          id={`${inputId}-error`}
          className="mt-2 block text-xs font-normal text-destructive"
        >
          {error}
        </span>
      )}
    </div>
  );
}

function Toggle({
  label,
  hint,
  ...input
}: {
  label: string;
  hint?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-h-11 items-start gap-3 rounded-2xl bg-surface-soft px-4 py-3 text-sm">
      <input
        type="checkbox"
        aria-label={label}
        className="mt-0.5 size-4 shrink-0 accent-pink-dark"
        {...input}
      />
      <span>
        {label}
        {hint && (
          <span className="mt-1 block text-xs text-muted-foreground">
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}
