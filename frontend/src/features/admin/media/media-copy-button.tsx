"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

type CopyStatus = "idle" | "copied" | "failed" | "unavailable";

/** 复制后台图片地址； Clipboard 不可用或被拒绝时留在原按钮上给出手动复制的办法。 */
export function MediaCopyButton({ url }: { url: string }) {
  const [status, setStatus] = useState<CopyStatus>("idle");

  async function copyAddress() {
    if (!navigator.clipboard?.writeText) {
      setStatus("unavailable");
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  const message =
    status === "copied"
      ? "地址已复制。"
      : status === "failed"
        ? "复制失败，请打开原图后复制地址。"
        : status === "unavailable"
          ? "当前浏览器不支持自动复制，请打开原图后复制地址。"
          : "";

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={() => void copyAddress()}
      >
        {status === "copied" ? (
          <Check className="size-3.5" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
        复制地址
      </Button>
      <span
        role="status"
        aria-live="polite"
        className={
          status === "failed" || status === "unavailable"
            ? "max-w-40 text-xs leading-relaxed text-destructive"
            : "max-w-40 text-xs leading-relaxed text-muted-foreground"
        }
      >
        {message}
      </span>
    </div>
  );
}
