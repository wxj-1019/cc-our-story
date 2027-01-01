"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiGet, apiSend } from "@/lib/client-api";
import type { TarotReadingData, TarotReadingResponse } from "@/lib/api-types";
import styles from "./tarot-ritual.module.css";

/** 每隔几秒看一次写好没有；最多看几次（约两分钟），之后让页面自己刷新。 */
const POLL_EVERY_MS = 4000;
const POLL_LIMIT = 30;

type TarotAiPanelProps = {
  reading: TarotReadingData;
  aiEnabled: boolean;
};

/**
 * 一次占卜的 AI 解读。解读由后台任务写，页面请求从不直接调模型：
 * 排队中就隔几秒读一次记录，写好了自动出现；写失败可以重试；还没有安排过（没模型、或者当天额度用完）可以点一下安排。
 */
export function TarotAiPanel({ reading, aiEnabled }: TarotAiPanelProps) {
  const router = useRouter();
  const [status, setStatus] = useState(reading.aiStatus);
  const [text, setText] = useState(reading.aiText);
  const [writtenAt, setWrittenAt] = useState(reading.aiUpdatedAt);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [polls, setPolls] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (status !== "pending" || polls >= POLL_LIMIT) return;
    // 每一轮一个新的定时器：状态变了组件重渲染，effect 重新跑，定时器也重新排。
    timer.current = setTimeout(async () => {
      try {
        const result = await apiGet<TarotReadingResponse>(
          `/api/v1/tarot/readings/${reading.id}`,
        );
        setStatus(result.reading.aiStatus);
        setText(result.reading.aiText);
        setWrittenAt(result.reading.aiUpdatedAt);
        if (result.reading.aiStatus === "ready") router.refresh();
      } catch {
        // 网络不顺：这一轮不算，下一轮再看
      }
      setPolls((count) => count + 1);
    }, POLL_EVERY_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [status, polls, reading.id, router]);

  async function request() {
    setBusy(true);
    setFailure(null);
    try {
      const result = await apiSend<TarotReadingResponse>(
        `/api/v1/tarot/readings/${reading.id}/interpret`,
        {},
      );
      setStatus(result.reading.aiStatus);
      setText(result.reading.aiText);
      setWrittenAt(result.reading.aiUpdatedAt);
      setPolls(0);
    } catch (cause) {
      setFailure(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  if (status === "ready" && text) {
    return (
      <figure className={cn("mx-auto max-w-2xl", styles.aiFigure)}>
        <p role="status" className="sr-only">
          AI 解读已写好。
        </p>
        <blockquote
          className={cn(
            "border-l-2 border-pink/40 pl-4 text-sm leading-7 text-foreground",
            styles.aiBlockquote,
          )}
        >
          {text}
        </blockquote>
        {writtenAt && (
          <figcaption
            className={cn(
              "mt-2 pl-4 text-xs text-muted-foreground",
              styles.aiMeta,
            )}
          >
            {writtenAt} 写好
          </figcaption>
        )}
      </figure>
    );
  }

  if (status === "pending") {
    return (
      <div className={cn("mx-auto max-w-2xl", styles.aiPending)} role="status">
        <div className="tarot-ai-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p className="mt-3 text-center text-xs text-muted-foreground">
          {polls >= POLL_LIMIT
            ? "解读还在写，过一会儿刷新页面看看。"
            : "AI 解读正在写，写好后会自动出现在这里。"}
        </p>
        {polls >= POLL_LIMIT && (
          <div className="mt-3 text-center">
            <Button variant="ghost" size="sm" onClick={() => setPolls(0)}>
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
              再等等
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (!aiEnabled) return null;

  return (
    <div className="text-center">
      <p className="text-xs text-muted-foreground">
        {status === "failed"
          ? "这一次没有写成解读，牌义不受影响。"
          : "还没有为这次占卜写过解读。"}
      </p>
      <Button
        variant="outline"
        size="sm"
        className="mt-3 rounded-full text-pink-dark"
        onClick={request}
        disabled={busy}
      >
        <Sparkles data-icon="inline-start" aria-hidden="true" />
        {busy
          ? "正在安排…"
          : status === "failed"
            ? "再试一次"
            : "写一段 AI 解读"}
      </Button>
      {failure && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {failure}
        </p>
      )}
    </div>
  );
}
