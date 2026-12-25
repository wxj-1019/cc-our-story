"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { PresetSaved } from "@/lib/api-types";

const fieldClass =
  "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink/30";

/** 新建一个心愿预设：只影响之后的发布表单，不动已经发出去的心愿。 */
export function PresetForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [redeemMode, setRedeemMode] = useState("mutualConfirm");
  const [sortOrder, setSortOrder] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setError("请填写心愿名称");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await apiSend<PresetSaved>("/api/v1/admin/shop/presets", {
        title,
        description,
        coverUrl,
        redeemMode,
        sortOrder: Number(sortOrder),
      });
      toast.success("预设已经建好了。");
      setTitle("");
      setDescription("");
      setCoverUrl("");
      setSortOrder("0");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-5 grid gap-3 rounded-2xl border border-border bg-surface-soft p-4"
      data-js-only=""
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          心愿名称
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={60}
            required
            className={fieldClass}
          />
        </label>
        <label className="grid gap-1 text-sm">
          排序值
          <input
            type="number"
            min={0}
            max={9999}
            value={sortOrder}
            onChange={(event) => setSortOrder(event.target.value)}
            className={fieldClass}
          />
        </label>
      </div>
      <label className="grid gap-1 text-sm">
        心愿描述
        <textarea
          rows={2}
          maxLength={300}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className={fieldClass}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          封面图片地址（可留空）
          <input
            value={coverUrl}
            onChange={(event) => setCoverUrl(event.target.value)}
            maxLength={500}
            className={fieldClass}
          />
        </label>
        <label className="grid gap-1 text-sm">
          核销方式
          <select
            value={redeemMode}
            onChange={(event) => setRedeemMode(event.target.value)}
            className={fieldClass}
          >
            <option value="mutualConfirm">双方确认</option>
            <option value="instant">立即使用</option>
          </select>
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button
          type="submit"
          size="sm"
          disabled={busy}
          className="rounded-full"
        >
          {busy ? "正在保存…" : "新建预设"}
        </Button>
      </div>
    </form>
  );
}
