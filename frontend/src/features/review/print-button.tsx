"use client";

import { Printer } from "lucide-react";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";

/**
 * 「打印 / 保存 PDF」：调浏览器的打印对话框。
 * 没有脚本时这个按钮点了没反应，所以没有脚本就不显示（页面上另有一句按 Ctrl+P 的提示）。
 */
export function PrintButton() {
  return (
    <button
      type="button"
      data-js-only=""
      onClick={() => window.print()}
      className={cn(
        buttonVariants({ variant: "outline", className: "rounded-full" }),
      )}
    >
      <Printer className="size-4" aria-hidden="true" />
      打印 / 保存 PDF
    </button>
  );
}
