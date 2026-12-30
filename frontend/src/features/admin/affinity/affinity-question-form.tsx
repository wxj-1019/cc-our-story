"use client";

import { Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { UnsavedGuard } from "@/features/admin/unsaved-guard";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { AffinityQuestionSaved } from "@/lib/api-types";
import {
  questionSchema,
  splitOptions,
  TYPE_OPTIONS,
  type QuestionValues,
} from "./affinity-question-schema";

const fieldClass =
  "mt-2 min-h-11 w-full rounded-2xl border border-border bg-background px-4 py-3 text-base leading-relaxed outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink disabled:cursor-not-allowed disabled:opacity-60 md:text-sm";

/** 出一道心有灵犀的题。创建即封存，之后不能改也不能删，所以把这句话写在按钮旁边。 */
export function AffinityQuestionForm({ categories }: { categories: string[] }) {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<QuestionValues>({
    resolver: zodResolver(questionSchema),
    defaultValues: {
      text: "",
      category: categories[0] ?? "",
      type: "singleChoice",
      options: "",
    },
  });
  const type = useWatch({ control, name: "type" });
  const open = type === "openEnded";

  async function submit(values: QuestionValues) {
    setFailure(null);
    try {
      await apiSend<AffinityQuestionSaved>("/api/v1/admin/affinity/questions", {
        text: values.text,
        category: values.category,
        type: values.type,
        options: open ? [] : splitOptions(values.options),
      });
      toast.success("题目已创建并经封存");
      router.push("/admin/affinity");
    } catch (cause) {
      if (cause instanceof ApiError) {
        for (const [field, message] of Object.entries(cause.fields)) {
          setError(field as keyof QuestionValues, { type: "server", message });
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
        onSubmit={handleSubmit(submit)}
        className="mt-8 max-w-3xl"
        data-js-only=""
      >
        <label className="block text-sm font-medium">
          题目
          <textarea
            {...register("text")}
            rows={3}
            maxLength={300}
            placeholder="比如：周末的早上，你更想怎么过？"
            className={fieldClass}
          />
        </label>
        {errors.text && (
          <p className="mt-1 text-sm text-destructive">{errors.text.message}</p>
        )}

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            分类
            <select {...register("category")} className={fieldClass}>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </label>
          {errors.category && (
            <p className="mt-1 text-sm text-destructive">
              {errors.category.message}
            </p>
          )}
        </div>

        <fieldset className="mt-6">
          <legend className="text-sm font-medium">题型</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {TYPE_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`flex cursor-pointer flex-col gap-1 rounded-2xl border px-4 py-3 text-sm ${
                  type === option.value
                    ? "border-pink bg-pink-softer"
                    : "border-border bg-card"
                }`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    value={option.value}
                    {...register("type")}
                    className="size-4 accent-pink-dark"
                  />
                  {option.label}
                </span>
                <span className="pl-6 text-xs text-muted-foreground">
                  {option.note}
                </span>
              </label>
            ))}
          </div>
          {errors.type && (
            <p className="mt-1 text-sm text-destructive">
              {errors.type.message}
            </p>
          )}
        </fieldset>

        <label className="mt-6 block text-sm font-medium">
          选项（每行一个）
          <textarea
            {...register("options")}
            rows={5}
            maxLength={1000}
            disabled={open}
            placeholder={"睡到自然醒，再一起做顿早午餐\n早点出门，去江边走一圈"}
            className={fieldClass}
          />
        </label>
        <p className="mt-1 text-xs text-muted-foreground">
          {open
            ? "开放题不需要设置选项，由对方自己写一段话。"
            : "单选题和多选题请填写 2 到 8 个不重复选项，重复的会自动去掉。"}
        </p>
        {errors.options && (
          <p className="mt-1 text-sm text-destructive">
            {errors.options.message}
          </p>
        )}

        {failure && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {failure}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={isSubmitting}
            className="rounded-full px-5"
          >
            {isSubmitting ? "正在创建…" : "创建并封存"}
          </Button>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Lock className="size-3.5" aria-hidden="true" />
            创建后不能修改，也不能删除
          </p>
        </div>
      </form>
    </UnsavedGuard>
  );
}
