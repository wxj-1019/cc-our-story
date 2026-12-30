"use client";

import { CalendarHeart, CircleCheck, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { CycleCurrentData, CycleWriteData } from "@/lib/api-types";

type Action = "start" | "end" | "create";

const fieldClass =
  "min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm";

type Form = { startDate: string; endDate: string; note: string };

/**
 * 「今天开始」「今天结束」「补记一次」。
 * 每次提交都带着一个幂等键：点重了、或者页面重发了，后端都只写一次。
 * 后端觉得这次登记可疑时先要求确认，确认了再用同一个幂等键提交一次。
 */
export function CycleRecordActions({ current }: { current: CycleCurrentData }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Action | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<Form>({
    startDate: "",
    endDate: "",
    note: "",
  });
  // 幂等键跟「这一次登记」走，不用 React state：点了「今天开始」马上就要用它，等不到重渲染。
  const requestKey = useRef("");
  const [failure, setFailure] = useState<string | null>(null);

  function message(cause: unknown): string {
    return cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE;
  }

  function status(cause: unknown): string {
    if (
      cause instanceof ApiError &&
      cause.data &&
      typeof cause.data === "object"
    ) {
      return (cause.data as { status?: string }).status ?? "";
    }
    return "";
  }

  async function write(action: Action, confirmSuspicious: boolean) {
    setBusy(action);
    setFailure(null);
    try {
      if (action === "end") {
        await apiSend<CycleWriteData>("/api/v1/cycles/end", {});
      } else if (action === "start") {
        await apiSend<CycleWriteData>("/api/v1/cycles/start", {
          requestKey: requestKey.current,
          confirmSuspicious,
        });
      } else {
        await apiSend<CycleWriteData>("/api/v1/cycles/records", {
          ...form,
          requestKey: requestKey.current,
          confirmSuspicious,
        });
      }
      toast.success(
        action === "end"
          ? "本次花信已完整记录，双方可以随时查看。"
          : action === "start"
            ? "开始日期已记下，接下来的变化也可以由两个人共同补充。"
            : "完整记录已保存，双方可以随时查看。",
      );
      setCreateOpen(false);
      router.refresh();
    } catch (cause) {
      if (status(cause) === "requiresConfirmation") {
        // 后端觉得这次登记可疑（和已有记录重叠、间隔反常）：先问一句，再由人决定要不要保存
        setWarning(message(cause));
      } else {
        const text = message(cause);
        setFailure(text);
        toast.error(text);
      }
    } finally {
      setBusy(null);
    }
  }

  function openCreate() {
    requestKey.current = crypto.randomUUID();
    setForm({ startDate: "", endDate: "", note: "" });
    setFailure(null);
    setCreateOpen(true);
  }

  async function submitCreate(event: FormEvent) {
    event.preventDefault();
    if (!form.startDate) {
      setFailure("请填写开始日期。");
      return;
    }
    await write("create", false);
  }

  return (
    <div
      data-js-only=""
      className="mt-5 flex flex-wrap items-center justify-center gap-2"
    >
      {current.isActive ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy !== null}
          onClick={() => void write("end", false)}
          className="rounded-full"
        >
          <CircleCheck className="size-4" aria-hidden="true" />
          {busy === "end" ? "正在登记…" : "今天结束"}
        </Button>
      ) : (
        <Button
          type="button"
          disabled={busy !== null}
          onClick={() => {
            requestKey.current = crypto.randomUUID();
            void write("start", false);
          }}
          className="rounded-full"
        >
          <Plus className="size-4" aria-hidden="true" />
          {busy === "start" ? "正在登记…" : "今天开始"}
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={busy !== null}
        onClick={openCreate}
        className="rounded-full"
      >
        <CalendarHeart className="size-4" aria-hidden="true" />
        补记一次
      </Button>
      <noscript>
        <p className="noscript-note rounded-xl">
          登记和补充花信需要启用 JavaScript；已有的记录和月历可以直接阅读。
        </p>
      </noscript>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>补记一次花信</DialogTitle>
            <DialogDescription>
              结束日期留空表示这次还在进行中；两个人看到的是同一份记录。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitCreate} className="grid gap-3">
            <label className="grid gap-1 text-sm">
              开始日期
              <input
                type="date"
                value={form.startDate}
                onChange={(event) =>
                  setForm((old) => ({ ...old, startDate: event.target.value }))
                }
                className={fieldClass}
              />
            </label>
            <label className="grid gap-1 text-sm">
              结束日期（可留空）
              <input
                type="date"
                value={form.endDate}
                onChange={(event) =>
                  setForm((old) => ({ ...old, endDate: event.target.value }))
                }
                className={fieldClass}
              />
            </label>
            <label className="grid gap-1 text-sm">
              备注
              <textarea
                rows={3}
                maxLength={500}
                value={form.note}
                onChange={(event) =>
                  setForm((old) => ({ ...old, note: event.target.value }))
                }
                placeholder="这次有什么想记下的？"
                className={fieldClass}
              />
            </label>
            {failure && (
              <p role="alert" className="text-sm text-destructive">
                {failure}
              </p>
            )}
            <Button
              type="submit"
              disabled={busy !== null}
              className="rounded-full"
            >
              {busy === "create" ? "正在保存…" : "保存这次记录"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={warning !== null}
        onOpenChange={(open) => {
          if (!open) setWarning(null);
        }}
        title="请确认这次登记"
        description={
          warning ? `${warning} 请双方核对日期；确认无误后仍可继续保存。` : ""
        }
        confirmText="确认并保存"
        cancelText="返回核对"
        busy={busy !== null}
        busyText="正在保存…"
        onConfirm={() => {
          const action = form.startDate ? "create" : "start";
          setWarning(null);
          void write(action, true);
        }}
      />
    </div>
  );
}
