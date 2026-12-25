import { ApiError } from "@/lib/api-error";
import { prepareImage } from "./image-tools";

export type UploadReport = {
  /** 传上去几张。 */
  uploaded: number;
  /** 第一处失败的原因；都成功就是 null。 */
  failure: string | null;
  /** 按先后顺序，每张传上去之后的地址。 */
  urls: string[];
  /** 给人看的总结，和旧版同一套说法。 */
  summary: string;
};

export type UploadRunner = {
  /** 真正把一个（已经处理过的）文件传上去，返回地址；要报进度就调第二个参数。 */
  upload: (file: File, onProgress: (ratio: number) => void) => Promise<string>;
  /** 每传成功一张就回调一次（比如把它插进正文）。 */
  onUploaded?: (url: string, file: File) => void;
  /** 整批的进度：0 到 1，label 是给人看的那句话。 */
  onProgress?: (ratio: number, label: string) => void;
};

function reason(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "图片处理失败。";
}

/**
 * 一张一张地传：服务端一次只收一张，而且这样进度是准的，坏了也知道坏在第几张。
 * 有一张传不上去也不停下，剩下的接着传。
 */
export async function uploadImages(
  files: readonly File[],
  { upload, onUploaded, onProgress }: UploadRunner,
): Promise<UploadReport> {
  const total = files.length;
  const urls: string[] = [];
  let uploaded = 0;
  let failure: string | null = null;

  const report = (ratio: number, label: string) =>
    onProgress?.(Math.min(1, Math.max(0, ratio)), label);

  for (let index = 0; index < total; index++) {
    const file = files[index];
    const label =
      total > 1 ? `正在上传第 ${index + 1} / ${total} 张…` : "正在上传…";
    report(index / total, label);

    let url: string;
    try {
      const prepared = await prepareImage(file);
      url = await upload(prepared, (ratio) =>
        report((index + ratio) / total, label),
      );
    } catch (error) {
      failure ??= reason(error);
      continue;
    }

    uploaded += 1;
    urls.push(url);
    onUploaded?.(url, file);
  }

  report(1, "");

  const summary = failure
    ? uploaded > 0
      ? `已上传 ${uploaded} 张，其余上传失败：${failure}`
      : failure
    : total > 1
      ? `${uploaded} 张图片都传上去了。`
      : "图片已上传。";

  return { uploaded, failure, urls, summary };
}
