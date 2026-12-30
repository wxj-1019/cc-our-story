"use client";

import { ImagePlus, Loader2Icon } from "lucide-react";
import { useRef, useState } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";
import { useDropzone } from "react-dropzone";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { renderPreview, uploadToLibrary } from "./media-requests";
import { cn } from "cn";
import { insertImage } from "./image-tools";
import { uploadImages } from "./image-upload";

export type ComposerProps = {
  id: string;
  /** 表单库给正文那一栏的登记信息，原样铺到输入框上。 */
  registration: UseFormRegisterReturn;
  getContent: () => string;
  setContent: (content: string) => void;
  invalid?: boolean;
  /** 出错时念的那句话的 id。 */
  describedBy?: string;
  /** 上传开始、结束时各报一次：正在传的时候离开保护要算上它。 */
  onBusyChange?: (busy: boolean) => void;
  /** 测试时替换：真正的上传和预览请求。 */
  uploadRequest?: (
    file: File,
    onProgress: (ratio: number) => void,
  ) => Promise<string>;
  previewRequest?: (content: string) => Promise<string>;
};

const IMAGE_TYPES = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/gif": [".gif"],
  "image/webp": [".webp"],
  "image/avif": [".avif"],
  // iPhone 原图：服务端不收，上传前会在浏览器里转成 JPEG。
  "image/heic": [".heic"],
  "image/heif": [".heif"],
};

type Preview = {
  status: "loading" | "ready" | "failed";
  /** 这份预览对应哪一版正文：正文又改过的话，下次切过来要重新生成。 */
  for: string;
  html: string;
};

/**
 * 正文的 Markdown 组合器：编辑和预览两个页签，加一个拖进来就能传的上传区。
 * 传上去的图片直接插到光标所在的那一行；几张图一张一张传，有一张坏了不影响其余的。
 */
export function MarkdownComposer({
  id,
  registration,
  getContent,
  setContent,
  invalid = false,
  describedBy,
  onBusyChange,
  uploadRequest = uploadToLibrary,
  previewRequest = renderPreview,
}: ComposerProps) {
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [progress, setProgress] = useState<{
    ratio: number;
    label: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 被拒掉的文件单说一句，不和「传上去几张」抢同一行：混着选的时候两句都得看见。
  const [rejectedNotice, setRejectedNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const textarea = useRef<HTMLTextAreaElement | null>(null);
  // 光标在正文里的位置；从没点进过正文就是 null，图片接在最后。
  const caret = useRef<number | null>(null);
  // 预览请求的先后号：正文改了以后，旧请求回来也不能盖掉新的。
  const previewOrder = useRef(0);

  // 表单库也要拿到这个输入框（它要读值、放错误）：ref 和失焦都要接上它那份。
  const {
    ref: registerRef,
    onBlur: registerBlur,
    ...registrationRest
  } = registration;
  const attach = (node: HTMLTextAreaElement | null) => {
    textarea.current = node;
    registerRef(node);
  };

  // 鼠点、键盘移动光标、离开输入框都记一下位置；之后传完的图片就插在这附近。
  const rememberCaret = (element: HTMLTextAreaElement) => {
    caret.current = element.selectionEnd;
  };

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: IMAGE_TYPES,
    noClick: true,
    // 不然在正文里敲回车、空格会弹出选文件的窗口。
    noKeyboard: true,
    onDrop: (accepted, rejected) => {
      setRejectedNotice(
        rejected.length > 0
          ? "只能上传图片（JPG、PNG、GIF、WebP、AVIF、HEIC）。"
          : null,
      );
      void upload(accepted);
    },
  });

  function placeCaret(at: number) {
    const element = textarea.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(at, at);
  }

  async function upload(files: readonly File[]) {
    if (files.length === 0) return;
    setNotice(null);
    setUploading(true);
    onBusyChange?.(true);
    let lastCaret: number | null = null;
    try {
      const report = await uploadImages(files, {
        upload: (file, onProgress) => uploadRequest(file, onProgress),
        onUploaded(url) {
          const result = insertImage(getContent(), caret.current, url);
          setContent(result.content);
          caret.current = result.caret;
          lastCaret = result.caret;
        },
        onProgress: (ratio, label) => setProgress({ ratio, label }),
      });
      setProgress(null);
      if (report.uploaded === 0) {
        setNotice(report.failure ?? "图片上传失败。");
      } else if (report.failure) {
        setNotice(
          `已插入 ${report.uploaded} 张，其余上传失败：${report.failure}`,
        );
      } else {
        setNotice(
          report.uploaded > 1
            ? `${report.uploaded} 张图片都插进正文了。`
            : "图片已插入正文。",
        );
      }
    } finally {
      setProgress(null);
      setUploading(false);
      onBusyChange?.(false);
    }
    // 等正文换成新的再放光标。
    const at = lastCaret;
    if (at !== null) setTimeout(() => placeCaret(at), 0);
  }

  async function showPreview() {
    const content = getContent();
    if (preview?.status === "ready" && preview.for === content) return;
    const order = ++previewOrder.current;
    setPreview({ status: "loading", for: content, html: "" });
    try {
      const html = await previewRequest(content);
      if (previewOrder.current !== order) return;
      setPreview({ status: "ready", for: content, html });
    } catch {
      if (previewOrder.current !== order) return;
      setPreview({ status: "failed", for: content, html: "" });
    }
  }

  function changeTab(value: unknown) {
    const next = value === "preview" ? "preview" : "edit";
    setTab(next);
    if (next === "preview") void showPreview();
  }

  const selectImages = () => open();

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => changeTab(value)}
      className="gap-0 overflow-hidden rounded-2xl border border-border bg-card shadow-card-sm"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <TabsList aria-label="正文视图">
          <TabsTrigger value="edit" className="[@media(hover:none)]:px-3">
            编辑
          </TabsTrigger>
          <TabsTrigger value="preview" className="[@media(hover:none)]:px-3">
            预览
          </TabsTrigger>
        </TabsList>
        {tab === "edit" && (
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="[@media(hover:none)]:h-11"
              disabled={uploading}
              onClick={selectImages}
            >
              <ImagePlus className="size-4" aria-hidden="true" />
              选择图片
            </Button>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              也可以把图片拖进来
            </span>
          </div>
        )}
      </div>

      <TabsContent value="edit">
        <div
          {...getRootProps({
            noClick: true,
            noKeyboard: true,
          })}
          className={cn(
            "relative transition-shadow",
            isDragActive && "bg-primary/10 ring-3 ring-primary/30 ring-inset",
          )}
        >
          <input {...getInputProps()} />
          <Textarea
            id={id}
            rows={14}
            placeholder="写点什么…"
            className={cn(
              "field-sizing-content min-h-72 rounded-none border-0 bg-transparent px-4 py-3 text-[0.95rem] leading-7 focus-visible:ring-inset dark:bg-transparent",
              invalid && "border-destructive",
            )}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={describedBy}
            {...registrationRest}
            ref={attach}
            onClick={(event) => rememberCaret(event.currentTarget)}
            onKeyUp={(event) => rememberCaret(event.currentTarget)}
            onSelect={(event) => rememberCaret(event.currentTarget)}
            onBlur={(event) => {
              rememberCaret(event.currentTarget);
              registerBlur(event);
            }}
          />
          {isDragActive && (
            <p className="pointer-events-none absolute inset-0 grid place-items-center bg-primary/10 text-sm font-medium">
              松手，图片就放进正文了
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          {progress && (
            <div className="flex items-center gap-3">
              <span className="shrink-0 text-foreground tabular-nums">
                {progress.label}
              </span>
              <span
                role="progressbar"
                aria-label="上传进度"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress.ratio * 100)}
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted"
              >
                <span
                  className="block h-full rounded-full bg-primary transition-[width] duration-200"
                  style={{ width: `${Math.round(progress.ratio * 100)}%` }}
                />
              </span>
              <span className="shrink-0 tabular-nums">
                {Math.round(progress.ratio * 100)}%
              </span>
            </div>
          )}
          {rejectedNotice && (
            <p role="alert" className="text-destructive">
              {rejectedNotice}
            </p>
          )}
          <p role="status" aria-live="polite" className="min-h-4">
            {notice ??
              "支持 Markdown：**粗体**、# 小标题、- 列表。图片会插到光标所在的那一行。"}
          </p>
        </div>
      </TabsContent>

      <TabsContent value="preview" className="min-h-72 p-4 sm:p-6">
        {preview?.status === "loading" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            正在生成预览…
          </p>
        )}
        {preview?.status === "failed" && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-destructive">
              预览暂时生成不了，请稍后重试。
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void showPreview()}
            >
              重试
            </Button>
          </div>
        )}
        {preview?.status === "ready" &&
          (preview.html.trim() === "" ? (
            <p className="text-sm text-muted-foreground">
              还没有内容，先写点什么再看预览。
            </p>
          ) : (
            // 正文由服务端的 Markdig 渲染并消毒过，这里不再过第二套解析器。
            <div
              className="article-body"
              dangerouslySetInnerHTML={{ __html: preview.html }}
            />
          ))}
        {preview === null && (
          <p className="text-sm text-muted-foreground">正在生成预览…</p>
        )}
      </TabsContent>
    </Tabs>
  );
}
