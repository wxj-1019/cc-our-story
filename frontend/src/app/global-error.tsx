"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import "./globals.css";

/**
 * 连根布局都没能渲染时的最后一道兜底，例如后端没起来、取不到站点信息。
 * 它顶替根布局，所以 html 和 body 要自己写。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="zh-CN">
      <body>
        <main
          role="alert"
          className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center"
        >
          <h1 className="font-serif text-3xl leading-tight">小站暂时打不开</h1>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
            服务器开了会儿小差，请稍等片刻再试。
          </p>
          <Button onClick={() => reset()}>再试一次</Button>
        </main>
      </body>
    </html>
  );
}
