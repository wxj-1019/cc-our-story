import type { MediaUploaded, MarkdownPreview } from "@/lib/api-types";
import { apiSend, apiUpload } from "@/lib/client-api";

/** 把一张图传进图片库，返回它的地址。 */
export function uploadToLibrary(
  file: File,
  onProgress: (ratio: number) => void,
): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  return apiUpload<MediaUploaded>("/api/v1/admin/media", form, {
    onProgress,
  }).then((result) => result.url);
}

/** 让服务端把 Markdown 渲染成 HTML（图片地址已经换成带尺寸的版本）。 */
export function renderPreview(content: string): Promise<string> {
  return apiSend<MarkdownPreview>("/api/v1/admin/markdown/preview", {
    content,
  }).then((result) => result.html);
}

/** 选文件的窗口里只列这些格式；HEIC 选进来以后会在浏览器里转成 JPEG。 */
export const IMAGE_ACCEPT =
  "image/jpeg,image/png,image/gif,image/webp,image/avif,image/heic,image/heif";
