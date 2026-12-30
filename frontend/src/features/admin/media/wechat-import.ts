/**
 * 微信导出照片导入工具库（纯 Node 工具，不含网络上传/CLI/凭据）。
 *
 * - 哈希与扫描：sha256File / sha256Bytes / scanWechatDirectory（注入解码格式校验与可选 HEIC 转换器）
 * - 分组：resolveGroupName / groupCandidates（硬上限 50、保留 groupName、标题 ≤180 字、不使用 mtime）
 * - 清单：严格校验、临时文件 + 原子 rename、损坏拒写、合并 upsert、origin 隔离、单实例锁
 * - Markdown 图片列表与超时对账候选选择
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// ---------------------------------------------------------------------------
// 常量与类型
// ---------------------------------------------------------------------------

export const SUPPORTED_IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "avif",
] as const;

export type SupportedImageExtension =
  (typeof SUPPORTED_IMAGE_EXTENSIONS)[number];

export const MAX_IMAGES_PER_GROUP = 50;
export const MAX_GROUP_TITLE_LENGTH = 180;
export const UNGROUPED_GROUP_NAME = "未分组";
export const GROUP_TITLE_PREFIX = "微信照片";
export const DEFAULT_MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const SUPPORTED_EXTENSION_SET: ReadonlySet<string> = new Set(
  SUPPORTED_IMAGE_EXTENSIONS,
);

const EXT_FORMAT_MAP: Readonly<Record<string, string>> = {
  jpg: "jpeg",
  jpeg: "jpeg",
  png: "png",
  gif: "gif",
  webp: "webp",
  avif: "avif",
};

const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set([
  ".mp4",
  ".m4v",
  ".mov",
  ".avi",
  ".mkv",
  ".wmv",
  ".flv",
  ".webm",
  ".mpg",
  ".mpeg",
  ".3gp",
  ".3g2",
  ".ts",
  ".mts",
  ".m2ts",
  ".rm",
  ".rmvb",
  ".vob",
  ".asf",
]);

const HEX_64_PATTERN = /^[0-9a-fA-F]{64}$/;

function isHex64(value: unknown): value is string {
  return typeof value === "string" && HEX_64_PATTERN.test(value);
}

/**
 * 注入的解码校验：返回实际解码出的格式（如 "jpeg"/"png"/"gif"/"webp"/"avif"，
 * 也兼容 "jpg" 或 "image/png" 形式），无法解码时返回空串或抛异常。
 */
export type ValidateImageFn = (filePath: string) => Promise<string>;

export interface HeicConvertContext {
  /** 本文件专属的独立临时目录（库已创建） */
  tempDir: string;
  /** 建议的输出文件名（`<原名stem>.jpg`） */
  fileName: string;
}

/**
 * 注入的 HEIC/HEIF 转换器：把 sourcePath 转成 JPG 写到独立临时文件，
 * 返回输出文件路径字符串或 `{ path }`；不可转换时抛错或返回空。
 */
export type HeicConverter = (
  sourcePath: string,
  context: HeicConvertContext,
) => Promise<string | { path: string }>;

export interface CandidateImage {
  /** 实际上传字节所在路径（HEIC 转换后为独立临时目录中的 .jpg） */
  path: string;
  /** 实际上传文件名（HEIC 转换后为 `<stem>.jpg`） */
  name: string;
  /** 实际上传字节大小 */
  size: number;
  /** 实际上传字节 SHA-256（上传哈希） */
  sha256: string;
  /** 上传哈希，与 sha256 相同 */
  uploadSha256: string;
  /** 源文件 SHA-256（HEIC 原文件哈希；未转换时与 uploadSha256 相同） */
  sourceSha256: string;
  /** 原始源文件路径（HEIC 为原 .heic/.heif 路径，用于幂等键） */
  sourcePath: string;
  groupName: string;
  converted: boolean;
}

export type SkipReason =
  | "dat"
  | "video"
  | "thumbnail"
  | "unsupported-extension"
  | "empty"
  | "too-large"
  | "unreadable"
  | "symlink";

export interface SkippedFile {
  path: string;
  size: number;
  reason: SkipReason;
  message: string;
}

export interface DuplicateFile {
  /** 本重复项对应的实际上传产物路径（HEIC 为转换后 jpg） */
  path: string;
  size: number;
  sha256: string;
  /** 被保留候选的实际上传 path（HEIC 为保留候选转换后 jpg 的 path） */
  duplicateOf: string;
  /** 源文件路径（便于追溯，非 HEIC 时与 path 相同） */
  sourcePath?: string;
  message: string;
}

export interface CorruptFile {
  path: string;
  size: number;
  sha256?: string;
  sourceSha256?: string;
  stage?: "decode" | "convert";
  error: string;
}

export interface ScanDirectoryError {
  path: string;
  error: string;
}

export interface ScanStats {
  total: number;
  importable: number;
  duplicate: number;
  corrupted: number;
  skipped: number;
  conversionFailed: number;
  directoryErrors: number;
  totalBytes: number;
  importableBytes: number;
}

export interface ScanReport {
  rootDir: string;
  candidates: CandidateImage[];
  duplicates: DuplicateFile[];
  corrupted: CorruptFile[];
  skipped: SkippedFile[];
  directoryErrors: ScanDirectoryError[];
  stats: ScanStats;
  /** 预览或上传结束后调用；只删除本次 HEIC 临时目录，绝不触碰源文件。 */
  cleanup: () => Promise<void>;
}

export interface ScanWechatOptions {
  validate: ValidateImageFn;
  convertHeic?: HeicConverter;
  /** HEIC 转换临时根目录（默认 os.tmpdir()，仅在遇到需转换文件时创建） */
  tempDir?: string;
  /** 单文件大小上限（字节），默认 20 MiB，超过则跳过为 too-large */
  maxBytes?: number;
  groupName?: string;
  group?: string;
}

export interface GroupCandidatesOptions {
  rootDir: string;
  groupName?: string;
  group?: string;
  maxPerGroup?: number;
}

export interface GroupInfo<T = CandidateImage> {
  groupName: string;
  groupKey: string;
  index: number;
  title: string;
  items: T[];
}

// ---------------------------------------------------------------------------
// SHA-256
// ---------------------------------------------------------------------------

export function sha256Bytes(bytes: Uint8Array | ArrayBuffer): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return createHash("sha256").update(view).digest("hex");
}

export async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  const stream = createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }
  return hash.digest("hex");
}

// ---------------------------------------------------------------------------
// 扫描辅助
// ---------------------------------------------------------------------------

function comparePath(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isSameOrInside(rootDir: string, candidatePath: string): boolean {
  const relative = path.relative(
    path.resolve(rootDir),
    path.resolve(candidatePath),
  );
  return (
    relative === "" ||
    (relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

function normalizeFormat(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let s = value.trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith("image/")) s = s.slice(6);
  if (s === "jpg") s = "jpeg";
  return s;
}

function explicitGroupName(
  groupName?: string,
  group?: string,
): string | undefined {
  const raw = groupName ?? group;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isInsideThumbDir(relativePath: string): boolean {
  const segments = relativePath.split(/[\\/]+/);
  const dirSegments = segments.slice(0, -1);
  return dirSegments.some((seg) => {
    const lower = seg.toLowerCase();
    return lower === "thumb" || lower === "thumbs";
  });
}

function classifySkipByName(
  name: string,
  isHeic: boolean,
  inThumbDir: boolean,
): { reason: SkipReason; message: string } | null {
  const ext = path.extname(name).toLowerCase();
  const stem = ext ? name.slice(0, -ext.length) : name;
  if (ext === ".dat") {
    return { reason: "dat", message: ".dat 加密文件，不作为图片导入" };
  }
  if (VIDEO_EXTENSIONS.has(ext)) {
    return { reason: "video", message: `视频文件（${ext}）不导入` };
  }
  if (stem.toLowerCase().endsWith("_thumb") || inThumbDir) {
    return {
      reason: "thumbnail",
      message: "_thumb 缩略图或 thumb/thumbs 目录文件不导入",
    };
  }
  if (!isHeic && !SUPPORTED_EXTENSION_SET.has(ext.slice(1))) {
    return {
      reason: "unsupported-extension",
      message: ext ? `不支持的扩展名 ${ext}` : "无扩展名的非图片文件",
    };
  }
  return null;
}

async function collectRegularFiles(
  dir: string,
  outFiles: string[],
  outNonFileSkips: SkippedFile[],
  outDirErrors: ScanDirectoryError[],
): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    outDirErrors.push({ path: dir, error: errorMessage(error) });
    return;
  }
  entries.sort((a, b) => comparePath(a.name, b.name));
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectRegularFiles(
        fullPath,
        outFiles,
        outNonFileSkips,
        outDirErrors,
      );
    } else if (entry.isFile()) {
      outFiles.push(fullPath);
    } else {
      outNonFileSkips.push({
        path: fullPath,
        size: 0,
        reason: entry.isSymbolicLink() ? "symlink" : "unsupported-extension",
        message: entry.isSymbolicLink()
          ? "符号链接不跟随，避免越出导出目录或循环"
          : "非普通文件，跳过",
      });
    }
  }
}

async function safeFileSize(filePath: string): Promise<number> {
  try {
    return (await fs.stat(filePath)).size;
  } catch {
    return 0;
  }
}

export async function scanWechatDirectory(
  rootDir: string,
  options: ScanWechatOptions,
): Promise<ScanReport> {
  if (!options || typeof options.validate !== "function") {
    throw new TypeError(
      "scanWechatDirectory 需要提供 async validate(path) 解码格式校验函数",
    );
  }
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_IMAGE_BYTES;
  if (
    typeof maxBytes !== "number" ||
    !Number.isFinite(maxBytes) ||
    maxBytes <= 0
  ) {
    throw new RangeError(`maxBytes 必须是正数，收到：${String(maxBytes)}`);
  }

  const resolvedRoot = path.resolve(rootDir);
  let rootStat;
  try {
    rootStat = await fs.stat(resolvedRoot);
  } catch (error) {
    throw new Error(`扫描根目录不存在或无法访问：${resolvedRoot}`, {
      cause: error,
    });
  }
  if (!rootStat.isDirectory()) {
    throw new Error(`扫描路径不是目录：${resolvedRoot}`);
  }
  const tempBase = options.tempDir
    ? path.resolve(options.tempDir)
    : os.tmpdir();
  if (isSameOrInside(resolvedRoot, tempBase)) {
    throw new Error("临时目录不能位于扫描根目录内，避免重扫转换产物");
  }

  const overrideGroup = explicitGroupName(options.groupName, options.group);
  const files: string[] = [];
  const skipped: SkippedFile[] = [];
  const nonFileSkips: SkippedFile[] = [];
  const directoryErrors: ScanDirectoryError[] = [];
  await collectRegularFiles(resolvedRoot, files, nonFileSkips, directoryErrors);
  files.sort(comparePath);
  skipped.push(...nonFileSkips);

  let totalBytes = 0;
  let conversionFailed = 0;
  const candidates: CandidateImage[] = [];
  const duplicates: DuplicateFile[] = [];
  const corrupted: CorruptFile[] = [];

  const candidatesByUploadHash = new Map<string, CandidateImage>();
  type SourceOutcome =
    { ok: true; uploadSha256: string } | { ok: false; error: string };
  const heicSourceOutcomes = new Map<string, SourceOutcome>();

  // HEIC 临时目录惰性创建（仅在真正需要转换时）
  let scanTempDir: string | undefined;
  async function ensureScanTempDir(): Promise<string> {
    if (scanTempDir) return scanTempDir;
    await fs.mkdir(tempBase, { recursive: true });
    scanTempDir = await fs.mkdtemp(path.join(tempBase, "wechat-heic-"));
    return scanTempDir;
  }

  function pushConvertFailure(
    filePath: string,
    size: number,
    sourceSha256: string,
    error: string,
    cacheBySourceHash = true,
  ): void {
    conversionFailed += 1;
    corrupted.push({
      path: filePath,
      size,
      sha256: sourceSha256,
      sourceSha256,
      stage: "convert",
      error,
    });
    if (cacheBySourceHash) {
      heicSourceOutcomes.set(sourceSha256, { ok: false, error });
    }
  }

  async function invalidateMissingCandidate(
    kept: CandidateImage,
    error: string,
  ): Promise<void> {
    const staleIndex = candidates.indexOf(kept);
    if (staleIndex < 0) return;
    candidates.splice(staleIndex, 1);
    if (candidatesByUploadHash.get(kept.uploadSha256) === kept) {
      candidatesByUploadHash.delete(kept.uploadSha256);
    }
    pushConvertFailure(
      kept.sourcePath,
      await safeFileSize(kept.sourcePath),
      kept.sourceSha256,
      error,
    );

    for (let index = duplicates.length - 1; index >= 0; index -= 1) {
      const duplicate = duplicates[index];
      if (duplicate.duplicateOf !== kept.path) continue;
      duplicates.splice(index, 1);
      const sourcePath = duplicate.sourcePath ?? duplicate.path;
      let sourceSha256: string | undefined;
      try {
        sourceSha256 = await sha256File(sourcePath);
      } catch {
        // 源文件同时不可读时仍保留明确失败项，不让整次扫描中断。
      }
      conversionFailed += 1;
      corrupted.push({
        path: sourcePath,
        size: await safeFileSize(sourcePath),
        ...(sourceSha256 ? { sha256: sourceSha256, sourceSha256 } : {}),
        stage: "convert",
        error,
      });
    }
  }

  for (const filePath of files) {
    const name = path.basename(filePath);
    const ext = path.extname(name).toLowerCase();
    const stem = ext ? name.slice(0, -ext.length) : name;
    const isHeic = ext === ".heic" || ext === ".heif";
    const rel = path.relative(resolvedRoot, filePath);
    const inThumbDir = isInsideThumbDir(rel);

    const nameSkip = classifySkipByName(name, isHeic, inThumbDir);
    if (nameSkip) {
      const size = await safeFileSize(filePath);
      totalBytes += size;
      skipped.push({
        path: filePath,
        size,
        reason: nameSkip.reason,
        message: nameSkip.message,
      });
      continue;
    }

    let size: number;
    try {
      size = (await fs.stat(filePath)).size;
    } catch (error) {
      skipped.push({
        path: filePath,
        size: 0,
        reason: "unreadable",
        message: `无法读取文件信息：${errorMessage(error)}`,
      });
      continue;
    }
    totalBytes += size;

    if (size === 0) {
      skipped.push({
        path: filePath,
        size,
        reason: "empty",
        message: "空文件（0 字节）",
      });
      continue;
    }
    // 普通图片按源大小限制；HEIC 按转换后实际上传大小限制
    if (!isHeic && size > maxBytes) {
      skipped.push({
        path: filePath,
        size,
        reason: "too-large",
        message: `文件大小 ${size} 字节超过上限 ${maxBytes} 字节`,
      });
      continue;
    }

    const groupName = overrideGroup ?? resolveGroupName(filePath, resolvedRoot);

    if (isHeic) {
      let sourceSha256: string;
      try {
        sourceSha256 = await sha256File(filePath);
      } catch (error) {
        skipped.push({
          path: filePath,
          size,
          reason: "unreadable",
          message: `读取 HEIC 文件失败：${errorMessage(error)}`,
        });
        continue;
      }

      const prevSource = heicSourceOutcomes.get(sourceSha256);
      let recoveryCandidate: CandidateImage | undefined;
      if (prevSource) {
        if (prevSource.ok) {
          const kept = candidatesByUploadHash.get(prevSource.uploadSha256);
          if (kept) {
            // 为重复项准备独立副本；失败时放弃缓存并回退到正常转换。
            let dupDir: string | undefined;
            try {
              dupDir = await fs.mkdtemp(
                path.join(await ensureScanTempDir(), "img-"),
              );
              const dupPath = path.join(dupDir, `${stem}.jpg`);
              await fs.copyFile(kept.path, dupPath);
              const dupSize = (await fs.stat(dupPath)).size;
              const dupSha = await sha256File(dupPath);
              duplicates.push({
                path: dupPath,
                size: dupSize,
                sha256: dupSha,
                duplicateOf: kept.path,
                sourcePath: filePath,
                message:
                  "源 HEIC 内容与已保留候选相同，转换上传产物一致（uploadSha256 一致）",
              });
              continue;
            } catch {
              if (dupDir) {
                await fs
                  .rm(dupDir, { recursive: true, force: true })
                  .catch(() => undefined);
              }
              heicSourceOutcomes.delete(sourceSha256);
              try {
                await fs.stat(kept.path);
              } catch {
                // 保留原源候选；本次转换成功后用新产物恢复它并重指重复项。
                recoveryCandidate = kept;
              }
              // 落入下方的正常转换流程；单文件故障由外层 catch 记录。
            }
          }
          // 缓存对应产物已不在候选表中时不信任缓存，继续走正常转换流程
        } else {
          conversionFailed += 1;
          corrupted.push({
            path: filePath,
            size,
            sha256: sourceSha256,
            sourceSha256,
            stage: "convert",
            error: prevSource.error,
          });
          continue;
        }
      }

      if (typeof options.convertHeic !== "function") {
        if (recoveryCandidate) {
          await invalidateMissingCandidate(
            recoveryCandidate,
            "原 HEIC 临时产物缺失，且未提供转换器恢复",
          );
          recoveryCandidate = undefined;
        }
        pushConvertFailure(
          filePath,
          size,
          sourceSha256,
          "HEIC/HEIF 图片未提供转换器（convertHeic），无法转换为 JPG",
        );
        continue;
      }

      let conversionDir: string | undefined;
      let retainConversion = false;
      try {
        const tempDir = await fs.mkdtemp(
          path.join(await ensureScanTempDir(), "img-"),
        );
        conversionDir = tempDir;
        const targetName = `${stem}.jpg`;
        const convertedRaw = await options.convertHeic(filePath, {
          tempDir,
          fileName: targetName,
        });
        const outPath =
          typeof convertedRaw === "string"
            ? convertedRaw
            : convertedRaw && typeof convertedRaw.path === "string"
              ? convertedRaw.path
              : "";
        if (!outPath) {
          pushConvertFailure(
            filePath,
            size,
            sourceSha256,
            "HEIC 转换器未返回输出文件路径",
          );
          continue;
        }
        if (path.resolve(outPath) === path.resolve(filePath)) {
          pushConvertFailure(
            filePath,
            size,
            sourceSha256,
            "HEIC 转换器未返回独立临时文件（返回了源文件路径）",
          );
          continue;
        }
        const outStat = await fs.stat(outPath);
        if (!outStat.isFile() || outStat.size <= 0) {
          pushConvertFailure(
            filePath,
            size,
            sourceSha256,
            "HEIC 转换输出为空或非普通文件",
          );
          continue;
        }

        const finalPath = path.join(tempDir, targetName);
        if (path.resolve(outPath) !== path.resolve(finalPath)) {
          await fs.copyFile(outPath, finalPath);
          if (isSameOrInside(tempDir, outPath)) {
            await fs.rm(outPath, { force: true });
          }
        }
        const uploadSize = (await fs.stat(finalPath)).size;
        if (uploadSize <= 0) {
          pushConvertFailure(
            filePath,
            size,
            sourceSha256,
            "HEIC 转换输出大小为 0",
          );
          continue;
        }
        if (uploadSize > maxBytes) {
          await fs.rm(finalPath, { force: true });
          skipped.push({
            path: finalPath,
            size: uploadSize,
            reason: "too-large",
            message: `转换后大小 ${uploadSize} 字节超过上限 ${maxBytes} 字节，临时文件已删除`,
          });
          continue;
        }

        const uploadSha256 = await sha256File(finalPath);
        let decodedFormat: string | null = null;
        let formatError = "";
        try {
          decodedFormat = normalizeFormat(await options.validate(finalPath));
        } catch (err) {
          formatError = errorMessage(err);
        }
        if (decodedFormat !== "jpeg") {
          pushConvertFailure(
            filePath,
            size,
            sourceSha256,
            `HEIC 转换结果校验失败：应为 jpeg，实际为 ${decodedFormat ?? "不可解码"}${formatError ? `（${formatError}）` : ""}`,
          );
          continue;
        }

        const alreadyUploaded = candidatesByUploadHash.get(uploadSha256);
        if (alreadyUploaded) {
          try {
            await fs.stat(alreadyUploaded.path);
          } catch {
            const oldPath = alreadyUploaded.path;
            // 用本次同哈希产物恢复原源候选，保持排序、分组与 sourcePath 稳定。
            alreadyUploaded.path = finalPath;
            alreadyUploaded.name = path.basename(finalPath);
            alreadyUploaded.size = uploadSize;
            alreadyUploaded.sha256 = uploadSha256;
            alreadyUploaded.uploadSha256 = uploadSha256;
            alreadyUploaded.converted = true;
            for (const duplicate of duplicates) {
              if (duplicate.path === oldPath) duplicate.path = finalPath;
              if (duplicate.duplicateOf === oldPath) {
                duplicate.duplicateOf = finalPath;
              }
            }
            if (recoveryCandidate === alreadyUploaded) {
              recoveryCandidate = undefined;
            }
          }
          duplicates.push({
            path: finalPath,
            size: uploadSize,
            sha256: uploadSha256,
            duplicateOf: alreadyUploaded.path,
            sourcePath: filePath,
            message:
              "HEIC 转换后的上传字节与已保留候选相同（uploadSha256 一致）",
          });
          heicSourceOutcomes.set(sourceSha256, {
            ok: true,
            uploadSha256,
          });
          retainConversion = true;
          continue;
        }

        const candidate: CandidateImage = {
          path: finalPath,
          name: targetName,
          size: uploadSize,
          sha256: uploadSha256,
          uploadSha256,
          sourceSha256,
          sourcePath: filePath,
          groupName,
          converted: true,
        };
        candidates.push(candidate);
        candidatesByUploadHash.set(uploadSha256, candidate);
        heicSourceOutcomes.set(sourceSha256, { ok: true, uploadSha256 });
        retainConversion = true;
      } catch (error) {
        pushConvertFailure(
          filePath,
          size,
          sourceSha256,
          `HEIC 转换失败：${errorMessage(error)}`,
        );
      } finally {
        if (recoveryCandidate) {
          await invalidateMissingCandidate(
            recoveryCandidate,
            "原 HEIC 临时产物缺失，且本次恢复转换未成功",
          );
          recoveryCandidate = undefined;
        }
        if (conversionDir && !retainConversion) {
          await fs
            .rm(conversionDir, { recursive: true, force: true })
            .catch(() => undefined);
        }
      }
      continue;
    }

    // 常规图片：先验证可解码且格式与扩展名一致，再做 SHA-256 去重
    let sourceSha256: string;
    try {
      sourceSha256 = await sha256File(filePath);
    } catch (error) {
      skipped.push({
        path: filePath,
        size,
        reason: "unreadable",
        message: `读取文件失败：${errorMessage(error)}`,
      });
      continue;
    }

    let rawFormat: string | null = null;
    let decodeThrown: string | null = null;
    try {
      rawFormat = await options.validate(filePath);
    } catch (error) {
      decodeThrown = errorMessage(error);
    }
    const decodedFormat =
      decodeThrown !== null ? null : normalizeFormat(rawFormat);
    const expectedFormat = EXT_FORMAT_MAP[ext.slice(1)];

    if (decodeThrown !== null) {
      corrupted.push({
        path: filePath,
        size,
        sha256: sourceSha256,
        stage: "decode",
        error: decodeThrown,
      });
      continue;
    }
    if (!decodedFormat) {
      corrupted.push({
        path: filePath,
        size,
        sha256: sourceSha256,
        stage: "decode",
        error: "图片解码校验未通过（validate 未返回有效图片格式）",
      });
      continue;
    }
    if (decodedFormat !== expectedFormat) {
      corrupted.push({
        path: filePath,
        size,
        sha256: sourceSha256,
        stage: "decode",
        error: `扩展名与解码格式不一致：.${ext.slice(1)} 应为 ${expectedFormat}，实际解码为 ${decodedFormat}`,
      });
      continue;
    }

    const already = candidatesByUploadHash.get(sourceSha256);
    if (already) {
      duplicates.push({
        path: filePath,
        size,
        sha256: sourceSha256,
        duplicateOf: already.path,
        message: `内容与 ${already.path} 相同（SHA-256 一致）`,
      });
      continue;
    }

    const candidate: CandidateImage = {
      path: filePath,
      name,
      size,
      sha256: sourceSha256,
      uploadSha256: sourceSha256,
      sourceSha256,
      sourcePath: filePath,
      groupName,
      converted: false,
    };
    candidates.push(candidate);
    candidatesByUploadHash.set(sourceSha256, candidate);
  }

  let cleaned = false;
  async function cleanup(): Promise<void> {
    if (cleaned) return;
    if (scanTempDir) {
      await fs.rm(scanTempDir, { recursive: true, force: true });
    }
    cleaned = true;
  }

  const report: ScanReport = {
    rootDir: resolvedRoot,
    candidates,
    duplicates,
    corrupted,
    skipped,
    directoryErrors,
    stats: {
      total:
        candidates.length +
        duplicates.length +
        corrupted.length +
        skipped.length,
      importable: candidates.length,
      duplicate: duplicates.length,
      corrupted: corrupted.length,
      skipped: skipped.length,
      conversionFailed,
      directoryErrors: directoryErrors.length,
      totalBytes,
      importableBytes: candidates.reduce((sum, c) => sum + c.size, 0),
    },
    cleanup,
  };
  Object.defineProperty(report, "cleanup", { enumerable: false });
  return report;
}

// ---------------------------------------------------------------------------
// 分组（保留 groupName、硬上限 50、标题 ≤180、groupKey 稳定）
// ---------------------------------------------------------------------------

export function resolveGroupName(filePath: string, rootDir: string): string {
  const rel = path.relative(path.resolve(rootDir), path.resolve(filePath));
  if (
    !rel ||
    rel === ".." ||
    rel.startsWith(`..${path.sep}`) ||
    path.isAbsolute(rel)
  ) {
    return UNGROUPED_GROUP_NAME;
  }
  const match = /^([^\\/]+)[\\/]/.exec(rel);
  if (!match) return UNGROUPED_GROUP_NAME;
  const firstSegment = match[1].trim();
  return firstSegment.length > 0 ? firstSegment : UNGROUPED_GROUP_NAME;
}

export function formatGroupTitle(groupName: string, index: number): string {
  const head = `${GROUP_TITLE_PREFIX} · `;
  const tail = ` · 第 ${index} 组`;
  const budget = Math.max(
    1,
    MAX_GROUP_TITLE_LENGTH - head.length - tail.length,
  );
  let display = groupName;
  if (display.length > budget) {
    let prefix = display.slice(0, Math.max(0, budget - 1));
    if (prefix.length > 0) {
      const code = prefix.charCodeAt(prefix.length - 1);
      if (code >= 0xd800 && code <= 0xdbff) prefix = prefix.slice(0, -1);
    }
    display = `${prefix}…`;
  }
  let title = `${head}${display}${tail}`;
  if (title.length > MAX_GROUP_TITLE_LENGTH) {
    title = title.slice(0, MAX_GROUP_TITLE_LENGTH);
  }
  return title;
}

export function groupCandidates<T extends { path: string; groupName?: string }>(
  candidates: readonly T[],
  options: GroupCandidatesOptions,
): GroupInfo<T>[] {
  const maxPerGroup = options.maxPerGroup ?? MAX_IMAGES_PER_GROUP;
  if (
    !Number.isInteger(maxPerGroup) ||
    maxPerGroup <= 0 ||
    maxPerGroup > MAX_IMAGES_PER_GROUP
  ) {
    throw new RangeError(
      `maxPerGroup 必须是 1 到 ${MAX_IMAGES_PER_GROUP} 之间的整数，收到：${String(maxPerGroup)}`,
    );
  }
  const overrideGroup = explicitGroupName(options.groupName, options.group);
  const buckets = new Map<string, T[]>();
  for (const item of candidates) {
    const itemGroup =
      typeof item.groupName === "string" && item.groupName.trim().length > 0
        ? item.groupName.trim()
        : undefined;
    const baseName =
      overrideGroup ??
      itemGroup ??
      resolveGroupName(item.path, options.rootDir);
    const list = buckets.get(baseName);
    if (list) list.push(item);
    else buckets.set(baseName, [item]);
  }

  const groups: GroupInfo<T>[] = [];
  for (const [groupName, items] of buckets) {
    for (let offset = 0; offset < items.length; offset += maxPerGroup) {
      const index = offset / maxPerGroup + 1;
      groups.push({
        groupName,
        // groupKey 使用完整未截断 groupName + 组号，稳定且不会因标题截断碰撞
        groupKey: `${groupName}#${index}`,
        index,
        title: formatGroupTitle(groupName, index),
        items: items.slice(offset, offset + maxPerGroup),
      });
    }
  }
  return groups;
}

// ---------------------------------------------------------------------------
// 清单（严格校验、原子写入、损坏拒写、合并 upsert、origin 隔离、无凭据）
// ---------------------------------------------------------------------------

export const MANIFEST_VERSION = 1;
export const MANIFEST_STATUSES = [
  "pending",
  "uploaded",
  "failed",
  "skipped",
] as const;

export type ManifestRecordStatus = (typeof MANIFEST_STATUSES)[number];

export interface ManifestRecord {
  sourcePath: string;
  sourceSha256: string;
  uploadSha256: string;
  url: string;
  size: number;
  groupKey: string;
  status: ManifestRecordStatus;
  /** 后端数字 ID（可选；不支持字符串或 null） */
  momentId?: number;
  slug?: string;
  origin?: string;
  error?: string;
  /** 待替换的旧媒体 URL（可选字符串；空串表示已清理，草稿核验成功前持久保留） */
  previousUrl?: string;
  uploadedAt?: string;
  updatedAt?: string;
}

export interface ManifestState {
  version: number;
  records: ManifestRecord[];
  /** 环境标识（如 local / 生产 origin），隔离本地与生产状态 */
  origin?: string;
  updatedAt?: string;
}

export interface LoadManifestOptions {
  origin?: string;
}

export class ManifestCorruptError extends Error {
  readonly code = "MANIFEST_CORRUPT" as const;
  readonly statePath: string;

  constructor(statePath: string, detail: string, cause?: unknown) {
    super(
      `导入清单已损坏（${statePath}）：${detail}。原文件已保留且不会被覆盖，请先备份检查。`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "ManifestCorruptError";
    this.statePath = statePath;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ManifestOriginMismatchError extends Error {
  readonly code = "MANIFEST_ORIGIN_MISMATCH" as const;
  readonly statePath: string;
  readonly expectedOrigin?: string;
  readonly actualOrigin?: string;

  constructor(
    statePath: string,
    actualOrigin?: string,
    expectedOrigin?: string,
  ) {
    super(
      `清单 origin 不匹配（${statePath}）：文件 origin=${String(actualOrigin)}，期望 origin=${String(expectedOrigin)}，拒绝混用本地/生产状态。`,
    );
    this.name = "ManifestOriginMismatchError";
    this.statePath = statePath;
    this.actualOrigin = actualOrigin;
    this.expectedOrigin = expectedOrigin;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const MANIFEST_STATUS_SET: ReadonlySet<string> = new Set(MANIFEST_STATUSES);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ValidationResult<T> =
  { ok: true; value: T } | { ok: false; error: string };

/** 严格校验单条记录：必填字段齐全非空，不认别名、不补默认值，仅按白名单重建对象以剔除凭据字段。 */
function validateRecordShape(raw: unknown): ValidationResult<ManifestRecord> {
  if (!isPlainObject(raw)) return { ok: false, error: "记录不是 JSON 对象" };

  if (typeof raw.sourcePath !== "string" || !raw.sourcePath.trim()) {
    return { ok: false, error: "sourcePath 必须是非空字符串" };
  }
  if (!isHex64(raw.sourceSha256)) {
    return { ok: false, error: "sourceSha256 必须是 64 位 hex" };
  }
  if (!isHex64(raw.uploadSha256)) {
    return { ok: false, error: "uploadSha256 必须是 64 位 hex" };
  }
  if (typeof raw.status !== "string" || !MANIFEST_STATUS_SET.has(raw.status)) {
    return { ok: false, error: `非法的 status：${String(raw.status)}` };
  }
  const status = raw.status as ManifestRecordStatus;
  if (typeof raw.url !== "string") {
    return { ok: false, error: "url 字段必填且必须是字符串" };
  }
  if (status === "uploaded" && !raw.url.trim()) {
    return { ok: false, error: "status 为 uploaded 时 url 不能为空" };
  }
  if (
    typeof raw.size !== "number" ||
    !Number.isInteger(raw.size) ||
    raw.size <= 0
  ) {
    return { ok: false, error: "size 必须是正整数" };
  }
  if (typeof raw.groupKey !== "string" || !raw.groupKey.trim()) {
    return { ok: false, error: "groupKey 必须是非空字符串" };
  }

  if (raw.momentId !== undefined) {
    if (typeof raw.momentId !== "number" || !Number.isInteger(raw.momentId)) {
      return {
        ok: false,
        error: "momentId 必须是 number（数字 ID），不能是字符串或 null",
      };
    }
  }
  for (const key of ["slug", "error", "previousUrl"] as const) {
    if (raw[key] !== undefined && typeof raw[key] !== "string") {
      return { ok: false, error: `${key} 若提供必须是字符串` };
    }
  }
  for (const key of ["origin", "uploadedAt", "updatedAt"] as const) {
    if (
      raw[key] !== undefined &&
      (typeof raw[key] !== "string" || !raw[key].trim())
    ) {
      return { ok: false, error: `${key} 若提供必须是非空字符串` };
    }
  }
  if (
    status === "uploaded" &&
    (typeof raw.uploadedAt !== "string" || !raw.uploadedAt.trim())
  ) {
    return {
      ok: false,
      error: "status 为 uploaded 时必须提供非空 uploadedAt 上传时间",
    };
  }

  const slug = raw.slug as string | undefined;
  const error = raw.error as string | undefined;
  const previousUrl = raw.previousUrl as string | undefined;
  const origin = raw.origin as string | undefined;
  const uploadedAt = raw.uploadedAt as string | undefined;
  const updatedAt = raw.updatedAt as string | undefined;
  const momentId = raw.momentId as number | undefined;

  const record: ManifestRecord = {
    sourcePath: raw.sourcePath,
    sourceSha256: raw.sourceSha256,
    uploadSha256: raw.uploadSha256,
    url: raw.url,
    size: raw.size,
    groupKey: raw.groupKey,
    status,
    ...(momentId !== undefined ? { momentId } : {}),
    ...(slug !== undefined ? { slug } : {}),
    ...(origin !== undefined ? { origin } : {}),
    ...(error !== undefined ? { error } : {}),
    ...(previousUrl !== undefined ? { previousUrl } : {}),
    ...(uploadedAt !== undefined ? { uploadedAt } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
  return { ok: true, value: record };
}

function validateStateShape(raw: unknown): ValidationResult<ManifestState> {
  if (!isPlainObject(raw))
    return { ok: false, error: "顶层结构必须是 JSON 对象" };
  if (
    !Object.prototype.hasOwnProperty.call(raw, "version") ||
    raw.version !== MANIFEST_VERSION
  ) {
    return { ok: false, error: `version 必须提供且等于 ${MANIFEST_VERSION}` };
  }
  if (
    !Object.prototype.hasOwnProperty.call(raw, "records") ||
    !Array.isArray(raw.records)
  ) {
    return { ok: false, error: "records 必须提供且为数组" };
  }
  if (
    raw.origin !== undefined &&
    (typeof raw.origin !== "string" || !raw.origin.trim())
  ) {
    return { ok: false, error: "origin 若提供必须是非空字符串" };
  }
  if (
    raw.updatedAt !== undefined &&
    (typeof raw.updatedAt !== "string" || !raw.updatedAt.trim())
  ) {
    return { ok: false, error: "updatedAt 若提供必须是非空字符串" };
  }

  const records: ManifestRecord[] = [];
  for (let i = 0; i < raw.records.length; i++) {
    const result = validateRecordShape(raw.records[i]);
    if (!result.ok) {
      return { ok: false, error: `第 ${i + 1} 条记录无效：${result.error}` };
    }
    records.push(result.value);
  }

  return {
    ok: true,
    value: {
      version: MANIFEST_VERSION,
      records,
      ...(raw.origin !== undefined ? { origin: raw.origin as string } : {}),
      ...(raw.updatedAt !== undefined
        ? { updatedAt: raw.updatedAt as string }
        : {}),
    },
  };
}

function parseManifestText(text: string, statePath: string): ManifestState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ManifestCorruptError(
      statePath,
      `JSON 解析失败：${errorMessage(error)}`,
      error,
    );
  }
  const checked = validateStateShape(parsed);
  if (!checked.ok) {
    throw new ManifestCorruptError(statePath, checked.error);
  }
  return checked.value;
}

export function createEmptyManifest(origin?: string): ManifestState {
  if (origin !== undefined && (typeof origin !== "string" || !origin.trim())) {
    throw new TypeError("origin 必须是非空字符串");
  }
  return {
    version: MANIFEST_VERSION,
    records: [],
    ...(origin !== undefined ? { origin } : {}),
  };
}

export async function loadManifest(
  statePath: string,
  options?: LoadManifestOptions,
): Promise<ManifestState> {
  const expectedOrigin = options?.origin;
  if (
    expectedOrigin !== undefined &&
    (typeof expectedOrigin !== "string" || !expectedOrigin.trim())
  ) {
    throw new TypeError("origin 必须是非空字符串");
  }

  let raw: string;
  try {
    raw = await fs.readFile(statePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
      return createEmptyManifest(expectedOrigin);
    }
    throw error;
  }

  const state = parseManifestText(raw, statePath);
  if (expectedOrigin !== undefined && state.origin !== expectedOrigin) {
    throw new ManifestOriginMismatchError(
      statePath,
      state.origin,
      expectedOrigin,
    );
  }
  return state;
}

export async function saveManifest(
  statePath: string,
  state: ManifestState,
): Promise<void> {
  if (typeof statePath !== "string" || !statePath.trim()) {
    throw new TypeError("statePath 不能为空");
  }
  const checked = validateStateShape(state);
  if (!checked.ok) {
    throw new TypeError(`清单状态不合法：${checked.error}`);
  }
  const cleanState = checked.value;
  const targetPath = path.resolve(statePath);

  // 覆盖保护：若目标已存在且损坏，或 origin 不一致，拒绝覆盖
  let existingRaw: string | null = null;
  try {
    existingRaw = await fs.readFile(targetPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
      throw error;
    }
  }
  if (existingRaw !== null) {
    const existing = parseManifestText(existingRaw, targetPath);
    if (
      existing.origin !== cleanState.origin &&
      (existing.origin !== undefined || cleanState.origin !== undefined)
    ) {
      throw new ManifestOriginMismatchError(
        targetPath,
        existing.origin,
        cleanState.origin,
      );
    }
  }

  const now = new Date().toISOString();
  const payload = `${JSON.stringify(
    {
      version: MANIFEST_VERSION,
      ...(cleanState.origin !== undefined ? { origin: cleanState.origin } : {}),
      updatedAt: now,
      records: cleanState.records,
    },
    null,
    2,
  )}\n`;

  const dir = path.dirname(targetPath);
  const baseName = path.basename(targetPath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${baseName}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`,
  );

  let tempCreated = false;
  try {
    const handle = await fs.open(tmpPath, "wx", 0o600);
    tempCreated = true;
    try {
      await handle.writeFile(payload, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tmpPath, targetPath);
    tempCreated = false;
  } finally {
    if (tempCreated) {
      await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    }
  }
}

/**
 * 合并更新记录：
 * - uploadSha256 变化时不沿用旧 url / uploadedAt（仅明确给新 url 或同 hash 才可用旧 url）；
 * - groupKey 变化时不沿用旧 momentId / slug；
 * - status 为 uploaded 必须有非空 uploadedAt（缺失时补当前 ISO 时间）；
 * - status 转 uploaded 且未显式给 error 时清除旧 error。
 */
export function upsertManifestRecord(
  state: ManifestState,
  patch: Partial<ManifestRecord> & { sourcePath: string },
): ManifestState {
  if (
    !patch ||
    typeof patch.sourcePath !== "string" ||
    !patch.sourcePath.trim()
  ) {
    throw new TypeError("upsertManifestRecord 需要非空 sourcePath");
  }
  if (
    state.origin !== undefined &&
    patch.origin !== undefined &&
    patch.origin !== state.origin
  ) {
    throw new ManifestOriginMismatchError("", patch.origin, state.origin);
  }

  const index = state.records.findIndex(
    (r) => r.sourcePath === patch.sourcePath,
  );
  const existing = index >= 0 ? state.records[index] : undefined;

  const merged: Record<string, unknown> = existing ? { ...existing } : {};
  const patchEntries = patch as Record<string, unknown>;
  for (const key of Object.keys(patchEntries)) {
    if (patchEntries[key] !== undefined) merged[key] = patchEntries[key];
  }
  merged.sourcePath = patch.sourcePath;

  const uploadHashChanged = existing
    ? typeof merged.uploadSha256 !== "string" ||
      merged.uploadSha256.toLowerCase() !== existing.uploadSha256.toLowerCase()
    : false;
  const groupKeyChanged = existing
    ? merged.groupKey !== existing.groupKey
    : false;
  // 完整旧记录展开到新 key 时，等值字段属于旧关联而非本次新结果。
  const inheritedUrl =
    existing && uploadHashChanged && patch.url === existing.url;
  const explicitUrl =
    typeof patch.url === "string" &&
    patch.url.trim().length > 0 &&
    !inheritedUrl
      ? patch.url
      : undefined;

  if (explicitUrl !== undefined) {
    merged.url = explicitUrl;
  } else if (existing && !uploadHashChanged) {
    merged.url = existing.url;
  } else {
    merged.url =
      typeof patch.url === "string" && !inheritedUrl ? patch.url : "";
  }

  const inheritedMomentId =
    existing && groupKeyChanged && patch.momentId === existing.momentId;
  if (typeof patch.momentId === "number" && !inheritedMomentId) {
    merged.momentId = patch.momentId;
  } else if (existing && !groupKeyChanged && existing.momentId !== undefined) {
    merged.momentId = existing.momentId;
  } else {
    delete merged.momentId;
  }

  const inheritedSlug =
    existing && groupKeyChanged && patch.slug === existing.slug;
  if (typeof patch.slug === "string" && !inheritedSlug) {
    merged.slug = patch.slug;
  } else if (existing && !groupKeyChanged && existing.slug !== undefined) {
    merged.slug = existing.slug;
  } else {
    delete merged.slug;
  }

  const inheritedUploadedAt =
    existing && uploadHashChanged && patch.uploadedAt === existing.uploadedAt;
  const patchUploadedAt =
    typeof patch.uploadedAt === "string" &&
    patch.uploadedAt.trim() &&
    !inheritedUploadedAt
      ? patch.uploadedAt
      : undefined;
  let resolvedUploadedAt: string | undefined;
  if (existing && !uploadHashChanged && existing.uploadedAt) {
    resolvedUploadedAt = existing.uploadedAt;
  } else {
    resolvedUploadedAt = patchUploadedAt;
  }
  if (!resolvedUploadedAt && merged.status === "uploaded") {
    resolvedUploadedAt = new Date().toISOString();
  }
  if (resolvedUploadedAt !== undefined) {
    merged.uploadedAt = resolvedUploadedAt;
  } else {
    delete merged.uploadedAt;
  }

  if (patch.error !== undefined) {
    merged.error = patch.error;
  } else if (merged.status === "uploaded") {
    delete merged.error;
  }

  if (state.origin !== undefined) merged.origin = state.origin;
  merged.updatedAt = new Date().toISOString();

  const checked = validateRecordShape(merged);
  if (!checked.ok) {
    throw new TypeError(`合并后的清单记录不合法：${checked.error}`);
  }

  const records = state.records.slice();
  if (index >= 0) records[index] = checked.value;
  else records.push(checked.value);

  return {
    version: MANIFEST_VERSION,
    records,
    ...(state.origin !== undefined ? { origin: state.origin } : {}),
    updatedAt: new Date().toISOString(),
  };
}

export function findUploadedRecord(
  state: ManifestState,
  uploadSha256: string,
): ManifestRecord | undefined {
  const needle = uploadSha256.trim().toLowerCase();
  if (!isHex64(needle)) return undefined;
  return state.records.find(
    (record) =>
      record.uploadSha256.toLowerCase() === needle && record.url.trim() !== "",
  );
}

export function findGroupMoment(
  state: ManifestState,
  groupKey: string,
): { momentId?: number; slug?: string } | undefined {
  const found = state.records.find(
    (record) =>
      record.groupKey === groupKey &&
      (record.momentId !== undefined ||
        Boolean(record.slug && record.slug.trim())),
  );
  if (!found) return undefined;
  return {
    ...(found.momentId !== undefined ? { momentId: found.momentId } : {}),
    ...(found.slug !== undefined ? { slug: found.slug } : {}),
  };
}

// ---------------------------------------------------------------------------
// 单实例锁（'wx' 独占创建，close 后释放；删除失败不静默）
// ---------------------------------------------------------------------------

export class ImportLockError extends Error {
  readonly code = "IMPORT_LOCKED" as const;
  readonly lockPath: string;

  constructor(lockPath: string, cause?: unknown) {
    super(
      `微信导入单实例锁已被占用（${lockPath}），请确认没有其他导入进程正在运行。`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "ImportLockError";
    this.lockPath = lockPath;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ImportLockReleaseError extends Error {
  readonly code = "IMPORT_LOCK_RELEASE_FAILED" as const;
  readonly lockPath: string;

  constructor(lockPath: string, cause?: unknown) {
    super(
      `释放导入锁失败（${lockPath}）：锁文件未能删除，请检查文件占用/权限后重试 close() 或手动清理。原因：${errorMessage(cause)}`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "ImportLockReleaseError";
    this.lockPath = lockPath;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface ImportLock {
  readonly path: string;
  close(): Promise<void>;
  release(): Promise<void>;
}

export function manifestLockPath(statePath: string): string {
  return `${statePath}.lock`;
}

function parseLockOwner(
  raw: string,
): { pid: number; token: string } | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return undefined;
    }
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.pid !== "number" ||
      !Number.isSafeInteger(record.pid) ||
      record.pid <= 0 ||
      typeof record.token !== "string" ||
      record.token.length === 0
    ) {
      return undefined;
    }
    return { pid: record.pid, token: record.token };
  } catch {
    return undefined;
  }
}

/** 仅 process.kill(pid, 0) 明确抛 ESRCH 才认定进程已退出（存活或 EPERM 一律视为未退出）。 */
function isProcessGone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException | null)?.code === "ESRCH";
  }
}

async function initializeOwnedLock(
  resolvedLockPath: string,
  ownedHandle: FileHandle,
  token: string,
): Promise<ImportLock> {
  try {
    await ownedHandle.writeFile(
      JSON.stringify({
        pid: process.pid,
        token,
        createdAt: new Date().toISOString(),
      }),
      "utf8",
    );
  } catch (error) {
    await ownedHandle.close().catch(() => undefined);
    await fs.rm(resolvedLockPath, { force: true }).catch(() => undefined);
    throw error;
  }

  let handleClosed = false;
  let released = false;
  let inFlight: Promise<void> | undefined;

  async function runClose(): Promise<void> {
    try {
      if (!handleClosed) {
        await ownedHandle.close();
        handleClosed = true;
      }

      let lockContent: string | null = null;
      try {
        lockContent = await fs.readFile(resolvedLockPath, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
          released = true;
          return;
        }
        throw new ImportLockReleaseError(resolvedLockPath, error);
      }

      // 若锁文件已被其他实例替换（token 不同），不删除别人的锁
      let ownedByUs = true;
      try {
        const parsed = JSON.parse(lockContent) as { token?: unknown } | null;
        if (
          parsed &&
          typeof parsed.token === "string" &&
          parsed.token !== token
        ) {
          ownedByUs = false;
        }
      } catch {
        // 非 JSON 内容按本实例创建的文件处理
      }

      if (ownedByUs) {
        try {
          await fs.unlink(resolvedLockPath);
        } catch (error) {
          if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
            throw new ImportLockReleaseError(resolvedLockPath, error);
          }
        }
      }
      released = true;
    } catch (error) {
      if (error instanceof ImportLockReleaseError) throw error;
      throw new ImportLockReleaseError(resolvedLockPath, error);
    }
  }

  const close = (): Promise<void> => {
    if (released) return Promise.resolve();
    if (inFlight) return inFlight;
    inFlight = runClose().catch((error) => {
      inFlight = undefined;
      throw error;
    });
    return inFlight;
  };

  return { path: resolvedLockPath, close, release: close };
}

async function releaseRecoveryGuard(
  guardPath: string,
  guardHandle: FileHandle,
  guardToken: string,
): Promise<void> {
  await guardHandle.close().catch(() => undefined);
  try {
    const text = await fs.readFile(guardPath, "utf8");
    const owner = parseLockOwner(text);
    // 只删除仍属于自己的 guard；已被替换则不触碰。
    if (owner && owner.token === guardToken) {
      await fs.unlink(guardPath).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
          throw error;
        }
      });
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") return;
    throw new ImportLockError(guardPath, error);
  }
}

export async function acquireImportLock(lockPath: string): Promise<ImportLock> {
  const resolvedLockPath = path.resolve(lockPath);
  const guardPath = `${resolvedLockPath}.recovery`;
  await fs.mkdir(path.dirname(resolvedLockPath), { recursive: true });

  for (let attempt = 0; attempt < 8; attempt++) {
    // 1) 正常路径直接 wx 主锁；普通竞争者绝不 unlink 已存在的主锁。
    let directHandle: FileHandle | undefined;
    let directOpenError: unknown;
    try {
      directHandle = await fs.open(resolvedLockPath, "wx");
    } catch (error) {
      directOpenError = error;
      if ((error as NodeJS.ErrnoException | null)?.code !== "EEXIST") {
        throw error;
      }
    }
    if (directHandle) {
      return initializeOwnedLock(resolvedLockPath, directHandle, randomUUID());
    }

    // 2) EEXIST：初筛必须确认是“死 PID 的合法 JSON 锁”才进入恢复 guard（活 PID/EPERM/坏 JSON 一律拒绝）。
    let candidateRaw: string;
    try {
      candidateRaw = await fs.readFile(resolvedLockPath, "utf8");
    } catch (readError) {
      if ((readError as NodeJS.ErrnoException | null)?.code === "ENOENT") {
        continue;
      }
      throw new ImportLockError(resolvedLockPath, readError);
    }
    const candidate = parseLockOwner(candidateRaw);
    if (!candidate || !isProcessGone(candidate.pid)) {
      throw new ImportLockError(resolvedLockPath, directOpenError);
    }

    // 3) 只有 wx 抢到独立 recovery guard 的恢复者才允许 unlink 主锁。
    let guardHandle: FileHandle;
    try {
      guardHandle = await fs.open(guardPath, "wx");
    } catch (guardError) {
      if ((guardError as NodeJS.ErrnoException | null)?.code !== "EEXIST") {
        throw guardError;
      }
      // guard 自身绝不自动清理（避免递归 TOCTOU）；若上次恢复崩溃留下 guard，提示手动确认恢复。
      const busy = new ImportLockError(guardPath, guardError);
      busy.message = `微信导入残留锁恢复保护锁已被占用或崩溃残留（${guardPath}）。请确认没有其他恢复进程后手动删除该 .recovery 文件再重试。`;
      throw busy;
    }

    const guardToken = randomUUID();
    try {
      await guardHandle.writeFile(
        JSON.stringify({
          pid: process.pid,
          token: guardToken,
          createdAt: new Date().toISOString(),
        }),
        "utf8",
      );

      // 持 guard 期间重读确认主锁仍是同一个死 PID/token；不满足则不删，交给下一轮重新判断。
      let currentRaw: string;
      try {
        currentRaw = await fs.readFile(resolvedLockPath, "utf8");
      } catch (readError) {
        if ((readError as NodeJS.ErrnoException | null)?.code === "ENOENT") {
          continue; // finally 释放 guard 后重试 wx
        }
        throw new ImportLockError(resolvedLockPath, readError);
      }
      const current = parseLockOwner(currentRaw);
      if (
        !current ||
        current.token !== candidate.token ||
        !isProcessGone(current.pid)
      ) {
        continue;
      }

      try {
        await fs.unlink(resolvedLockPath);
      } catch (unlinkError) {
        if ((unlinkError as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
          throw new ImportLockError(resolvedLockPath, unlinkError);
        }
      }

      // 持 guard 期间立即尝试 wx 主锁；被普通竞争者抢先也不删对方的新锁。
      let claimedHandle: FileHandle;
      try {
        claimedHandle = await fs.open(resolvedLockPath, "wx");
      } catch (claimError) {
        if ((claimError as NodeJS.ErrnoException | null)?.code === "EEXIST") {
          continue; // finally 释放 guard 后下轮看到活 PID 会拒绝
        }
        throw claimError;
      }
      // return await 确保先把新 token 写进主锁，再执行 finally 释放 guard。
      return await initializeOwnedLock(
        resolvedLockPath,
        claimedHandle,
        randomUUID(),
      );
    } finally {
      await releaseRecoveryGuard(guardPath, guardHandle, guardToken);
    }
  }

  throw new ImportLockError(resolvedLockPath);
}

export async function withImportLock<T>(
  lockPath: string,
  fn: () => Promise<T> | T,
): Promise<T> {
  const lock = await acquireImportLock(lockPath);
  try {
    return await fn();
  } finally {
    await lock.close();
  }
}

// ---------------------------------------------------------------------------
// Markdown 图片列表与超时对账
// ---------------------------------------------------------------------------

export function buildMarkdownImageList(
  urls: readonly (string | { url: string })[],
  options?: { alt?: string },
): string {
  const alt = options?.alt ?? "图片";
  const lines: string[] = [];
  for (const entry of urls) {
    const rawUrl = typeof entry === "string" ? entry : entry?.url;
    const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
    if (!url) continue;
    lines.push(`![${alt}](${url})`);
  }
  return lines.join("\n\n");
}

export interface ReconcileCandidate {
  url: string;
  size: number;
  sha256: string;
}

export interface ReconcileExpectation {
  size: number;
  sha256: string;
}

export function selectReconcileCandidate(
  expected: ReconcileExpectation,
  candidates: readonly ReconcileCandidate[],
): ReconcileCandidate | undefined;
export function selectReconcileCandidate(
  candidates: readonly ReconcileCandidate[],
  expected: ReconcileExpectation,
): ReconcileCandidate | undefined;
export function selectReconcileCandidate(
  first: ReconcileExpectation | readonly ReconcileCandidate[],
  second: ReconcileExpectation | readonly ReconcileCandidate[],
): ReconcileCandidate | undefined {
  const expected = (
    Array.isArray(first) ? second : first
  ) as ReconcileExpectation;
  const candidates = (
    Array.isArray(first) ? first : second
  ) as readonly ReconcileCandidate[];
  if (!expected || typeof expected !== "object" || !Array.isArray(candidates)) {
    return undefined;
  }
  if (typeof expected.sha256 !== "string") return undefined;
  const sha = expected.sha256.trim();
  const size = expected.size;
  if (
    !isHex64(sha) ||
    typeof size !== "number" ||
    !Number.isFinite(size) ||
    size < 0
  ) {
    return undefined;
  }

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    if (typeof candidate.url !== "string" || !candidate.url) continue;
    if (candidate.size !== size) continue;
    if (typeof candidate.sha256 !== "string") continue;
    const candidateHash = candidate.sha256.trim();
    if (!isHex64(candidateHash)) continue;
    if (candidateHash.toLowerCase() !== sha.toLowerCase()) continue;
    return candidate;
  }
  return undefined;
}
