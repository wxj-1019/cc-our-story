"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type {
  AtmosphereMemberData,
  AtmosphereMemberSaved,
} from "@/lib/api-types";

const fieldClass =
  "mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm";

/** 添加或修改一个氛围组角色。改已有角色时 API Key 留空表示不动；新角色得先填一个。 */
export function MemberForm({
  member,
}: {
  member: AtmosphereMemberData | null;
}) {
  const router = useRouter();
  const [values, setValues] = useState({
    name: member?.name ?? "",
    baseUrl: member?.baseUrl ?? "",
    model: member?.model ?? "",
    apiKey: "",
    avatarUrl: member?.avatarUrl ?? "",
    prompt: member?.prompt ?? "",
    enabled: member?.enabled ?? true,
    allowImages: member?.allowImages ?? false,
    commentChance: member?.commentChance ?? 60,
    replyChance: member?.replyChance ?? 70,
    delayMinMinutes: member?.delayMinMinutes ?? 3,
    delayMaxMinutes: member?.delayMaxMinutes ?? 90,
    maxOutputTokens: member?.maxOutputTokens ?? 1024,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    // 新角色还没有存过 Key 就先拦下，免得白跑一趟（后端也会再验一次）
    if (!member?.hasApiKey && !values.apiKey.trim()) {
      setErrors({ apiKey: "得先填一个 API Key，这个角色才调得起来。" });
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      const result = await apiSend<AtmosphereMemberSaved>(
        "/api/v1/admin/atmosphere/members",
        {
          id: member?.id ?? null,
          ...values,
        },
      );
      toast.success(member ? "角色已经保存。" : "角色已经添加。");
      router.push(`/admin/atmosphere/edit?id=${encodeURIComponent(result.id)}`);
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
    <form onSubmit={submit} className="mt-8 grid gap-5" data-js-only="">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          名字
          <input
            value={values.name}
            onChange={(event) => set("name", event.target.value)}
            maxLength={32}
            className={fieldClass}
          />
          {errors.name && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.name}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          头像地址（可留空）
          <input
            value={values.avatarUrl}
            onChange={(event) => set("avatarUrl", event.target.value)}
            maxLength={500}
            className={fieldClass}
          />
          {errors.avatarUrl && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.avatarUrl}
            </span>
          )}
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          服务地址
          <input
            value={values.baseUrl}
            onChange={(event) => set("baseUrl", event.target.value)}
            maxLength={300}
            className={fieldClass}
          />
          {errors.baseUrl && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.baseUrl}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          模型名称
          <input
            value={values.model}
            onChange={(event) => set("model", event.target.value)}
            maxLength={120}
            className={fieldClass}
          />
          {errors.model && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.model}
            </span>
          )}
        </label>
      </div>
      <label className="block text-sm font-medium">
        API Key{member?.hasApiKey ? "（已存一份，留空表示不变）" : ""}
        <input
          type="password"
          value={values.apiKey}
          onChange={(event) => set("apiKey", event.target.value)}
          maxLength={300}
          autoComplete="new-password"
          className={fieldClass}
        />
        {errors.apiKey && (
          <span className="mt-1 block text-xs text-destructive">
            {errors.apiKey}
          </span>
        )}
      </label>
      <label className="block text-sm font-medium">
        人设（写给模型看的角色说明）
        <textarea
          rows={4}
          maxLength={2000}
          value={values.prompt}
          onChange={(event) => set("prompt", event.target.value)}
          className={fieldClass}
        />
        {errors.prompt && (
          <span className="mt-1 block text-xs text-destructive">
            {errors.prompt}
          </span>
        )}
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          留言概率（%）
          <input
            type="number"
            min={0}
            max={100}
            value={values.commentChance}
            onChange={(event) =>
              set("commentChance", Number(event.target.value))
            }
            className={fieldClass}
          />
          {errors.commentChance && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.commentChance}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          回复概率（%）
          <input
            type="number"
            min={0}
            max={100}
            value={values.replyChance}
            onChange={(event) => set("replyChance", Number(event.target.value))}
            className={fieldClass}
          />
          {errors.replyChance && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.replyChance}
            </span>
          )}
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block text-sm font-medium">
          最短等待（分钟）
          <input
            type="number"
            min={0}
            max={1440}
            value={values.delayMinMinutes}
            onChange={(event) =>
              set("delayMinMinutes", Number(event.target.value))
            }
            className={fieldClass}
          />
          {errors.delayMinMinutes && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.delayMinMinutes}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          最长等待（分钟）
          <input
            type="number"
            min={0}
            max={1440}
            value={values.delayMaxMinutes}
            onChange={(event) =>
              set("delayMaxMinutes", Number(event.target.value))
            }
            className={fieldClass}
          />
          {errors.delayMaxMinutes && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.delayMaxMinutes}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          输出上限（Token）
          <input
            type="number"
            min={32}
            max={4096}
            value={values.maxOutputTokens}
            onChange={(event) =>
              set("maxOutputTokens", Number(event.target.value))
            }
            className={fieldClass}
          />
          {errors.maxOutputTokens && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.maxOutputTokens}
            </span>
          )}
        </label>
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={values.enabled}
            onChange={(event) => set("enabled", event.target.checked)}
            className="size-4 accent-pink-dark"
          />
          启用这个角色
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={values.allowImages}
            onChange={(event) => set("allowImages", event.target.checked)}
            className="size-4 accent-pink-dark"
          />
          让它也能看图
        </label>
      </div>

      <div>
        <Button type="submit" disabled={busy} className="rounded-full px-5">
          {busy ? "正在保存…" : member ? "保存角色" : "添加角色"}
        </Button>
      </div>
    </form>
  );
}
