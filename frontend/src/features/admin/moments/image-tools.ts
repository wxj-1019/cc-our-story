/**
 * 后台插图用的几样小工具：认出 iPhone 原图、把它转成 JPEG、算文件大小。
 * 旧的 admin.js 里那一套搬过来，拆成能单独测的函数。
 */

/** 服务端只收 jpg、png、gif、webp、avif；iPhone 拍的 HEIC 得先在浏览器里转成 JPEG。 */
export function isHeic(file: { name: string; type: string }): boolean {
  return (
    /\.(heic|heif)$/i.test(file.name) ||
    /^image\/(heic|heif)\b/i.test(file.type)
  );
}

const HEIC_MESSAGE =
  "这张 iPhone 原图在当前浏览器里无法转换，请先在手机相册中导出为 JPG，或改用 Safari 上传。";

type Decoded = ImageBitmap | HTMLImageElement;

/** 先试 createImageBitmap，不行再退回用 <img> 解码。 */
async function decodeImage(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // 有的浏览器不按文件类型解码，继续试 <img>。
    }
  }

  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("图片解码失败"));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 画到画布上再导出 JPEG（质量 0.9，和旧版一致）。 */
export async function toJpeg(file: File): Promise<File> {
  const image = await decodeImage(file);
  const canvas = document.createElement("canvas");
  const width =
    image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const height =
    image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("画布不可用");
  context.drawImage(image, 0, 0);
  if ("close" in image && typeof image.close === "function") image.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.9),
  );
  if (!blob) throw new Error("JPEG 编码失败");

  const name = file.name.replace(/\.(heic|heif)$/i, "") + ".jpg";
  return new File([blob], name, {
    type: "image/jpeg",
    lastModified: file.lastModified,
  });
}

/** 上传前该做的处理：不是 HEIC 就原样返回，是的话转成 JPEG；转不了给一句能照着做的提示。 */
export async function prepareImage(file: File): Promise<File> {
  if (!isHeic(file)) return file;
  try {
    return await toJpeg(file);
  } catch {
    throw new Error(HEIC_MESSAGE);
  }
}

/**
 * 把一张图插进正文：插在光标所在那一行的末尾（光标从没落进过正文，就接在最后），
 * 前后各空出一行，免得和两边的字挤成一段。
 * 返回新的正文和插入之后光标该在的位置。
 */
export function insertImage(
  content: string,
  caret: number | null,
  url: string,
): { content: string; caret: number } {
  const length = content.length;
  let at = length;
  if (caret !== null) {
    const clamped = Math.min(Math.max(caret, 0), length);
    const lineEnd = content.indexOf("\n", clamped);
    at = lineEnd === -1 ? length : lineEnd;
  }

  const before = content.slice(0, at);
  const after = content.slice(at);
  const head =
    before.length === 0 || before.endsWith("\n\n")
      ? ""
      : before.endsWith("\n")
        ? "\n"
        : "\n\n";
  const tail =
    after.length === 0 || after.startsWith("\n\n")
      ? ""
      : after.startsWith("\n")
        ? "\n"
        : "\n\n";
  const image = `![图片](${url})`;

  // 光标放在图片后面：前面补的空行要算进去，后面补的不算。
  return {
    content: before + head + image + tail + after,
    caret: at + head.length + image.length,
  };
}

export function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
