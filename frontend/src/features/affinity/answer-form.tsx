"use client";

import { ArrowRight, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { AffinityToday, Ack } from "@/lib/api-types";

/**
 * 今天这一题的作答表单。只有还没答的人看得到它；交上去就不能改。
 * 提交成功后整页重新取数：可能刚好对方也答完了，那就直接是揭晓的样子。
 */
export function AnswerForm({ today }: { today: AffinityToday }) {
  const router = useRouter();
  const open = today.type === "openEnded";
  const multiple = today.type === "multipleChoice";
  const [selected, setSelected] = useState<number[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function toggle(index: number) {
    setSelected((current) =>
      multiple
        ? current.includes(index)
          ? current.filter((item) => item !== index)
          : [...current, index].sort((a, b) => a - b)
        : [index],
    );
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    // 先按题型在本地拦一道，免得白跑一趟；真正的把关在后端
    if (open ? text.trim().length === 0 : selected.length === 0) {
      setError("请先填写答案");
      return;
    }

    setError(null);
    setPending(true);
    try {
      await apiSend<Ack>("/api/v1/affinity/answers", {
        dailyQuestionId: today.dailyQuestionId,
        selectedOptionIndexes: selected,
        text: open ? text : null,
      });
      toast.success("答案已经提交啦，等两个人都完成后一起揭晓。");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
      setPending(false);
    }
  }

  return (
    // 答题全靠脚本：没有脚本时整张表单收起来（页头里那条只在禁用脚本时生效的样式），
    // 提示由旁边的 noscript 给，不摆一个点不动的表单。
    <form onSubmit={submit} className="mt-6" data-js-only="">
      {open ? (
        <div className="text-sm">
          <label htmlFor="affinity-open-answer" className="font-medium">
            写下你的回答
          </label>
          <textarea
            id="affinity-open-answer"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            rows={5}
            maxLength={1000}
            disabled={pending}
            aria-describedby="affinity-open-answer-hint"
            placeholder="把此刻真实的想法告诉 TA……"
            className="mt-2 min-h-11 w-full rounded-2xl border border-border bg-background px-4 py-3 text-base leading-relaxed outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink disabled:opacity-60 md:text-sm"
          />
          <p
            id="affinity-open-answer-hint"
            className="mt-1 text-xs text-muted-foreground"
          >
            最多 1000 字；双方提交后才会一起揭晓
          </p>
        </div>
      ) : (
        <fieldset disabled={pending}>
          <legend className="sr-only">{multiple ? "可选多项" : "单选"}</legend>
          <div className="grid gap-2.5">
            {today.options.map((option, index) => (
              <label
                key={option}
                className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-sm transition-colors ${
                  selected.includes(index)
                    ? "border-pink bg-pink-softer"
                    : "border-border bg-card hover:border-pink/60"
                }`}
              >
                <input
                  type={multiple ? "checkbox" : "radio"}
                  name="affinity-option"
                  value={index}
                  checked={selected.includes(index)}
                  onChange={() => toggle(index)}
                  className="size-4 shrink-0 accent-pink-dark"
                />
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-xs font-semibold text-muted-foreground"
                >
                  {String.fromCharCode(65 + index)}
                </span>
                <span className="min-w-0">{option}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="rounded-full px-5">
          {pending ? "正在提交…" : "提交我的答案"}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Lock className="size-3.5" aria-hidden="true" />
          提交后不能修改；在 TA 完成前，彼此都看不到答案
        </p>
      </div>
    </form>
  );
}
