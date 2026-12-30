"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type {
  Ack,
  AtmosphereMemberData,
  AtmosphereProbeData,
  AtmosphereTopicData,
} from "@/lib/api-types";

/** 每个角色的试写、复制和删除。试写不写进评论区；要真写一次再说。 */
export function MemberActions({
  member,
  topics,
}: {
  member: AtmosphereMemberData;
  topics: AtmosphereTopicData[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [probe, setProbe] = useState<AtmosphereProbeData | null>(null);
  const [topicId, setTopicId] = useState(0);
  const [persist, setPersist] = useState(false);

  async function call(path: string, body: unknown, onDone?: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      await apiSend<Ack>(path, body);
      onDone?.();
      router.refresh();
    } catch (cause) {
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await apiSend<AtmosphereProbeData>(
        `/api/v1/admin/atmosphere/members/${member.id}/test`,
        {
          topicId,
          persist,
        },
      );
      setProbe(result);
      if (result.ok) toast.success("试写完成");
    } catch (cause) {
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 items-center gap-1 text-xs text-muted-foreground">
          话题
          <select
            value={topicId}
            onChange={(event) => setTopicId(Number(event.target.value))}
            className="min-h-11 rounded-lg border border-border bg-background px-2 py-1 text-base md:text-sm"
          >
            <option value={0}>最近发布的一条</option>
            {topics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.title}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-1 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={persist}
            onChange={(event) => setPersist(event.target.checked)}
            className="size-3.5 accent-pink-dark"
          />
          写进评论区
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void test()}
          className="rounded-full"
        >
          {busy ? "正在试写…" : "试写一次"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() =>
            void call(
              `/api/v1/admin/atmosphere/members/${member.id}/duplicate`,
              {},
            )
          }
          className="rounded-full"
        >
          复制
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => setDeleting(true)}
          className="rounded-full text-destructive"
        >
          删除
        </Button>
      </div>

      {probe && (
        <section
          aria-live="polite"
          className="mt-3 rounded-2xl bg-surface-soft p-3 text-xs leading-relaxed"
        >
          <p>{probe.message}</p>
          {probe.text && <p className="mt-1">{probe.text}</p>}
        </section>
      )}

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="删除角色"
        description={`确定删除「${member.name}」吗？它留过的话都还在，只是往后不再开口。`}
        confirmText="删除"
        tone="destructive"
        busy={busy}
        onConfirm={() => {
          setDeleting(false);
          void call(`/api/v1/admin/atmosphere/members/${member.id}/delete`, {});
        }}
      />
    </div>
  );
}
