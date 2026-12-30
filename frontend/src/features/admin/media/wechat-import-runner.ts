/**
 * 微信图片导入编排器（纯 Node，可由 Node 24 原生加载 .ts）。
 *
 * - 整个状态变更流程包裹在 withImportLock(manifestLockPath(manifestPath)) 内。
 * - 逐组、逐张串行处理；每张先原子落盘 pending 再上传，成功/失败各自落盘。
 * - 本地模式基于真实 uploads 目录索引核验与对账；生产模式有界拉取近期媒体并做 size+sha256 核验。
 * - 上传/创建/更新仅在 uncertain 且对账确认不存在时最多重试一次，绝不盲目连续重传。
 * - 已发布、允许评论、slug 冲突或标题不符的组在任何上传前整组跳过。
 * - 清单与摘要不写入 client、Cookie、CSRF、密码等凭据，错误信息统一脱敏。
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { AdminMomentEdit } from "./wechat-import-client.ts";
import {
  buildMarkdownImageList,
  findGroupMoment,
  loadManifest,
  manifestLockPath,
  saveManifest,
  selectReconcileCandidate,
  upsertManifestRecord,
  withImportLock,
  type CandidateImage,
  type GroupInfo,
  type ManifestRecord,
  type ManifestState,
} from "./wechat-import.ts";
import {
  addLocalMediaUrl,
  buildLocalMediaIndex,
  findLocalMedia,
  type LocalMediaIndex,
} from "./wechat-local-media.ts";

// ---------------------------------------------------------------------------
// 公开类型
// ---------------------------------------------------------------------------

export interface WechatImportMediaItem {
  url: string;
  size: number;
}

export interface WechatImportMediaPage {
  items: readonly WechatImportMediaItem[];
  totalPages?: number;
  hasNext?: boolean;
}

/** 结构类型客户端接口：可直接传入 WechatApiClient，也可传测试 fake。 */
export interface WechatImportClient {
  uploadImage(input: { path: string; name?: string }): Promise<string>;
  listMediaPage(page: number): Promise<WechatImportMediaPage>;
  mediaHash(
    url: string,
    maxBytes?: number,
  ): Promise<{ size: number; sha256: string }>;
  getMoment(id: number): Promise<AdminMomentEdit | undefined>;
  findMomentIdBySlug(slug: string): Promise<number | undefined>;
  createDraft(input: {
    title: string;
    slug: string;
    content: string;
    momentDate: string;
  }): Promise<{ id: number; slug: string; url: string }>;
  updateDraft(
    existing: AdminMomentEdit,
    content: string,
    coverUrl?: string | null,
  ): Promise<{ id: number; slug: string; url: string }>;
}

export type MarkdownImageReplacement = {
  previousUrl: string;
  newUrl: string;
};

export type MarkdownImageReplacements =
  | readonly MarkdownImageReplacement[]
  | ReadonlyMap<string, string>
  | Readonly<Record<string, string>>;

export interface MergeMarkdownImagesOptions {
  urls?: readonly string[];
  additions?: readonly string[];
  replacements?: MarkdownImageReplacements;
}

export interface WechatImportProgressEvent {
  type:
    | "image-pending"
    | "image-uploaded"
    | "image-reused"
    | "image-failed"
    | "group-skipped"
    | "moment-created"
    | "moment-updated"
    | "moment-failed";
  groupKey: string;
  sourcePath?: string;
  url?: string;
  momentId?: number;
  message?: string;
}

export interface ImportWechatGroupsOptions {
  origin: "local" | "production";
  manifestPath: string;
  client: WechatImportClient;
  /** yyyy-MM-dd */
  momentDate: string;
  rootDir?: string;
  /** 仅明确同机本地驱动时传入：传入后启用本地 uploads 索引去重与对账。 */
  uploadsRoot?: string;
  sleep?: (ms: number) => Promise<void> | void;
  now?: () => Date | string | number;
  /** 接收可直接打印的可读进度字符串（错误文本已脱敏）。 */
  onProgress?: (message: string) => void;
  /** uncertain 对账确认不存在后、重试前的等待毫秒数，默认 1000。 */
  retryDelayMs?: number;
  /** 近期媒体最多拉取页数（有界），默认 3。 */
  recentMediaPages?: number;
}

export interface WechatImportSummary {
  /** 本次实际上传并核验成功的图片数（含上传超时后由对账确认属于本次上传的对象）。 */
  uploaded: number;
  /** 未触发本次上传、直接复用已有同 hash 媒体的对象数。 */
  reused: number;
  /** 单图处理失败的图片数。 */
  failed: number;
  /** 因已发布/允许评论/slug 或标题不符等安全原因整组跳过的组数。 */
  skippedGroups: number;
  momentsCreated: number;
  momentsUpdated: number;
  /** 图片已处理但草稿创建/更新或最终核验失败的组数。 */
  failedGroups: number;
}

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

const SLUG_PREFIX = "wechat-import-";
const DEFAULT_RETRY_DELAY_MS = 1_000;
const DEFAULT_RECENT_MEDIA_PAGES = 3;
const IMAGE_DESTINATION_PATTERN = /^(\s*)(?:<([^>]*)>|(\S+))([\s\S]*)$/;

interface MarkdownImageSpan {
  innerStart: number;
  innerEnd: number;
}

interface ProtectedRange {
  start: number;
  end: number;
}

/** 收集代码围栏（``` / ~~~，含闭合整段与未闭合至末尾）和行内反引号代码的保护区。 */
function findCodeProtectedRanges(content: string): ProtectedRange[] {
  const fenceRanges: ProtectedRange[] = [];
  let pos = 0;
  let fenceChar: string | null = null;
  let fenceLength = 0;
  let fenceStart = 0;

  while (pos < content.length) {
    const nl = content.indexOf("\n", pos);
    const lineEnd = nl === -1 ? content.length : nl;
    const rawLine = content.slice(pos, lineEnd);
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const nextPos = nl === -1 ? content.length : nl + 1;

    if (!fenceChar) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (open) {
        const seq = open[1];
        const ch = seq.charAt(0);
        const rest = line.slice((open.index ?? 0) + open[0].length);
        // CommonMark：反引号围栏的信息串里不能再出现反引号。
        if (ch !== "`" || !rest.includes("`")) {
          fenceChar = ch;
          fenceLength = seq.length;
          fenceStart = pos;
        }
      }
    } else {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close) {
        const seq = close[1];
        if (seq.charAt(0) === fenceChar && seq.length >= fenceLength) {
          fenceRanges.push({ start: fenceStart, end: nextPos });
          fenceChar = null;
          fenceLength = 0;
        }
      }
    }
    pos = nextPos;
  }
  if (fenceChar) {
    fenceRanges.push({ start: fenceStart, end: content.length });
  }

  // 在围栏之间的普通文本区间里识别 N 个反引号开、同等数量反引号闭的行内代码。
  const segments: ProtectedRange[] = [];
  let cursor = 0;
  for (const fence of fenceRanges) {
    if (cursor < fence.start)
      segments.push({ start: cursor, end: fence.start });
    cursor = Math.max(cursor, fence.end);
  }
  if (cursor < content.length) {
    segments.push({ start: cursor, end: content.length });
  }

  const ranges: ProtectedRange[] = [...fenceRanges];
  for (const seg of segments) {
    let i = seg.start;
    while (i < seg.end) {
      if (content[i] !== "`") {
        i += 1;
        continue;
      }
      let runLength = 0;
      while (i + runLength < seg.end && content[i + runLength] === "`") {
        runLength += 1;
      }
      const contentStart = i + runLength;
      let j = contentStart;
      let closedEnd = -1;
      while (j < seg.end) {
        if (content[j] !== "`") {
          j += 1;
          continue;
        }
        let closeRun = 0;
        while (j + closeRun < seg.end && content[j + closeRun] === "`") {
          closeRun += 1;
        }
        if (closeRun === runLength) {
          closedEnd = j + closeRun;
          break;
        }
        j += closeRun;
      }
      if (closedEnd === -1) {
        i = contentStart; // 未配对反引号按字面量处理
      } else {
        ranges.push({ start: i, end: closedEnd });
        i = closedEnd;
      }
    }
  }

  ranges.sort((a, b) => a.start - b.start);
  const merged: ProtectedRange[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

/** 扫描行内 Markdown 图片 `![alt](dest "title")`，支持括号配对、<...> 与转义，忽略代码区间/普通链接/正文文字。 */
function findMarkdownImageSpans(content: string): MarkdownImageSpan[] {
  const spans: MarkdownImageSpan[] = [];
  const protectedRanges = findCodeProtectedRanges(content);
  let i = 0;
  while (i < content.length - 3) {
    const covering = protectedRanges.find((r) => i >= r.start && i < r.end);
    if (covering) {
      i = covering.end;
      continue;
    }
    if (content[i] !== "!" || content[i + 1] !== "[") {
      i += 1;
      continue;
    }
    let backslashes = 0;
    for (let k = i - 1; k >= 0 && content[k] === "\\"; k--) backslashes += 1;
    if (backslashes % 2 === 1) {
      i += 2;
      continue;
    }

    let j = i + 2;
    let bracketDepth = 1;
    while (j < content.length && bracketDepth > 0) {
      const ch = content[j];
      if (ch === "\\") {
        j += 2;
        continue;
      }
      if (ch === "[") bracketDepth += 1;
      else if (ch === "]") bracketDepth -= 1;
      j += 1;
    }
    if (bracketDepth !== 0 || content[j] !== "(") {
      i += 2;
      continue;
    }

    const openParen = j;
    j += 1;
    let parenDepth = 1;
    let inAngle = false;
    let quoteChar: string | null = null;
    while (j < content.length && parenDepth > 0) {
      const ch = content[j];
      if (ch === "\\") {
        j += 2;
        continue;
      }
      if (quoteChar) {
        if (ch === quoteChar) quoteChar = null;
        j += 1;
        continue;
      }
      if (inAngle) {
        if (ch === ">") inAngle = false;
        j += 1;
        continue;
      }
      if (ch === "<") {
        inAngle = true;
        j += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        const prev = content[j - 1];
        if (prev === " " || prev === "\t" || prev === "\n" || prev === "\r") {
          quoteChar = ch;
          j += 1;
          continue;
        }
      }
      if (ch === "(") parenDepth += 1;
      else if (ch === ")") parenDepth -= 1;
      j += 1;
    }

    if (parenDepth !== 0) {
      i += 2;
      continue;
    }
    const overlapsCode = protectedRanges.some((r) => r.start < j && r.end > i);
    if (overlapsCode) {
      i += 2;
      continue;
    }
    spans.push({
      innerStart: openParen + 1,
      innerEnd: j - 1,
    });
    i = j;
  }
  return spans;
}

function extractImageDestinationUrl(inner: string): string {
  return mapMarkdownImageDestination(inner, (url) => url).url;
}

/** 提取正文中第一张真实 Markdown 图片的目的 URL（忽略代码中的伪图片由扫描器保证）。 */
export function extractFirstMarkdownImageUrl(content: string): string | null {
  for (const span of findMarkdownImageSpans(content)) {
    const inner = content.slice(span.innerStart, span.innerEnd);
    const url = extractImageDestinationUrl(inner).trim();
    if (url) return url;
  }
  return null;
}

function collectMarkdownImageUrls(content: string): Set<string> {
  const urls = new Set<string>();
  for (const span of findMarkdownImageSpans(content)) {
    const url = extractImageDestinationUrl(
      content.slice(span.innerStart, span.innerEnd),
    ).trim();
    if (url) urls.add(url);
  }
  return urls;
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function isHex64(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{64}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUncertainError(error: unknown): boolean {
  return isRecord(error) && error.uncertain === true;
}

function errorStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  const status = error.status;
  return typeof status === "number" ? status : undefined;
}

/** 脱敏错误文本：剔除 Cookie / CSRF / password / authorization / token 等敏感值并截断。 */
export function sanitizeImportError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "未知错误";
  const cleaned = raw
    .replace(
      /((?:"[^"]*(?:cookie|csrf|password|token|authorization|secret)[^"]*"|cookie|set-cookie|csrf(?:[-_ ]?token)?|x-csrf-token|password|authorization)\s*[:=]\s*)"[^"]*"/gi,
      '$1"[redacted]"',
    )
    .replace(
      /\b(?:set-cookie|cookie)\b\s*[:=]\s*[^\r\n]*/gi,
      "cookie=[redacted]",
    )
    .replace(
      /\b(?:proxy-authorization|authorization)\b\s*[:=]\s*[^\r\n]*/gi,
      "authorization=[redacted]",
    )
    .replace(
      /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi,
      "auth-scheme=[redacted]",
    )
    .replace(
      /\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g,
      "[redacted-jwt]",
    )
    .replace(
      /((?:x-csrf-token|csrf[-_ ]?token|csrf|password|passwd|authorization|token)\s*[:=]\s*)\S+/gi,
      "$1[redacted]",
    )
    .replace(
      /\b(password|passwd|csrf|token)\s+(?=[^\s]*[0-9A-Za-z_-]{4})[^\s,;]+/gi,
      "$1 [redacted]",
    )
    .trim();
  return (cleaned || "操作失败").slice(0, 400);
}

/** 确定性 ASCII slug：wechat-import- + sha256(origin + groupKey) 前 32 hex（总长 46）。 */
export function buildWechatImportSlug(
  origin: string,
  groupKey: string,
): string {
  return `${SLUG_PREFIX}${sha256Hex(`${origin}${groupKey}`).slice(0, 32)}`;
}

// ---------------------------------------------------------------------------
// Markdown 合并（纯函数）
// ---------------------------------------------------------------------------

function normalizeReplacements(
  input: MarkdownImageReplacements | undefined,
): MarkdownImageReplacement[] {
  if (!input) return [];
  let raw: { previousUrl: unknown; newUrl: unknown }[] = [];
  if (Array.isArray(input)) {
    raw = input.map((entry) => ({
      previousUrl: isRecord(entry) ? entry.previousUrl : undefined,
      newUrl: isRecord(entry) ? entry.newUrl : undefined,
    }));
  } else if (input instanceof Map) {
    raw = [...input.entries()].map(([previousUrl, newUrl]) => ({
      previousUrl,
      newUrl,
    }));
  } else if (isRecord(input)) {
    raw = Object.entries(input).map(([previousUrl, newUrl]) => ({
      previousUrl,
      newUrl,
    }));
  }
  return raw.filter(
    (entry): entry is MarkdownImageReplacement =>
      typeof entry.previousUrl === "string" &&
      entry.previousUrl.length > 0 &&
      typeof entry.newUrl === "string" &&
      entry.newUrl.length > 0 &&
      entry.previousUrl !== entry.newUrl,
  );
}

function mapMarkdownImageDestination(
  inner: string,
  transform: (url: string) => string,
): { text: string; url: string } {
  const match = IMAGE_DESTINATION_PATTERN.exec(inner);
  if (!match) {
    const trimmed = inner.trim();
    return { text: inner, url: trimmed };
  }
  const leading = match[1] ?? "";
  const angleUrl = match[2];
  const bareUrl = match[3];
  const tail = match[4] ?? "";
  const url = angleUrl !== undefined ? angleUrl : (bareUrl ?? "");
  const nextUrl = transform(url);
  if (nextUrl === url) return { text: inner, url };
  const nextDestination = angleUrl !== undefined ? `<${nextUrl}>` : nextUrl;
  return { text: `${leading}${nextDestination}${tail}`, url: nextUrl };
}

/**
 * 合并 Markdown 图片：
 * - 先在图片语法 `![alt](url)` 的目的地址上做 previousUrl→newUrl 替换（正文普通文字、普通链接不动）；
 * - 再按顺序追加 content 中尚不存在的 url，去除输入重复；
 * - 不删除任何已有文本或图片；无变化时原样返回。
 */
export function mergeMarkdownImages(
  content: string,
  urlsOrOptions?:
    readonly string[] | MergeMarkdownImagesOptions | MarkdownImageReplacements,
  replacementsOrUrls?: MarkdownImageReplacements | readonly string[],
): string {
  let urls: readonly string[] = [];
  let rawReplacements: MarkdownImageReplacements | undefined;

  const isStringArray = (value: unknown): value is readonly string[] =>
    Array.isArray(value) && value.every((entry) => typeof entry === "string");

  if (isStringArray(replacementsOrUrls)) {
    urls = replacementsOrUrls;
  } else {
    rawReplacements = replacementsOrUrls;
  }

  if (Array.isArray(urlsOrOptions)) {
    const first: unknown = urlsOrOptions[0];
    if (isRecord(first) && "previousUrl" in first) {
      rawReplacements = urlsOrOptions as MarkdownImageReplacement[];
      if (!isStringArray(replacementsOrUrls)) urls = [];
    } else {
      urls = urlsOrOptions as readonly string[];
      if (
        replacementsOrUrls !== undefined &&
        !isStringArray(replacementsOrUrls)
      ) {
        rawReplacements = replacementsOrUrls;
      }
    }
  } else if (urlsOrOptions instanceof Map) {
    rawReplacements = urlsOrOptions;
  } else if (isRecord(urlsOrOptions)) {
    if (
      "urls" in urlsOrOptions ||
      "additions" in urlsOrOptions ||
      "replacements" in urlsOrOptions
    ) {
      const options = urlsOrOptions as MergeMarkdownImagesOptions;
      urls = [...(options.urls ?? []), ...(options.additions ?? [])];
      rawReplacements = options.replacements;
    } else {
      rawReplacements = urlsOrOptions;
    }
  }

  const normalizedReplacements = normalizeReplacements(rawReplacements);
  const replacementMap = new Map<string, string>();
  for (const entry of normalizedReplacements) {
    if (!replacementMap.has(entry.previousUrl)) {
      replacementMap.set(entry.previousUrl, entry.newUrl);
    }
  }

  let nextContent = content;
  if (replacementMap.size > 0) {
    const spans = findMarkdownImageSpans(content);
    let rebuilt = "";
    let cursor = 0;
    for (const span of spans) {
      rebuilt += content.slice(cursor, span.innerStart);
      const inner = content.slice(span.innerStart, span.innerEnd);
      const mapped = mapMarkdownImageDestination(inner, (url) => {
        return replacementMap.get(url) ?? url;
      });
      rebuilt += mapped.text;
      cursor = span.innerEnd;
    }
    rebuilt += content.slice(cursor);
    nextContent = rebuilt;
  }

  const existingImageUrls = new Set<string>();
  for (const span of findMarkdownImageSpans(nextContent)) {
    const inner = nextContent.slice(span.innerStart, span.innerEnd);
    const url = extractImageDestinationUrl(inner);
    if (url) existingImageUrls.add(url);
  }

  const missingUrls: string[] = [];
  const queued = new Set<string>();
  for (const rawUrl of urls) {
    if (typeof rawUrl !== "string") continue;
    const url = rawUrl.trim();
    if (!url || existingImageUrls.has(url) || queued.has(url)) continue;
    queued.add(url);
    missingUrls.push(url);
  }

  if (missingUrls.length === 0) return nextContent;
  const appended = buildMarkdownImageList(missingUrls);
  if (nextContent.trim().length === 0) return appended;
  return `${nextContent.replace(/\s+$/u, "")}\n\n${appended}`;
}

// ---------------------------------------------------------------------------
// 编排器
// ---------------------------------------------------------------------------

type ReconcileOutcome =
  | { kind: "found"; url: string }
  | { kind: "absent" }
  | { kind: "inconclusive"; detail: string };

type GroupGate =
  | { kind: "ok"; moment?: AdminMomentEdit }
  | { kind: "skip"; reason: string }
  | { kind: "error"; reason: string };

type WriteAttempt<T> =
  { ok: true; value: T } | { ok: false; uncertain: boolean; error: unknown };

function validateOptions(options: ImportWechatGroupsOptions): void {
  if (!options || typeof options !== "object") {
    throw new TypeError("options 必须提供");
  }
  if (
    typeof options.origin !== "string" ||
    options.origin.trim().length === 0
  ) {
    throw new TypeError("origin 必须是非空字符串");
  }
  if (
    typeof options.manifestPath !== "string" ||
    options.manifestPath.trim().length === 0
  ) {
    throw new TypeError("manifestPath 必须是非空字符串");
  }
  if (
    typeof options.momentDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(options.momentDate) ||
    Number.isNaN(Date.parse(`${options.momentDate}T00:00:00.000Z`))
  ) {
    throw new TypeError("momentDate 必须是有效的 yyyy-MM-dd 日期");
  }
  if (options.uploadsRoot !== undefined) {
    if (
      typeof options.uploadsRoot !== "string" ||
      options.uploadsRoot.trim().length === 0
    ) {
      throw new TypeError("uploadsRoot 必须是非空字符串");
    }
  }
  const client = options.client as Partial<WechatImportClient> | undefined;
  const methods: (keyof WechatImportClient)[] = [
    "uploadImage",
    "listMediaPage",
    "mediaHash",
    "getMoment",
    "findMomentIdBySlug",
    "createDraft",
    "updateDraft",
  ];
  for (const method of methods) {
    if (!client || typeof client[method] !== "function") {
      throw new TypeError(`client.${method} 必须是函数`);
    }
  }
}

function isDraftClosed(moment: AdminMomentEdit): boolean {
  return moment.status === "draft" && moment.allowComment === false;
}

function resolveCoverUrlAfterReplacements(
  coverUrl: string | null,
  replacements: readonly MarkdownImageReplacement[],
): string | null {
  if (coverUrl === null) return null;
  for (const entry of replacements) {
    if (entry.previousUrl === coverUrl) return entry.newUrl;
  }
  return coverUrl;
}

function computeUpdateExpectedCover(
  coverUrl: string | null,
  nextContent: string,
  replacements: readonly MarkdownImageReplacement[],
): string | null {
  // 后端在封面为空时自动回填正文首图，因此更新 null 封面直接期望首图 URL（无图才为 null）。
  if (coverUrl === null) return extractFirstMarkdownImageUrl(nextContent);
  return resolveCoverUrlAfterReplacements(coverUrl, replacements);
}

/** linked 更新与 -2 接管共用同一目标合并函数：替换 previous 图片与封面、追加缺失 URL。 */
function buildMergeTarget(
  desiredUrls: readonly string[],
  replacements: readonly MarkdownImageReplacement[],
): (
  baseContent: string,
  currentCover: string | null,
) => {
  content: string;
  coverUrl: string | null;
} {
  return (baseContent, currentCover) => {
    const content = mergeMarkdownImages(baseContent, desiredUrls, replacements);
    const coverUrl = computeUpdateExpectedCover(
      currentCover,
      content,
      replacements,
    );
    return { content, coverUrl };
  };
}

interface ExpectedDraftCheck {
  slug: string;
  title: string;
  content: string;
  coverUrl: string | null;
}

function isExpectedDraftState(
  moment: AdminMomentEdit,
  expected: ExpectedDraftCheck,
): boolean {
  return (
    isDraftClosed(moment) &&
    moment.slug === expected.slug &&
    moment.title === expected.title &&
    moment.content === expected.content &&
    moment.coverUrl === expected.coverUrl
  );
}

function matchesBytes(
  actual: { size: number; sha256: string },
  expectedSize: number,
  expectedSha256: string,
): boolean {
  return (
    actual.size === expectedSize &&
    typeof actual.sha256 === "string" &&
    actual.sha256.toLowerCase() === expectedSha256.toLowerCase()
  );
}

export async function importWechatGroups(
  groups: readonly GroupInfo<CandidateImage>[],
  options: ImportWechatGroupsOptions,
): Promise<WechatImportSummary> {
  validateOptions(options);
  if (!Array.isArray(groups)) {
    throw new TypeError("groups 必须是数组");
  }

  const { origin, manifestPath, client, momentDate, uploadsRoot } = options;
  const sleepFn = async (ms: number): Promise<void> => {
    if (options.sleep) await options.sleep(ms);
    else {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      });
    }
  };
  const retryDelayMs =
    options.retryDelayMs !== undefined &&
    Number.isFinite(options.retryDelayMs) &&
    options.retryDelayMs >= 0
      ? options.retryDelayMs
      : DEFAULT_RETRY_DELAY_MS;
  const maxRecentPages = (() => {
    const raw = options.recentMediaPages;
    if (raw === undefined || !Number.isFinite(raw)) {
      return DEFAULT_RECENT_MEDIA_PAGES;
    }
    return Math.min(10, Math.max(1, Math.floor(raw)));
  })();

  const nowIso = (): string => {
    const value = options.now ? options.now() : new Date();
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "number") return new Date(value).toISOString();
    if (typeof value === "string" && value.trim().length > 0) return value;
    return new Date().toISOString();
  };

  const report = (message: string): void => {
    if (!options.onProgress) return;
    try {
      options.onProgress(message);
    } catch {
      // 进度观察器异常不影响导入主流程。
    }
  };

  return withImportLock(manifestLockPath(manifestPath), async () => {
    let state: ManifestState = await loadManifest(manifestPath, { origin });
    const initialRecordBySource = new Map<string, ManifestRecord>();
    for (const record of state.records) {
      if (!initialRecordBySource.has(record.sourcePath)) {
        initialRecordBySource.set(record.sourcePath, record);
      }
    }

    let localIndex: LocalMediaIndex | undefined = uploadsRoot
      ? await buildLocalMediaIndex(uploadsRoot)
      : undefined;

    const hashCache = new Map<string, { size: number; sha256: string }>();
    /** 本次运行 uploadImage 返回过的 URL -> 已知 size（即便首次核验瞬断失败也持续参与后续核验）。 */
    const knownUploadedUrls = new Map<string, number>();
    let cachedRecentItems: { url: string; size: number }[] | undefined;

    const summary: WechatImportSummary = {
      uploaded: 0,
      reused: 0,
      failed: 0,
      skippedGroups: 0,
      momentsCreated: 0,
      momentsUpdated: 0,
      failedGroups: 0,
    };

    async function persist(): Promise<void> {
      await saveManifest(manifestPath, state);
    }

    async function hashForUrl(
      url: string,
      forceRefresh = false,
      maxBytes?: number,
    ): Promise<{ size: number; sha256: string }> {
      if (!forceRefresh) {
        const cached = hashCache.get(url);
        if (cached) return cached;
      }
      const result =
        maxBytes !== undefined
          ? await client.mediaHash(url, maxBytes)
          : await client.mediaHash(url);
      if (
        !result ||
        typeof result.size !== "number" ||
        !Number.isFinite(result.size) ||
        !isHex64(result.sha256)
      ) {
        throw new Error("mediaHash 返回了不合法的 size/sha256");
      }
      const normalized = { size: result.size, sha256: result.sha256 };
      hashCache.set(url, normalized);
      return normalized;
    }

    function withKnownUploadedUrls(
      items: { url: string; size: number }[],
    ): { url: string; size: number }[] {
      if (knownUploadedUrls.size === 0) return items;
      const merged: { url: string; size: number }[] = [];
      const seen = new Set<string>();
      for (const [url, size] of knownUploadedUrls) {
        seen.add(url);
        merged.push({ url, size });
      }
      for (const item of items) {
        if (seen.has(item.url)) continue;
        seen.add(item.url);
        merged.push(item);
      }
      return merged;
    }

    async function listRecent(
      forceRefresh: boolean,
    ): Promise<{ url: string; size: number }[]> {
      if (cachedRecentItems && !forceRefresh) {
        return withKnownUploadedUrls(cachedRecentItems);
      }
      const collected: { url: string; size: number }[] = [];
      const seen = new Set<string>();
      for (let page = 1; page <= maxRecentPages; page++) {
        const result = await client.listMediaPage(page);
        const items = Array.isArray(result?.items) ? result.items : [];
        for (const item of items) {
          if (!item || typeof item.url !== "string" || !item.url.trim()) {
            continue;
          }
          if (typeof item.size !== "number" || !Number.isFinite(item.size)) {
            continue;
          }
          if (seen.has(item.url)) continue;
          seen.add(item.url);
          collected.push({ url: item.url, size: item.size });
        }
        const totalPages =
          typeof result?.totalPages === "number" &&
          Number.isInteger(result.totalPages) &&
          result.totalPages > 0
            ? result.totalPages
            : undefined;
        const hasNext =
          typeof result?.hasNext === "boolean"
            ? result.hasNext
            : totalPages !== undefined
              ? page < totalPages
              : false;
        if (!hasNext || (totalPages !== undefined && page >= totalPages)) {
          break;
        }
      }
      cachedRecentItems = collected;
      return withKnownUploadedUrls(collected);
    }

    async function searchRecentLibrary(
      size: number,
      uploadSha256: string,
      forceRefresh: boolean,
    ): Promise<string | undefined> {
      if (forceRefresh) hashCache.clear();
      const recent = await listRecent(forceRefresh);
      const hashedUrls = new Set<string>();
      for (const item of recent) {
        if (item.size !== size || hashedUrls.has(item.url)) continue;
        hashedUrls.add(item.url);
        let hashed: { size: number; sha256: string };
        try {
          hashed = await hashForUrl(item.url, forceRefresh, size);
        } catch (error) {
          if (errorStatus(error) === 404) continue;
          throw error; // 未命中前遇非 404 无法核验仍保守失败，不能据此判定不存在
        }
        // 一旦精确匹配立即返回，不再 hash 后续无关候选（避免后续无关 500 破坏已确认结果）。
        const matched = selectReconcileCandidate(
          { size, sha256: uploadSha256 },
          [
            {
              url: item.url,
              size: hashed.size,
              sha256: hashed.sha256,
            },
          ],
        );
        if (matched) return matched.url;
      }
      return undefined;
    }

    /** 返回核验通过的 URL；明确不存在(404)或内容不一致返回 undefined；无法核验抛错。 */
    async function verifyRemoteManifestUrl(
      url: string,
      size: number,
      uploadSha256: string,
    ): Promise<string | undefined> {
      let actual: { size: number; sha256: string };
      try {
        actual = await hashForUrl(url, false, size);
      } catch (error) {
        if (errorStatus(error) === 404) return undefined;
        throw new Error(
          `无法核验清单中的媒体 URL（${sanitizeImportError(error)}），已停止直接重传`,
        );
      }
      return matchesBytes(actual, size, uploadSha256) ? url : undefined;
    }

    async function verifyUploadedBytes(
      rawUrl: string,
      size: number,
      uploadSha256: string,
    ): Promise<string> {
      if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
        throw new Error("上传接口未返回有效的媒体 URL");
      }
      if (localIndex && uploadsRoot) {
        let entry;
        try {
          entry = await addLocalMediaUrl(localIndex, uploadsRoot, rawUrl);
        } catch (error) {
          throw new Error(
            `无法读取上传后的本地媒体文件以核验字节：${sanitizeImportError(error)}`,
          );
        }
        if (!matchesBytes(entry, size, uploadSha256)) {
          throw new Error("上传后的本地文件大小或 SHA-256 与上传字节不一致");
        }
        return entry.url;
      }

      let actual: { size: number; sha256: string };
      try {
        actual = await hashForUrl(rawUrl, true, size);
      } catch (error) {
        throw new Error(
          `上传后无法通过 mediaHash 核验媒体字节：${sanitizeImportError(error)}`,
        );
      }
      if (!matchesBytes(actual, size, uploadSha256)) {
        throw new Error("上传后的媒体大小或 SHA-256 与上传字节不一致");
      }
      if (cachedRecentItems) {
        cachedRecentItems = [
          { url: rawUrl, size },
          ...cachedRecentItems.filter((item) => item.url !== rawUrl),
        ];
      }
      return rawUrl;
    }

    async function reconcileUploadAfterUncertain(
      size: number,
      uploadSha256: string,
    ): Promise<ReconcileOutcome> {
      try {
        if (localIndex && uploadsRoot) {
          // 重新扫描磁盘真实文件，绝不信内存中的旧索引。
          localIndex = await buildLocalMediaIndex(uploadsRoot);
          const hit = findLocalMedia(localIndex, { size, uploadSha256 });
          return hit ? { kind: "found", url: hit.url } : { kind: "absent" };
        }
        // 强制刷新近期列表与已缓存 hash，避免超时前缓存掩盖刚落盘的对象。
        const found = await searchRecentLibrary(size, uploadSha256, true);
        return found ? { kind: "found", url: found } : { kind: "absent" };
      } catch (error) {
        return {
          kind: "inconclusive",
          detail: sanitizeImportError(error),
        };
      }
    }

    async function resolveExistingImageUrl(
      sourcePath: string,
      size: number,
      uploadSha256: string,
    ): Promise<string | undefined> {
      if (localIndex && uploadsRoot) {
        const sameSource = initialRecordBySource.get(sourcePath);
        if (
          sameSource &&
          sameSource.status === "uploaded" &&
          sameSource.size === size &&
          sameSource.uploadSha256.toLowerCase() === uploadSha256 &&
          sameSource.url
        ) {
          const byManifestUrl = findLocalMedia(localIndex, {
            url: sameSource.url,
            size,
            uploadSha256,
          });
          if (byManifestUrl) return byManifestUrl.url;
        }
        // findLocalMedia 优先 byUrl，再回退同 size+hash 的其它本地对象。
        const anyLocal = findLocalMedia(localIndex, { size, uploadSha256 });
        if (anyLocal) return anyLocal.url;

        for (const record of state.records) {
          if (
            record.sourcePath === sourcePath ||
            record.status !== "uploaded" ||
            record.size !== size ||
            record.uploadSha256.toLowerCase() !== uploadSha256 ||
            !record.url
          ) {
            continue;
          }
          const other = findLocalMedia(localIndex, {
            url: record.url,
            size,
            uploadSha256,
          });
          if (other) return other.url;
        }
        return undefined;
      }

      // 无本地索引：先核验本来源 uploaded 清单 URL，再核验同上传 hash 的其它 uploaded 记录。
      const checkedUrls = new Set<string>();
      const sameSource = initialRecordBySource.get(sourcePath);
      const manifestCandidates: ManifestRecord[] = [];
      if (sameSource) manifestCandidates.push(sameSource);
      for (const record of state.records) {
        if (record.sourcePath !== sourcePath) manifestCandidates.push(record);
      }
      for (const record of manifestCandidates) {
        // pending/failed 记录中保存的上传返回 URL 也必须先经 mediaHash 核验，不能直接忽略后盲传。
        if (
          record.size !== size ||
          record.uploadSha256.toLowerCase() !== uploadSha256 ||
          !record.url ||
          checkedUrls.has(record.url)
        ) {
          continue;
        }
        checkedUrls.add(record.url);
        const verified = await verifyRemoteManifestUrl(
          record.url,
          size,
          uploadSha256,
        );
        if (verified) return verified;
      }

      return searchRecentLibrary(size, uploadSha256, false);
    }

    async function uploadWithReconcile(
      filePath: string,
      name: string,
      size: number,
      uploadSha256: string,
      onUrlReturned: (url: string) => Promise<void>,
    ): Promise<string> {
      const attemptOnce = async (): Promise<WriteAttempt<string>> => {
        try {
          const url = await client.uploadImage({ path: filePath, name });
          return { ok: true, value: url };
        } catch (error) {
          if (!isUncertainError(error)) throw error;
          return { ok: false, uncertain: true, error };
        }
      };

      const verifyReturnedUrl = async (
        returnedUrl: string,
      ): Promise<string> => {
        if (typeof returnedUrl === "string" && returnedUrl.trim().length > 0) {
          // 拿到 URL 立即登记已知候选并把 URL 写入 pending 落盘，再尝试 mediaHash 核验。
          knownUploadedUrls.set(returnedUrl, size);
          if (cachedRecentItems) {
            cachedRecentItems = [
              { url: returnedUrl, size },
              ...cachedRecentItems.filter((i) => i.url !== returnedUrl),
            ];
          }
          await onUrlReturned(returnedUrl);
        }
        return verifyUploadedBytes(returnedUrl, size, uploadSha256);
      };

      const first = await attemptOnce();
      if (first.ok) {
        return verifyReturnedUrl(first.value);
      }

      const firstReconcile = await reconcileUploadAfterUncertain(
        size,
        uploadSha256,
      );
      if (firstReconcile.kind === "found") return firstReconcile.url;
      if (firstReconcile.kind === "inconclusive") {
        throw new Error(
          `上传结果不确定且首次对账无法确认是否存在，未盲目重传（${firstReconcile.detail}）`,
        );
      }

      // 首次对账确认不存在后，才等待并重试一次。
      await sleepFn(retryDelayMs);
      const second = await attemptOnce();
      if (second.ok) {
        return verifyReturnedUrl(second.value);
      }

      // 第二次仍不确定：再对账一次，仍无则失败，绝不第三次上传。
      const secondReconcile = await reconcileUploadAfterUncertain(
        size,
        uploadSha256,
      );
      if (secondReconcile.kind === "found") return secondReconcile.url;
      throw new Error(
        secondReconcile.kind === "inconclusive"
          ? `两次上传均不确定且二次对账无法确认，已停止重传（${secondReconcile.detail}）`
          : "两次上传均不确定且二次对账仍未找到媒体，已停止重传",
      );
    }

    async function resolveGroupGate(
      group: GroupInfo<CandidateImage>,
      expectedSlug: string,
    ): Promise<GroupGate> {
      const link = findGroupMoment(state, group.groupKey);
      if (link?.momentId !== undefined) {
        let moment: AdminMomentEdit | undefined;
        try {
          moment = await client.getMoment(link.momentId);
        } catch (error) {
          return {
            kind: "error",
            reason: `读取清单关联记录异常（401/500/网络），上传前终止本组：${sanitizeImportError(error)}`,
          };
        }
        if (moment) {
          if (!isDraftClosed(moment)) {
            return {
              kind: "skip",
              reason: "关联记录非草稿或已开启评论，整组跳过",
            };
          }
          if (link.slug && moment.slug !== link.slug) {
            return {
              kind: "skip",
              reason: "清单 slug 与记录 slug 不一致，整组跳过",
            };
          }
          if (moment.slug !== expectedSlug || moment.title !== group.title) {
            return {
              kind: "skip",
              reason: "关联记录 slug/title 与本组确定性身份不符，整组跳过",
            };
          }
          return { kind: "ok", moment };
        }
        // 关联 ID 已 404 不存在：继续按确定 slug 查找或后续新建。
      }

      let foundId: number | undefined;
      try {
        foundId = await client.findMomentIdBySlug(expectedSlug);
      } catch (error) {
        return {
          kind: "error",
          reason: `按 slug 预检异常（401/500/网络），上传前终止本组：${sanitizeImportError(error)}`,
        };
      }
      if (foundId === undefined) return { kind: "ok" };

      let bySlug: AdminMomentEdit | undefined;
      try {
        bySlug = await client.getMoment(foundId);
      } catch (error) {
        return {
          kind: "error",
          reason: `读取 slug 对应记录异常，上传前终止本组：${sanitizeImportError(error)}`,
        };
      }
      if (!bySlug) {
        return {
          kind: "error",
          reason:
            "slug 查询命中后记录读取为不存在（竞态不可确认），上传前终止本组",
        };
      }
      if (
        bySlug.title !== group.title ||
        !isDraftClosed(bySlug) ||
        bySlug.slug !== expectedSlug
      ) {
        return {
          kind: "skip",
          reason:
            "同 slug 记录标题/draft/allowComment 校验不符，拒绝接管并整组跳过",
        };
      }
      return { kind: "ok", moment: bySlug };
    }

    async function persistGroupLinkage(
      groupKey: string,
      momentId: number,
      slug: string,
      verifiedContent?: string,
    ): Promise<void> {
      const includedImageUrls =
        verifiedContent !== undefined
          ? collectMarkdownImageUrls(verifiedContent)
          : undefined;
      const groupRecords = state.records.filter(
        (record) => record.groupKey === groupKey,
      );
      if (groupRecords.length === 0) return;
      for (const record of groupRecords) {
        // 只有 status==="uploaded" 且已包含在本次最终核验草稿中的记录才清 previousUrl；
        // pending/failed（或未进入最终草稿）的记录一律保留 previousUrl 供下次重试替换。
        const canClearPreviousUrl =
          includedImageUrls !== undefined &&
          record.status === "uploaded" &&
          includedImageUrls.has(record.url);
        state = upsertManifestRecord(state, {
          sourcePath: record.sourcePath,
          momentId,
          slug,
          ...(canClearPreviousUrl ? { previousUrl: "" } : {}),
        });
      }
      await persist();
    }

    async function fetchVerifiedDraft(
      id: number,
      expected: ExpectedDraftCheck,
    ): Promise<AdminMomentEdit | undefined> {
      try {
        const moment = await client.getMoment(id);
        if (moment && isExpectedDraftState(moment, expected)) {
          return moment;
        }
        return undefined;
      } catch {
        return undefined;
      }
    }

    async function runUpdateFlow(
      momentId: number,
      expectedSlug: string,
      expectedTitle: string,
      buildTarget: (
        baseContent: string,
        currentCover: string | null,
      ) => { content: string; coverUrl: string | null },
    ): Promise<
      | { ok: true; moment: AdminMomentEdit; updated: boolean }
      | { ok: false; error: string }
    > {
      const callOnce = async (
        baseMoment: AdminMomentEdit,
        targetContent: string,
        targetCover: string | null,
      ): Promise<WriteAttempt<unknown>> => {
        try {
          await client.updateDraft(baseMoment, targetContent, targetCover);
          return { ok: true, value: undefined };
        } catch (error) {
          if (!isUncertainError(error)) {
            return { ok: false, uncertain: false, error };
          }
          return { ok: false, uncertain: true, error };
        }
      };

      let lastFailure = "更新未成功";

      // 最多 2 次更新尝试；每次尝试前都必须重新 GET 最新记录、重新 merge，绝不使用旧快照覆盖。
      for (let attempt = 1; attempt <= 2; attempt++) {
        let fresh: AdminMomentEdit | undefined;
        try {
          fresh = await client.getMoment(momentId);
        } catch (error) {
          return {
            ok: false,
            error: `更新前重新 GET 失败，拒绝盲写：${sanitizeImportError(error)}`,
          };
        }
        if (!fresh) {
          return { ok: false, error: "更新前 GET 未找到目标记录" };
        }
        if (!isDraftClosed(fresh)) {
          return {
            ok: false,
            error: "重新 GET 发现记录已发布或开启评论，拒绝更新",
          };
        }
        if (fresh.slug !== expectedSlug || fresh.title !== expectedTitle) {
          return {
            ok: false,
            error: "重新 GET 发现 slug/title 与目标组不符，拒绝更新",
          };
        }

        const target = buildTarget(fresh.content, fresh.coverUrl);
        if (
          fresh.content === target.content &&
          fresh.coverUrl === target.coverUrl
        ) {
          // 最新一次 GET 已证明 draft/comments/slug/title/content/cover 全部满足期望。
          return { ok: true, moment: fresh, updated: false };
        }

        const expected: ExpectedDraftCheck = {
          slug: expectedSlug,
          title: expectedTitle,
          content: target.content,
          coverUrl: target.coverUrl,
        };

        const attemptResult = await callOnce(
          fresh,
          target.content,
          target.coverUrl,
        );
        if (attemptResult.ok) {
          const verified = await fetchVerifiedDraft(momentId, expected);
          if (verified) return { ok: true, moment: verified, updated: true };
          return {
            ok: false,
            error:
              "更新后最终 GET 核验 slug/title/draft/allowComment/content/coverUrl 未通过",
          };
        }
        if (!attemptResult.uncertain) {
          return {
            ok: false,
            error: sanitizeImportError(attemptResult.error),
          };
        }

        // uncertain：立即 GET 对账目标正文+封面是否已生效。
        const reconciled = await fetchVerifiedDraft(momentId, expected);
        if (reconciled) {
          return { ok: true, moment: reconciled, updated: true };
        }
        lastFailure =
          attempt === 1
            ? "第一次更新不确定且对账未确认正文与封面同时生效，准备重新 GET 合并后安全重试"
            : "两次更新均不确定且 GET 对账未确认目标正文与封面，已停止重试";
      }

      return { ok: false, error: lastFailure };
    }

    type CreateReconcile =
      | { kind: "found"; moment: AdminMomentEdit }
      | { kind: "absent" }
      | { kind: "blocked" };

    type CreateFlowResult =
      | {
          ok: true;
          moment: AdminMomentEdit;
          countAsCreated: boolean;
          /** create 产生了未关联的 -2 冲突草稿，需要人工审核提示与非零失败计数。 */
          needsReview?: boolean;
        }
      | {
          ok: false;
          error: string;
          momentId?: number;
          slug?: string;
        };

    async function runCreateFlow(
      group: GroupInfo<CandidateImage>,
      expectedSlug: string,
      content: string,
      desiredUrls: readonly string[],
      replacements: readonly MarkdownImageReplacement[],
    ): Promise<CreateFlowResult> {
      const input = {
        title: group.title,
        slug: expectedSlug,
        content,
        momentDate,
      };
      const callOnce = async (): Promise<
        WriteAttempt<{ id: number; slug: string }>
      > => {
        try {
          const saved = await client.createDraft(input);
          return { ok: true, value: saved };
        } catch (error) {
          if (!isUncertainError(error)) {
            return { ok: false, uncertain: false, error };
          }
          return { ok: false, uncertain: true, error };
        }
      };

      // create 固定 coverUrl:null 提交，后端回填正文首图；settleFound 必须同时核验全部期望字段。
      const expectedCreateCover = extractFirstMarkdownImageUrl(content);
      const settleFound = async (
        moment: AdminMomentEdit,
      ): Promise<CreateFlowResult> => {
        const expected: ExpectedDraftCheck = {
          slug: expectedSlug,
          title: group.title,
          content,
          coverUrl: expectedCreateCover,
        };
        if (isExpectedDraftState(moment, expected)) {
          return { ok: true, moment, countAsCreated: true };
        }
        return {
          ok: false,
          error:
            "create 对账草稿的 slug/title/draft/allowComment/content/coverUrl 核验未通过",
          momentId: moment.id,
          slug: moment.slug,
        };
      };

      const reconcileBySlug = async (): Promise<CreateReconcile> => {
        let id: number | undefined;
        try {
          id = await client.findMomentIdBySlug(expectedSlug);
        } catch {
          return { kind: "blocked" }; // 无法确认不存在 -> 绝不重试 create
        }
        if (id === undefined) return { kind: "absent" };
        let moment: AdminMomentEdit | undefined;
        try {
          moment = await client.getMoment(id);
        } catch {
          return { kind: "blocked" };
        }
        if (
          !moment ||
          moment.slug !== expectedSlug ||
          moment.title !== group.title ||
          !isDraftClosed(moment)
        ) {
          return { kind: "blocked" };
        }
        return { kind: "found", moment };
      };

      // create 返回 -2 等非期望 slug：绝不绑定/计入该响应成功，按确定 slug 找到匹配草稿后走与 linked 相同的更新合并流程。
      const handleUnexpectedSlug = async (): Promise<CreateFlowResult> => {
        const rec = await reconcileBySlug();
        if (rec.kind !== "found") {
          return {
            ok: false,
            error:
              "createDraft 返回非确定 slug，且按确定 slug 对账未找到可接管的匹配草稿",
          };
        }
        const merged = await runUpdateFlow(
          rec.moment.id,
          expectedSlug,
          group.title,
          buildMergeTarget(desiredUrls, replacements),
        );
        if (!merged.ok) {
          return {
            ok: false,
            error: `按确定 slug 接管草稿时合并/核验失败：${merged.error}`,
          };
        }
        return {
          ok: true,
          moment: merged.moment,
          countAsCreated: false,
          needsReview: true,
        };
      };

      const handleSuccessResponse = async (saved: {
        id: number;
        slug: string;
      }): Promise<CreateFlowResult> => {
        if (!saved || !Number.isSafeInteger(saved.id) || saved.id <= 0) {
          return { ok: false, error: "createDraft 返回了非法的草稿 ID" };
        }
        if (saved.slug !== expectedSlug) {
          return handleUnexpectedSlug();
        }
        const verified = await fetchVerifiedDraft(saved.id, {
          slug: expectedSlug,
          title: group.title,
          content,
          coverUrl: expectedCreateCover,
        });
        if (!verified) {
          return {
            ok: false,
            error:
              "新建后最终 GET 核验 slug/title/draft/allowComment/content/coverUrl 未通过",
            momentId: saved.id,
            slug: expectedSlug,
          };
        }
        return { ok: true, moment: verified, countAsCreated: true };
      };

      const first = await callOnce();
      if (first.ok) return handleSuccessResponse(first.value);
      if (!first.uncertain) {
        return { ok: false, error: sanitizeImportError(first.error) };
      }

      const firstReconcile = await reconcileBySlug();
      if (firstReconcile.kind === "found") {
        return settleFound(firstReconcile.moment);
      }
      if (firstReconcile.kind === "blocked") {
        return {
          ok: false,
          error: "创建结果不确定且按 slug 对账无法确认安全状态，未重试创建",
        };
      }

      await sleepFn(retryDelayMs);
      const second = await callOnce();
      if (second.ok) return handleSuccessResponse(second.value);
      if (!second.uncertain) {
        return { ok: false, error: sanitizeImportError(second.error) };
      }

      const secondReconcile = await reconcileBySlug();
      if (secondReconcile.kind === "found") {
        return settleFound(secondReconcile.moment);
      }
      return {
        ok: false,
        error:
          secondReconcile.kind === "blocked"
            ? "创建两次均不确定且二次对账存在冲突或不可核验状态，已停止创建"
            : "创建两次均不确定且二次对账仍未找到草稿，已停止创建",
      };
    }

    for (const group of groups) {
      const groupKey = group.groupKey;
      const expectedSlug = buildWechatImportSlug(origin, groupKey);
      const gate = await resolveGroupGate(group, expectedSlug);
      if (gate.kind === "skip") {
        summary.skippedGroups += 1;
        report(`[${groupKey}] 整组跳过：${gate.reason}`);
        continue;
      }
      if (gate.kind === "error") {
        summary.failedGroups += 1;
        report(`[${groupKey}] ${gate.reason}`);
        continue;
      }

      let linkedMoment: AdminMomentEdit | undefined = gate.moment;
      const successfulUrls: string[] = [];
      const replacements: MarkdownImageReplacement[] = [];
      const replacementKeys = new Set<string>();

      for (const item of group.items) {
        const sourcePath =
          typeof item.sourcePath === "string" && item.sourcePath
            ? item.sourcePath
            : item.path;
        const priorRecord = initialRecordBySource.get(sourcePath);
        const fallbackUploadSha = isHex64(item.uploadSha256)
          ? item.uploadSha256.toLowerCase()
          : isHex64(item.sha256)
            ? item.sha256.toLowerCase()
            : "0".repeat(64);
        const fallbackSize =
          Number.isInteger(item.size) && item.size > 0 ? item.size : 1;
        const fallbackSourceSha = isHex64(item.sourceSha256)
          ? item.sourceSha256.toLowerCase()
          : fallbackUploadSha;

        // 1) 执行任何上传/网络动作前先落盘 pending。
        state = upsertManifestRecord(state, {
          sourcePath,
          sourceSha256: fallbackSourceSha,
          uploadSha256: fallbackUploadSha,
          size: fallbackSize,
          groupKey,
          origin,
          status: "pending",
          ...(linkedMoment
            ? { momentId: linkedMoment.id, slug: linkedMoment.slug }
            : {}),
        });
        await persist();
        report(
          `[${groupKey}] 处理图片：${item.name || path.basename(sourcePath)}`,
        );

        let size = fallbackSize;
        let uploadSha256 = fallbackUploadSha;
        const sourceSha256 = fallbackSourceSha;
        const priorPreviousUrl =
          typeof priorRecord?.previousUrl === "string" &&
          priorRecord.previousUrl.trim().length > 0
            ? priorRecord.previousUrl
            : undefined;
        let trackedPreviousUrl: string | undefined = priorPreviousUrl;

        try {
          const filePath =
            options.rootDir && !path.isAbsolute(item.path)
              ? path.resolve(options.rootDir, item.path)
              : item.path;
          const bytes = await fs.readFile(filePath);
          size = bytes.byteLength;
          uploadSha256 = sha256Hex(bytes);

          if (size <= 0) {
            throw new Error("图片文件为空（0 字节），拒绝上传");
          }
          if (
            size !== fallbackSize ||
            uploadSha256.toLowerCase() !== fallbackUploadSha.toLowerCase()
          ) {
            // 源文件在扫描后发生变化：按实际字节更新 pending，避免错误复用旧 URL。
            state = upsertManifestRecord(state, {
              sourcePath,
              uploadSha256,
              size,
              groupKey,
              origin,
              status: "pending",
            });
            await persist();
          }

          const existingUrl = await resolveExistingImageUrl(
            sourcePath,
            size,
            uploadSha256,
          );
          let finalUrl: string;
          if (existingUrl) {
            finalUrl = existingUrl;
          } else {
            finalUrl = await uploadWithReconcile(
              filePath,
              item.name || path.basename(filePath),
              size,
              uploadSha256,
              async (returnedUrl) => {
                state = upsertManifestRecord(state, {
                  sourcePath,
                  sourceSha256,
                  uploadSha256,
                  size,
                  groupKey,
                  origin,
                  status: "pending",
                  url: returnedUrl,
                  ...(linkedMoment
                    ? { momentId: linkedMoment.id, slug: linkedMoment.slug }
                    : {}),
                });
                await persist();
              },
            );
          }

          if (
            !trackedPreviousUrl &&
            priorRecord &&
            priorRecord.url &&
            priorRecord.url !== finalUrl
          ) {
            trackedPreviousUrl = priorRecord.url;
          }
          if (trackedPreviousUrl === finalUrl) trackedPreviousUrl = undefined;

          state = upsertManifestRecord(state, {
            sourcePath,
            sourceSha256,
            uploadSha256,
            size,
            groupKey,
            origin,
            status: "uploaded",
            url: finalUrl,
            uploadedAt: nowIso(),
            previousUrl: trackedPreviousUrl ?? "",
            ...(linkedMoment
              ? { momentId: linkedMoment.id, slug: linkedMoment.slug }
              : {}),
          });
          await persist();

          if (existingUrl) summary.reused += 1;
          else summary.uploaded += 1;
          successfulUrls.push(finalUrl);

          if (trackedPreviousUrl && trackedPreviousUrl !== finalUrl) {
            const key = trackedPreviousUrl;
            if (!replacementKeys.has(key)) {
              replacementKeys.add(key);
              replacements.push({
                previousUrl: trackedPreviousUrl,
                newUrl: finalUrl,
              });
            }
          }

          report(
            `[${groupKey}] ${existingUrl ? "复用已有媒体" : "上传成功"}：${finalUrl}`,
          );
        } catch (error) {
          const message = sanitizeImportError(error);
          state = upsertManifestRecord(state, {
            sourcePath,
            sourceSha256,
            uploadSha256,
            size,
            groupKey,
            origin,
            status: "failed",
            error: message,
            previousUrl:
              trackedPreviousUrl ??
              (priorRecord?.url && priorRecord.url !== ""
                ? priorRecord.url
                : ""),
          });
          await persist();
          summary.failed += 1;
          report(`[${groupKey}] 图片失败：${message}`);
        }
      }

      const desiredUrls = [...new Set(successfulUrls)];

      if (linkedMoment) {
        // runUpdateFlow 内部在上传完成后及每次更新尝试前重新 GET 并合并最新正文。
        const updated = await runUpdateFlow(
          linkedMoment.id,
          expectedSlug,
          group.title,
          buildMergeTarget(desiredUrls, replacements),
        );
        if (updated.ok) {
          linkedMoment = updated.moment;
          await persistGroupLinkage(
            groupKey,
            linkedMoment.id,
            linkedMoment.slug,
            updated.moment.content,
          );
          if (updated.updated) {
            summary.momentsUpdated += 1;
            report(`[${groupKey}] 草稿已更新（ID ${linkedMoment.id}）`);
          }
        } else {
          await persistGroupLinkage(
            groupKey,
            linkedMoment.id,
            linkedMoment.slug,
          );
          summary.failedGroups += 1;
          report(`[${groupKey}] 草稿更新/核验失败：${updated.error}`);
        }
        continue;
      }

      if (desiredUrls.length === 0) {
        // 组内没有任何成功图片时不创建空草稿。
        continue;
      }

      const createContent = buildMarkdownImageList(desiredUrls);
      const created = await runCreateFlow(
        group,
        expectedSlug,
        createContent,
        desiredUrls,
        replacements,
      );
      if (created.ok) {
        linkedMoment = created.moment;
        await persistGroupLinkage(
          groupKey,
          linkedMoment.id,
          expectedSlug,
          created.moment.content,
        );
        if (created.countAsCreated) {
          summary.momentsCreated += 1;
          report(`[${groupKey}] 草稿已创建（ID ${linkedMoment.id}）`);
        } else {
          report(
            `[${groupKey}] 已按确定 slug 接管原有匹配草稿（ID ${linkedMoment.id}）`,
          );
        }
        if (created.needsReview) {
          summary.failedGroups += 1;
          report(
            `[${groupKey}] 检测到 create 产生的未关联 -2 冲突草稿（已保留正确关联 ID ${linkedMoment.id}），请人工审核`,
          );
        }
      } else {
        if (created.momentId !== undefined && created.slug === expectedSlug) {
          await persistGroupLinkage(groupKey, created.momentId, expectedSlug);
        }
        summary.failedGroups += 1;
        report(`[${groupKey}] 草稿创建失败：${created.error}`);
      }
    }

    return summary;
  });
}
