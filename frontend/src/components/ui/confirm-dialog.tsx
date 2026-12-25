"use client";

import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** 说清楚这一步会发生什么、能不能撤回。 */
  description: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** 危险操作（删除、不可撤回的）用 destructive：确认按钮是红的，旁边带一个警示图标。 */
  tone?: "default" | "destructive";
  /** 确认之后正在忙的那段时间，按钮上显示的字；不给就不变。 */
  busyText?: string;
  /** 调用方在忙的时候为 true：确认按钮禁用，对话框也关不掉。 */
  busy?: boolean;
  onConfirm: () => void;
};

/**
 * 后台里统一用的确认框：删除、不可撤回的操作之前问一句。
 *
 * 焦点会落在对话框里，关掉之后回到刚才点的那个按钮上（这两样由底层的对话框负责）。
 * 这里不自己发请求：onConfirm 只负责开始，成不成功、关不关都由调用方决定。
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText = "确定",
  cancelText = "取消",
  tone = "default",
  busyText,
  busy = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // 正在删的时候不许关：关掉之后调用方就收不到结果了。
        if (busy) return;
        onOpenChange(next);
      }}
    >
      {/* 正在忙的时候右上角的关闭按钮也收起来：它不走下面的 onOpenChange。 */}
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-left">
            {tone === "destructive" && (
              <span
                className="grid size-8 shrink-0 place-items-center rounded-full bg-destructive/10 text-destructive"
                aria-hidden="true"
              >
                <TriangleAlert className="size-4" />
              </span>
            )}
            {title}
          </DialogTitle>
          <DialogDescription className="text-left leading-relaxed">
            {description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} disabled={busy}>
            {cancelText}
          </DialogClose>
          <Button
            variant={tone === "destructive" ? "destructive" : "default"}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy && busyText ? busyText : confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
