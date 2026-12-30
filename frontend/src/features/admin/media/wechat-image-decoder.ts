/**
 * 微信导入用的独立图片解码器（纯本地 Node + Playwright 浏览器，无上传/凭据逻辑）。
 *
 * - sniffImageFormat：只看 magic bytes（不信任扩展名或 MIME/File.type）
 * - createBrowserImageDecoder：动态 import playwright 的 chromium（默认 msedge、headless），
 *   单个空白 page + 单个 file input，用 setInputFiles 读本地路径：
 *   - validate：先 sniff 文件头，再用 createImageBitmap 真实解码并 close bitmap，返回 sniff 格式
 *   - convertHeic：createImageBitmap + canvas 转 image/jpeg（质量 0.92），wx 独占写入 tempDir/fileName
 */

import fs from "node:fs/promises";
import path from "node:path";
import type { Browser, Page } from "playwright";

export type DecodedImageFormat =
  "jpeg" | "png" | "gif" | "webp" | "avif" | "heic";

export interface WechatImageDecoder {
  validate(filePath: string): Promise<string>;
  convertHeic(
    sourcePath: string,
    context: { tempDir: string; fileName: string },
  ): Promise<string>;
  close(): Promise<void>;
}

export interface BrowserImageDecoderOptions {
  channel?: string;
  headless?: boolean;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const AVIF_BRANDS: ReadonlySet<string> = new Set(["avif", "avis"]);
const HEIC_BRANDS: ReadonlySet<string> = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
]);

const JPG_SUFFIX = ".jpg";
const UNSAFE_FILENAME_CHARS = /[\x00-\x1f<>:"/\\|?*]/;
const FILE_INPUT_SELECTOR = 'input[type="file"]';
const HEADER_READ_BYTES = 64 * 1024;
const JPEG_QUALITY = 0.92;

function matchesAscii(
  bytes: Uint8Array,
  offset: number,
  text: string,
): boolean {
  if (offset < 0 || offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function readBrand4(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

/**
 * 仅按文件头 magic bytes 识别图片格式；短输入、截断的 brand 或伪造 box 一律返回 null。
 */
export function sniffImageFormat(bytes: Uint8Array): DecodedImageFormat | null {
  if (!bytes || typeof bytes.length !== "number" || bytes.length === 0) {
    return null;
  }

  // JPEG: FF D8 FF
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "jpeg";
  }

  // PNG: 完整 8 字节签名
  if (bytes.length >= PNG_SIGNATURE.length) {
    let isPng = true;
    for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
      if (bytes[i] !== PNG_SIGNATURE[i]) {
        isPng = false;
        break;
      }
    }
    if (isPng) return "png";
  }

  // GIF87a / GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "gif";
  }

  // RIFF....WEBP（RIFF 在 0，WEBP 在 8）
  if (
    bytes.length >= 12 &&
    matchesAscii(bytes, 0, "RIFF") &&
    matchesAscii(bytes, 8, "WEBP")
  ) {
    return "webp";
  }

  // ISO BMFF ftyp：32 位 size(4) + 'ftyp'(4) + major brand(4) + minor version(4) = 16 字节起
  if (bytes.length >= 16 && matchesAscii(bytes, 4, "ftyp")) {
    const boxSize =
      bytes[0] * 0x1000000 + (bytes[1] << 16) + (bytes[2] << 8) + bytes[3];
    // 小于 16 的 size（含 0、1=largesize）对标准 ftyp 是伪造/异常头
    if (boxSize < 16) return null;
    // 兼容只传入文件头片段的情况：box 声明 size 可以大于已读字节数，但绝不读越界字节
    const limit = Math.min(boxSize, bytes.length);
    const brands: string[] = [readBrand4(bytes, 8)];
    for (let offset = 16; offset + 4 <= limit; offset += 4) {
      brands.push(readBrand4(bytes, offset));
    }
    // AVIF 容器常同时带 mif1 兼容 brand，必须先判 AVIF
    if (brands.some((brand) => AVIF_BRANDS.has(brand))) return "avif";
    if (brands.some((brand) => HEIC_BRANDS.has(brand))) return "heic";
  }

  return null;
}

/**
 * 判断是否为安全的 .jpg basename（无路径分隔符/盘符/控制字符，stem 非空且不是 . 或 ..）。
 */
export function isSafeJpgFileName(fileName: unknown): fileName is string {
  if (typeof fileName !== "string") return false;
  if (!fileName.endsWith(JPG_SUFFIX)) return false;
  const stem = fileName.slice(0, -JPG_SUFFIX.length);
  if (stem.length === 0 || stem === "." || stem === "..") return false;
  if (fileName.includes("/") || fileName.includes("\\")) return false;
  if (UNSAFE_FILENAME_CHARS.test(fileName)) return false;
  if (path.basename(fileName) !== fileName) return false;
  if (path.win32.basename(fileName) !== fileName) return false;
  return true;
}

function isSameResolvedPath(a: string, b: string): boolean {
  const resolvedA = path.resolve(a);
  const resolvedB = path.resolve(b);
  if (process.platform === "win32") {
    return resolvedA.toLowerCase() === resolvedB.toLowerCase();
  }
  return resolvedA === resolvedB;
}

/**
 * 计算受保护的 HEIC 输出绝对路径：校验 fileName、tempDir，并拒绝与源路径相同。
 */
export function resolveHeicOutputPath(
  sourcePath: string,
  tempDir: string,
  fileName: string,
): string {
  if (typeof sourcePath !== "string" || sourcePath.trim().length === 0) {
    throw new Error("HEIC 源文件路径无效");
  }
  if (typeof tempDir !== "string" || tempDir.trim().length === 0) {
    throw new Error("HEIC 输出目录 tempDir 无效");
  }
  if (!isSafeJpgFileName(fileName)) {
    throw new Error(
      `HEIC 输出文件名不安全（必须是以 .jpg 结尾的安全 basename）：${String(fileName)}`,
    );
  }
  const outputPath = path.resolve(tempDir, fileName);
  if (isSameResolvedPath(sourcePath, outputPath)) {
    throw new Error(
      `HEIC 输出路径与源文件路径相同，拒绝覆盖源文件：${sourcePath}`,
    );
  }
  return outputPath;
}

/** 只取错误第一行原因（不含浏览器堆栈与任何文件内容）。 */
function shortReason(error: unknown): string {
  const raw =
    error instanceof Error && error.message
      ? error.message
      : typeof error === "string"
        ? error
        : "未知原因";
  const firstLine = raw.split(/\r?\n/, 1)[0]?.trim() || "未知原因";
  return firstLine.slice(0, 300);
}

/** 只读方式打开源文件读取文件头用于 sniff，绝不写源文件。 */
async function readFileHeader(filePath: string): Promise<Uint8Array> {
  const handle = await fs.open(filePath, "r");
  try {
    const buffer = new Uint8Array(HEADER_READ_BYTES);
    let offset = 0;
    while (offset < HEADER_READ_BYTES) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        HEADER_READ_BYTES - offset,
        offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    return buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

async function resetFileInput(page: Page): Promise<void> {
  try {
    await page.evaluate((selector: string) => {
      const input = document.querySelector<HTMLInputElement>(selector);
      if (input) input.value = "";
    }, FILE_INPUT_SELECTOR);
  } catch {
    // 清理 input 失败不影响原始错误抛出
  }
}

/**
 * 创建独立浏览器图片解码器。动态加载现有 playwright 依赖的 chromium。
 */
export async function createBrowserImageDecoder(
  options?: BrowserImageDecoderOptions,
): Promise<WechatImageDecoder> {
  const { chromium } = await import("playwright");
  const browser: Browser = await chromium.launch({
    channel: options?.channel ?? "msedge",
    headless: options?.headless ?? true,
  });

  let page: Page;
  try {
    page = await browser.newPage();
    await page.setContent('<input type="file" />');
  } catch (error) {
    await browser.close().catch(() => undefined);
    throw error;
  }

  let closed = false;
  let closePromise: Promise<void> | null = null;
  // 串行复用同一个 page + file input，避免并发 setInputFiles 互相覆盖
  let queueTail: Promise<unknown> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queueTail.then(task, task);
    queueTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function runValidate(filePath: string): Promise<DecodedImageFormat> {
    if (typeof filePath !== "string" || filePath.trim().length === 0) {
      throw new Error("图片文件路径无效");
    }

    let header: Uint8Array;
    try {
      header = await readFileHeader(filePath);
    } catch (error) {
      throw new Error(
        `无法读取图片文件（只读打开失败）：${filePath}（${shortReason(error)}）`,
      );
    }

    const format = sniffImageFormat(header);
    if (!format) {
      throw new Error(
        `无法识别的图片格式（magic bytes 不匹配，不信任扩展名/MIME）：${filePath}`,
      );
    }

    try {
      await page.setInputFiles(FILE_INPUT_SELECTOR, filePath);
    } catch (error) {
      await resetFileInput(page);
      throw new Error(
        `无法通过 file input 载入本地文件：${filePath}（${shortReason(error)}）`,
      );
    }

    try {
      await page.evaluate(async (selector: string) => {
        const input = document.querySelector<HTMLInputElement>(selector);
        const file = input?.files?.[0];
        if (!input || !file) {
          throw new Error("file input 中未找到待解码文件");
        }
        let bitmap: ImageBitmap | null = null;
        try {
          bitmap = await createImageBitmap(file);
          if (bitmap.width <= 0 || bitmap.height <= 0) {
            throw new Error("解码后的图片尺寸无效");
          }
        } finally {
          bitmap?.close();
          input.value = "";
        }
      }, FILE_INPUT_SELECTOR);
    } catch (error) {
      await resetFileInput(page);
      throw new Error(
        `图片解码失败（浏览器 createImageBitmap 无法解码）：${filePath}（${shortReason(error)}）`,
      );
    }

    return format;
  }

  async function runConvertHeic(
    sourcePath: string,
    outputPath: string,
  ): Promise<string> {
    try {
      await page.setInputFiles(FILE_INPUT_SELECTOR, sourcePath);
    } catch (error) {
      await resetFileInput(page);
      throw new Error(
        `HEIC 转换源文件无法通过 file input 载入（源文件只读）：${sourcePath}（${shortReason(error)}）`,
      );
    }

    let base64Jpeg: string;
    try {
      base64Jpeg = await page.evaluate(
        async (args: { selector: string; quality: number }) => {
          const input = document.querySelector<HTMLInputElement>(args.selector);
          const file = input?.files?.[0];
          if (!input || !file) {
            throw new Error("file input 中未找到源文件");
          }
          let bitmap: ImageBitmap | null = null;
          try {
            bitmap = await createImageBitmap(file);
            if (bitmap.width <= 0 || bitmap.height <= 0) {
              throw new Error("解码后的图片尺寸无效");
            }
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("画布不可用（2D context 为空）");
            context.drawImage(bitmap, 0, 0);

            const blob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (result) => {
                  if (result && result.size > 0) resolve(result);
                  else reject(new Error("JPEG 编码失败（canvas.toBlob 为空）"));
                },
                "image/jpeg",
                args.quality,
              );
            });

            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = "";
            const chunkSize = 0x8000;
            for (let i = 0; i < bytes.length; i += chunkSize) {
              binary += String.fromCharCode(
                ...bytes.subarray(i, i + chunkSize),
              );
            }
            return btoa(binary);
          } finally {
            bitmap?.close();
            input.value = "";
          }
        },
        { selector: FILE_INPUT_SELECTOR, quality: JPEG_QUALITY },
      );
    } catch (error) {
      await resetFileInput(page);
      throw new Error(
        `HEIC 转换失败：当前浏览器无法转换（解码失败，可能不支持此 HEIC/HEIF 编码，可改用支持 HEIC 的浏览器导出 JPG）：${sourcePath}（${shortReason(error)}）`,
      );
    }

    const jpegBytes = new Uint8Array(Buffer.from(base64Jpeg, "base64"));
    if (jpegBytes.length === 0 || sniffImageFormat(jpegBytes) !== "jpeg") {
      throw new Error(
        `HEIC 转换结果不是有效 JPEG（拒绝写出伪 JPG）：${sourcePath}`,
      );
    }

    // 写出前再确认一次未与源路径重合；wx 独占创建保证不覆盖任何已存在文件
    if (isSameResolvedPath(sourcePath, outputPath)) {
      throw new Error(
        `HEIC 输出路径与源文件路径相同，拒绝覆盖源文件：${sourcePath}`,
      );
    }
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    try {
      await fs.writeFile(outputPath, jpegBytes, { flag: "wx" });
    } catch (error) {
      throw new Error(
        `无法写入 HEIC 转换输出（wx 独占创建，拒绝覆盖已有文件）：${outputPath}（${shortReason(error)}）`,
      );
    }

    return outputPath;
  }

  return {
    async validate(filePath: string): Promise<DecodedImageFormat> {
      if (closed) throw new Error("图片解码器已关闭，无法执行 validate");
      return enqueue(() => runValidate(filePath));
    },

    async convertHeic(
      sourcePath: string,
      context: { tempDir: string; fileName: string },
    ): Promise<string> {
      if (closed) throw new Error("图片解码器已关闭，无法执行 convertHeic");
      // 纯参数校验先于任何浏览器/磁盘动作
      const outputPath = resolveHeicOutputPath(
        sourcePath,
        context?.tempDir,
        context?.fileName,
      );
      return enqueue(() => runConvertHeic(sourcePath, outputPath));
    },

    close(): Promise<void> {
      if (!closePromise) {
        closed = true;
        closePromise = queueTail
          .then(() => browser.close())
          .then(() => undefined);
      }
      return closePromise;
    },
  };
}
