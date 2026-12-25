"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { ShopActionData, ShopPresetData } from "@/lib/api-types";

const fieldClass =
  "mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink/30";

type Values = {
  title: string;
  description: string;
  coverUrl: string;
  price: string;
  isPrivate: boolean;
  redeemMode: string;
  listingDays: string;
  validDays: string;
  presetId: string;
};

/** 发布一件心愿。选预设只填没填过的栏目，不覆盖已经写好的内容。 */
export function ShopPublishForm({ presets }: { presets: ShopPresetData[] }) {
  const router = useRouter();
  const [values, setValues] = useState<Values>({
    title: "",
    description: "",
    coverUrl: "",
    price: "30",
    isPrivate: false,
    redeemMode: "mutualConfirm",
    listingDays: "30",
    validDays: "30",
    presetId: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((old) => ({ ...old, [key]: value }));
    setErrors((old) => {
      const next = { ...old };
      delete next[key];
      return next;
    });
  }

  function applyPreset(id: string) {
    set("presetId", id);
    const preset = presets.find((item) => String(item.id) === id);
    if (!preset) return;
    // 预设只填没填过的栏目：已经写好的内容不被覆盖
    setValues((old) => ({
      ...old,
      title: old.title || preset.title,
      description: old.description || preset.description,
      coverUrl: old.coverUrl || (preset.coverUrl ?? ""),
      redeemMode: preset.redeemMode,
    }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    setErrors({});
    if (!values.title.trim()) {
      setErrors({ title: "心愿得有个名字哦~" });
      return;
    }

    setBusy(true);
    try {
      const result = await apiSend<ShopActionData>("/api/v1/admin/shop", {
        title: values.title,
        description: values.description,
        coverUrl: values.coverUrl || null,
        price: Number(values.price),
        isPrivate: values.isPrivate,
        redeemMode: values.redeemMode,
        listingDays: Number(values.listingDays),
        validDays: Number(values.validDays),
        presetId: values.presetId ? Number(values.presetId) : null,
      });
      toast.success(result.message);
      router.push("/admin/shop");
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

  return (
    <form onSubmit={submit} className="mt-8 grid gap-5" data-js-only="">
      <label className="block text-sm font-medium">
        用一个预设（可选）
        <select
          value={values.presetId}
          onChange={(event) => applyPreset(event.target.value)}
          className={fieldClass}
        >
          <option value="">不用预设，自己写</option>
          {presets.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.title}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-sm font-medium">
        心愿名称
        <input
          value={values.title}
          onChange={(event) => set("title", event.target.value)}
          maxLength={60}
          className={fieldClass}
        />
        {errors.title && (
          <span className="mt-1 block text-xs text-destructive">
            {errors.title}
          </span>
        )}
      </label>

      <label className="block text-sm font-medium">
        心愿描述
        <textarea
          rows={3}
          maxLength={300}
          value={values.description}
          onChange={(event) => set("description", event.target.value)}
          className={fieldClass}
        />
        {errors.description && (
          <span className="mt-1 block text-xs text-destructive">
            {errors.description}
          </span>
        )}
      </label>

      <label className="block text-sm font-medium">
        封面图片地址（可留空）
        <input
          value={values.coverUrl}
          onChange={(event) => set("coverUrl", event.target.value)}
          maxLength={500}
          className={fieldClass}
        />
        {errors.coverUrl && (
          <span className="mt-1 block text-xs text-destructive">
            {errors.coverUrl}
          </span>
        )}
      </label>

      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block text-sm font-medium">
          兑换需要的心意
          <input
            type="number"
            min={1}
            max={99999}
            value={values.price}
            onChange={(event) => set("price", event.target.value)}
            className={fieldClass}
          />
          {errors.price && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.price}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          上架天数
          <input
            type="number"
            min={1}
            max={3650}
            value={values.listingDays}
            onChange={(event) => set("listingDays", event.target.value)}
            className={fieldClass}
          />
          {errors.listingDays && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.listingDays}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          兑换后有效天数
          <input
            type="number"
            min={1}
            max={3650}
            value={values.validDays}
            onChange={(event) => set("validDays", event.target.value)}
            className={fieldClass}
          />
          {errors.validDays && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.validDays}
            </span>
          )}
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          核销方式
          <select
            value={values.redeemMode}
            onChange={(event) => set("redeemMode", event.target.value)}
            className={fieldClass}
          >
            <option value="mutualConfirm">双方确认</option>
            <option value="instant">立即使用</option>
          </select>
          {errors.redeemMode && (
            <span className="mt-1 block text-xs text-destructive">
              {errors.redeemMode}
            </span>
          )}
        </label>
        <label className="flex items-center gap-2 self-end text-sm">
          <input
            type="checkbox"
            checked={values.isPrivate}
            onChange={(event) => set("isPrivate", event.target.checked)}
            className="size-4 accent-pink-dark"
          />
          仅双方可见（访客看不到）
        </label>
      </div>

      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <div>
        <Button type="submit" disabled={busy} className="rounded-full px-5">
          {busy ? "正在发布…" : "发布心愿"}
        </Button>
        <span className="ml-3 text-xs text-muted-foreground">
          发布之后不能改，也不能删。
        </span>
      </div>
    </form>
  );
}
