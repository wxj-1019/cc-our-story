"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { ShopActionData, ShopPresetData } from "@/lib/api-types";

const fieldClass =
  "mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm";

function fieldState(name: string, error?: string) {
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `shop-${name}-error` : undefined,
  };
}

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
  const [confirming, setConfirming] = useState(false);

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

  function requestPublish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    setErrors({});
    if (!values.title.trim()) {
      setErrors({ title: "心愿得有个名字哦~" });
      return;
    }
    setConfirming(true);
  }

  async function publish() {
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
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={requestPublish} className="mt-8 grid gap-5" data-js-only="">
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
          {...fieldState("title", errors.title)}
          value={values.title}
          onChange={(event) => set("title", event.target.value)}
          maxLength={60}
          className={fieldClass}
        />
        {errors.title && (
          <span
            id="shop-title-error"
            className="mt-1 block text-xs text-destructive"
          >
            {errors.title}
          </span>
        )}
      </label>

      <label className="block text-sm font-medium">
        心愿描述
        <textarea
          {...fieldState("description", errors.description)}
          rows={3}
          maxLength={300}
          value={values.description}
          onChange={(event) => set("description", event.target.value)}
          className={fieldClass}
        />
        {errors.description && (
          <span
            id="shop-description-error"
            className="mt-1 block text-xs text-destructive"
          >
            {errors.description}
          </span>
        )}
      </label>

      <label className="block text-sm font-medium">
        封面图片地址（可留空）
        <input
          {...fieldState("coverUrl", errors.coverUrl)}
          value={values.coverUrl}
          onChange={(event) => set("coverUrl", event.target.value)}
          maxLength={500}
          className={fieldClass}
        />
        {errors.coverUrl && (
          <span
            id="shop-coverUrl-error"
            className="mt-1 block text-xs text-destructive"
          >
            {errors.coverUrl}
          </span>
        )}
      </label>

      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block text-sm font-medium">
          兑换需要的心意
          <input
            {...fieldState("price", errors.price)}
            type="number"
            min={1}
            max={99999}
            value={values.price}
            onChange={(event) => set("price", event.target.value)}
            className={fieldClass}
          />
          {errors.price && (
            <span
              id="shop-price-error"
              className="mt-1 block text-xs text-destructive"
            >
              {errors.price}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          上架天数
          <input
            {...fieldState("listingDays", errors.listingDays)}
            type="number"
            min={1}
            max={3650}
            value={values.listingDays}
            onChange={(event) => set("listingDays", event.target.value)}
            className={fieldClass}
          />
          {errors.listingDays && (
            <span
              id="shop-listingDays-error"
              className="mt-1 block text-xs text-destructive"
            >
              {errors.listingDays}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          兑换后有效天数
          <input
            {...fieldState("validDays", errors.validDays)}
            type="number"
            min={1}
            max={3650}
            value={values.validDays}
            onChange={(event) => set("validDays", event.target.value)}
            className={fieldClass}
          />
          {errors.validDays && (
            <span
              id="shop-validDays-error"
              className="mt-1 block text-xs text-destructive"
            >
              {errors.validDays}
            </span>
          )}
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          核销方式
          <select
            {...fieldState("redeemMode", errors.redeemMode)}
            value={values.redeemMode}
            onChange={(event) => set("redeemMode", event.target.value)}
            className={fieldClass}
          >
            <option value="mutualConfirm">双方确认</option>
            <option value="instant">立即使用</option>
          </select>
          {errors.redeemMode && (
            <span
              id="shop-redeemMode-error"
              className="mt-1 block text-xs text-destructive"
            >
              {errors.redeemMode}
            </span>
          )}
        </label>
        <label className="flex min-h-11 items-center gap-2 self-end text-sm">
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
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="确认发布这件心愿？"
        description={
          <>
            <p>
              「{values.title}」需要 {values.price} 心意，上架{" "}
              {values.listingDays} 天，兑换后 {values.validDays} 天内有效。
            </p>
            <p>
              核销方式：
              {values.redeemMode === "mutualConfirm" ? "双方确认" : "立即使用"}
              。发布之后不能修改，也不能删除。
            </p>
          </>
        }
        confirmText="确认发布"
        busyText="正在发布…"
        busy={busy}
        onConfirm={() => void publish()}
      />
    </form>
  );
}
