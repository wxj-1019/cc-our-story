/**
 * 微信导入专用纯 API 客户端（Node 侧，无浏览器页面、无 CLI、无重试上传）。
 *
 * 安全约束：
 * - 仅连接经 assertSafeApiBaseUrl 校验的根 origin（远程必须 https，http 仅限本机回环）。
 * - Cookie 完全由同一个 Playwright APIRequestContext 的 Cookie jar 管理；绝不手工读写 Cookie。
 * - CSRF token 只取 GET /api/v1/me JSON 中的 csrfToken（不取 Cookie 值），存于私有字段。
 * - 密码只在 login(userName, password) 调用参数内使用，不落地为实例字段。
 * - 写操作不做盲目重试：400 且标准 {ok:false,message:"页面已过期，请刷新后重试。"} 时仅刷新 token 重试一次；
 *   >=500 或网络抛错（以及 2xx 响应体无法确认成功的情况）抛 uncertain:true 的公开错误，交由上层对账。
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { request } from "@playwright/test";
import type { APIRequestContext, APIResponse } from "@playwright/test";

export const CSRF_EXPIRED_MESSAGE = "页面已过期，请刷新后重试。";
export const DEFAULT_API_TIMEOUT_MS = 60_000;
export const DEFAULT_MEDIA_HASH_MAX_BYTES = 20 * 1024 * 1024;

const LOOPBACK_HTTP_HOSTNAMES: ReadonlySet<string> = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
]);

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
};

const INVALID_JSON: unique symbol = Symbol("wechat-import-invalid-json");

type PostRequestOptions = NonNullable<Parameters<APIRequestContext["post"]>[1]>;

export interface WechatImportErrorOptions {
  status?: number;
  uncertain?: boolean;
}

/** 公开错误类型：uncertain=true 表示写请求可能已在服务端生效，必须先对账再决定是否重传。 */
export class WechatImportError extends Error {
  readonly status: number | undefined;
  readonly uncertain: boolean;

  constructor(message: string, options?: WechatImportErrorOptions) {
    super(message);
    this.name = "WechatImportError";
    this.status = options?.status;
    this.uncertain = options?.uncertain ?? false;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface AdminMomentEdit {
  id: number;
  title: string;
  slug: string;
  content: string;
  summary: string | null;
  coverUrl: string | null;
  mood: string | null;
  location: string | null;
  momentDate: string;
  hasPassword: boolean;
  status: string;
  allowComment: boolean;
  url: string;
}

export interface AdminMomentSaved {
  id: number;
  slug: string;
  url: string;
  ok: true;
}

export interface MediaItem {
  objectKey: string;
  url: string;
  name: string;
  size: number;
  uploadedAt: string;
}

export interface MediaPage {
  items: MediaItem[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasNext: boolean;
  driverName: string;
}

export interface MediaHashResult {
  size: number;
  sha256: string;
}

export interface CreateDraftInput {
  title: string;
  slug: string;
  content: string;
  momentDate: string;
}

export interface UploadImageInput {
  path: string;
  name?: string;
  fileName?: string;
}

export interface WechatApiClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  /** 测试或上层复用会话时注入既有 context；提供时不调用 request.newContext。 */
  context?: APIRequestContext;
}

/**
 * 校验 API 根地址并返回规范化 origin（不含尾部斜杠，保留非默认端口）。
 * 拒绝凭据、查询串、hash、非根路径、非 http(s) 协议及非回环 http。
 * 错误信息绝不回显原始 URL，也不挂带 input 字段的 URL 解析异常 cause，避免凭据泄漏。
 */
export function assertSafeApiBaseUrl(value: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("API baseUrl 必须是非空的 http(s) 根地址字符串。");
  }
  const trimmed = value.trim();

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("API baseUrl 不是合法的 URL。");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("API baseUrl 仅允许 http 或 https 协议。");
  }
  if (
    url.username !== "" ||
    url.password !== "" ||
    hasAuthorityUserInfo(trimmed, url)
  ) {
    throw new Error("API baseUrl 不允许包含用户名或密码等凭据信息。");
  }
  if (url.pathname !== "/") {
    throw new Error("API baseUrl 的 pathname 只能是根路径 /，不能带子路径。");
  }
  if (
    url.search !== "" ||
    url.hash !== "" ||
    url.href.includes("?") ||
    url.href.includes("#")
  ) {
    throw new Error("API baseUrl 不允许包含 query 或 hash。");
  }
  if (url.protocol === "http:" && !LOOPBACK_HTTP_HOSTNAMES.has(url.hostname)) {
    throw new Error(
      "远程 API 地址必须使用 https；http 仅允许 localhost、127.0.0.1 或 [::1]。",
    );
  }
  if (!url.origin || url.origin === "null") {
    throw new Error("API baseUrl 无法解析出有效的 origin。");
  }

  return url.origin;
}

function hasAuthorityUserInfo(raw: string, url: URL): boolean {
  const schemeIndex = raw.indexOf("://");
  if (schemeIndex < 0) {
    // 形如 https:example.com 的非标准写法已由 WHATWG URL 规范化；href 中若残留 @ 则拒绝。
    return url.href.includes("@");
  }
  const afterScheme = raw.slice(schemeIndex + 3);
  const authority = afterScheme.split(/[/?#]/, 1)[0] ?? "";
  return authority.includes("@") || url.href.includes("@");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return isInteger(value) && value >= 0;
}

function isCsrfExpiredFailure(json: unknown): boolean {
  return (
    isRecord(json) && json.ok === false && json.message === CSRF_EXPIRED_MESSAGE
  );
}

function isApiFailure(json: unknown): json is Record<string, unknown> & {
  message: string;
} {
  return (
    isRecord(json) &&
    json.ok === false &&
    typeof json.message === "string" &&
    json.message.trim() !== ""
  );
}

function getHeader(
  headers: Record<string, string>,
  name: string,
): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && typeof value === "string") {
      return value;
    }
  }
  return undefined;
}

function parseMomentSaved(json: unknown): AdminMomentSaved | undefined {
  if (
    isRecord(json) &&
    json.ok === true &&
    isInteger(json.id) &&
    typeof json.slug === "string" &&
    typeof json.url === "string"
  ) {
    return { id: json.id, slug: json.slug, url: json.url, ok: true };
  }
  return undefined;
}

function parseAdminMomentEdit(json: unknown): AdminMomentEdit {
  if (
    isRecord(json) &&
    isInteger(json.id) &&
    typeof json.title === "string" &&
    typeof json.slug === "string" &&
    typeof json.content === "string" &&
    isNullableString(json.summary) &&
    isNullableString(json.coverUrl) &&
    isNullableString(json.mood) &&
    isNullableString(json.location) &&
    typeof json.momentDate === "string" &&
    typeof json.hasPassword === "boolean" &&
    typeof json.status === "string" &&
    typeof json.allowComment === "boolean" &&
    typeof json.url === "string"
  ) {
    return {
      id: json.id,
      title: json.title,
      slug: json.slug,
      content: json.content,
      summary: json.summary,
      coverUrl: json.coverUrl,
      mood: json.mood,
      location: json.location,
      momentDate: json.momentDate,
      hasPassword: json.hasPassword,
      status: json.status,
      allowComment: json.allowComment,
      url: json.url,
    };
  }
  throw new WechatImportError("后台记录详情响应字段不完整或类型不符。", {
    status: 200,
    uncertain: false,
  });
}

function parseMediaPage(json: unknown): MediaPage {
  if (
    isRecord(json) &&
    json.ok !== false &&
    Array.isArray(json.items) &&
    isNonNegativeInteger(json.page) &&
    isNonNegativeInteger(json.pageSize) &&
    isNonNegativeInteger(json.totalCount) &&
    isNonNegativeInteger(json.totalPages) &&
    typeof json.hasNext === "boolean" &&
    typeof json.driverName === "string"
  ) {
    const items: MediaItem[] = [];
    for (const item of json.items) {
      if (
        !isRecord(item) ||
        typeof item.objectKey !== "string" ||
        typeof item.url !== "string" ||
        typeof item.name !== "string" ||
        typeof item.size !== "number" ||
        !Number.isSafeInteger(item.size) ||
        item.size < 0 ||
        typeof item.uploadedAt !== "string"
      ) {
        throw new WechatImportError("图片分页列表中的条目格式不合法。", {
          status: 200,
          uncertain: false,
        });
      }
      items.push({
        objectKey: item.objectKey,
        url: item.url,
        name: item.name,
        size: item.size,
        uploadedAt: item.uploadedAt,
      });
    }
    return {
      items,
      page: json.page,
      pageSize: json.pageSize,
      totalCount: json.totalCount,
      totalPages: json.totalPages,
      hasNext: json.hasNext,
      driverName: json.driverName,
    };
  }
  throw new WechatImportError("图片分页响应格式不合法。", {
    status: 200,
    uncertain: false,
  });
}

function mimeTypeForFileName(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  return MIME_BY_EXTENSION[ext] ?? "application/octet-stream";
}

/** 去除 BOM 与前导空白后的首字节若是 <、{、[，则视为 HTML/JSON/XML 而非二进制图片。 */
function looksLikeHtmlOrJson(body: Buffer): boolean {
  let index = 0;
  if (
    body.length >= 3 &&
    body[0] === 0xef &&
    body[1] === 0xbb &&
    body[2] === 0xbf
  ) {
    index = 3;
  }
  const limit = Math.min(body.length, index + 512);
  while (index < limit) {
    const byte = body[index];
    if (byte === 0x09 || byte === 0x0a || byte === 0x0d || byte === 0x20) {
      index += 1;
      continue;
    }
    break;
  }
  if (index >= body.length) {
    return false;
  }
  const first = body[index];
  return first === 0x3c || first === 0x7b || first === 0x5b;
}

function isBadMediaContentType(contentTypeHeader: string | undefined): boolean {
  if (!contentTypeHeader) return false;
  const mime = contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  return (
    mime === "text/html" ||
    mime === "application/xhtml+xml" ||
    mime === "application/json" ||
    mime === "text/json" ||
    mime === "application/xml" ||
    mime === "text/xml" ||
    mime.endsWith("+json") ||
    mime.endsWith("+xml")
  );
}

export class WechatApiClient {
  #context: APIRequestContext;
  #csrfToken: string | undefined;
  #disposed = false;
  #disposePromise: Promise<void> | undefined;

  constructor(context: APIRequestContext) {
    this.#context = context;
  }

  static async create(
    options: WechatApiClientOptions,
  ): Promise<WechatApiClient> {
    const origin = assertSafeApiBaseUrl(options.baseUrl);
    if (options.timeoutMs !== undefined) {
      const timeout = options.timeoutMs;
      if (!Number.isFinite(timeout) || timeout < 0) {
        throw new Error("timeoutMs 必须是大于等于 0 的有限数值。");
      }
    }
    if (options.context) {
      return new WechatApiClient(options.context);
    }
    const context = await request.newContext({
      baseURL: origin,
      timeout: options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS,
    });
    return new WechatApiClient(context);
  }

  static fromContext(context: APIRequestContext): WechatApiClient {
    return new WechatApiClient(context);
  }

  /** 幂等释放底层 context，并清空内存中的 CSRF token。 */
  dispose(): Promise<void> {
    this.#disposed = true;
    this.#csrfToken = undefined;
    if (!this.#disposePromise) {
      this.#disposePromise = Promise.resolve().then(() =>
        this.#context.dispose(),
      );
    }
    return this.#disposePromise;
  }

  /**
   * 精确顺序：GET /api/v1/me -> POST /api/v1/auth/login -> GET /api/v1/me。
   * 密码只活在参数与请求 data 中，成功后实例仅保存最新的 CSRF token。
   */
  async login(userName: string, password: string): Promise<void> {
    this.#assertActive();
    if (typeof userName !== "string" || typeof password !== "string") {
      throw new WechatImportError("登录参数类型无效。", { uncertain: false });
    }

    try {
      const firstMe = await this.#getMePayload();
      this.#csrfToken = firstMe.csrfToken as string;

      await this.#runWrite<boolean>(
        "/api/v1/auth/login",
        (csrfToken) => ({
          headers: { "x-csrf-token": csrfToken },
          data: {
            userName,
            password,
            rememberMe: false,
            returnUrl: "/admin",
          },
        }),
        {
          label: "登录",
          expectedStatus: 200,
          isLogin: true,
          parse: (json) =>
            isRecord(json) && json.ok === true ? true : undefined,
        },
      );

      const secondMe = await this.#getMePayload();
      if (
        secondMe.authenticated !== true ||
        secondMe.user === null ||
        typeof secondMe.user !== "object"
      ) {
        throw new WechatImportError(
          "登录后 /me 校验未通过（会话未确认 authenticated:true 或用户为空）。",
          { status: 200, uncertain: false },
        );
      }
      this.#csrfToken = secondMe.csrfToken as string;
    } catch (error) {
      this.#csrfToken = undefined;
      throw error;
    }
  }

  async uploadImage(input: UploadImageInput): Promise<string> {
    this.#assertActive();
    if (!input || typeof input.path !== "string" || input.path.trim() === "") {
      throw new WechatImportError("上传图片必须提供有效的本地 path。", {
        uncertain: false,
      });
    }
    if (
      input.name !== undefined &&
      (typeof input.name !== "string" || input.name.trim() === "")
    ) {
      throw new WechatImportError("上传图片的 name 必须是非空字符串。", {
        uncertain: false,
      });
    }
    if (
      input.fileName !== undefined &&
      (typeof input.fileName !== "string" || input.fileName.trim() === "")
    ) {
      throw new WechatImportError("上传图片的 fileName 必须是非空字符串。", {
        uncertain: false,
      });
    }

    const rawName = input.fileName ?? input.name ?? input.path;
    const baseName = path.posix.basename(rawName.replaceAll("\\", "/"));
    if (!baseName || baseName === "." || baseName === "..") {
      throw new WechatImportError("无法确定有效的上传文件名。", {
        uncertain: false,
      });
    }

    let buffer: Buffer;
    try {
      buffer = await fs.readFile(input.path);
    } catch {
      throw new WechatImportError("读取本地图片文件失败。", {
        uncertain: false,
      });
    }

    const mimeType = mimeTypeForFileName(baseName);
    const url = await this.#runWrite<string>(
      "/api/v1/admin/media",
      (csrfToken) => ({
        headers: { "x-csrf-token": csrfToken },
        multipart: {
          file: { name: baseName, mimeType, buffer },
        },
      }),
      {
        label: "上传图片",
        expectedStatus: 200,
        parse: (json) =>
          isRecord(json) &&
          json.ok === true &&
          typeof json.url === "string" &&
          json.url.trim() !== ""
            ? json.url
            : undefined,
      },
    );
    return url;
  }

  async listMediaPage(page: number): Promise<MediaPage> {
    this.#assertActive();
    if (!Number.isInteger(page) || page < 1) {
      throw new WechatImportError("图片页码必须是大于等于 1 的整数。", {
        uncertain: false,
      });
    }
    const response = await this.#getResponse(
      `/api/v1/admin/media?page=${page}`,
    );
    try {
      const status = response.status();
      const json = await this.#readJsonSafe(response);
      if (status !== 200) {
        throw new WechatImportError(`获取图片分页失败（HTTP ${status}）。`, {
          status,
          uncertain: false,
        });
      }
      return parseMediaPage(json);
    } finally {
      await this.#safeDisposeResponse(response);
    }
  }

  async mediaHash(
    url: string,
    maxBytes = DEFAULT_MEDIA_HASH_MAX_BYTES,
  ): Promise<MediaHashResult> {
    this.#assertActive();
    if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
      throw new WechatImportError("mediaHash 的 maxBytes 必须是正数。", {
        uncertain: false,
      });
    }
    const requestUrl = this.#normalizeMediaUrl(url);

    const response = await this.#getResponse(requestUrl);
    try {
      const status = response.status();
      if (status !== 200) {
        throw new WechatImportError(`获取媒体文件失败（HTTP ${status}）。`, {
          status,
          uncertain: false,
        });
      }

      const headers = this.#safeHeaders(response);
      const contentLengthRaw = getHeader(headers, "content-length");
      // 保守防 OOM：无 Content-Length 或长度非法/超限一律在 response.body() 前拒绝（chunked 不无界缓冲）。
      const contentLength =
        contentLengthRaw !== undefined && contentLengthRaw.trim() !== ""
          ? Number(contentLengthRaw.trim())
          : Number.NaN;
      if (
        !Number.isSafeInteger(contentLength) ||
        contentLength < 0 ||
        contentLength > maxBytes
      ) {
        throw new WechatImportError(
          "媒体文件缺少合法 Content-Length 或超过大小上限，已在读取内容前拒绝。",
          { status, uncertain: false },
        );
      }

      if (isBadMediaContentType(getHeader(headers, "content-type"))) {
        throw new WechatImportError(
          "媒体响应 Content-Type 为 HTML/JSON/XML，拒绝当作图片。",
          { status, uncertain: false },
        );
      }

      let body: Buffer;
      try {
        const raw = await response.body();
        body = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      } catch {
        throw new WechatImportError("读取媒体响应内容失败。", {
          status,
          uncertain: false,
        });
      }

      if (body.byteLength > maxBytes) {
        throw new WechatImportError("媒体文件实际大小超过上限。", {
          status,
          uncertain: false,
        });
      }
      if (looksLikeHtmlOrJson(body)) {
        throw new WechatImportError(
          "媒体响应内容疑似 HTML 登录页或 JSON 错误，不是图片。",
          { status, uncertain: false },
        );
      }

      return {
        size: body.byteLength,
        sha256: createHash("sha256").update(body).digest("hex"),
      };
    } finally {
      await this.#safeDisposeResponse(response);
    }
  }

  async getMoment(id: number): Promise<AdminMomentEdit | undefined> {
    this.#assertActive();
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new WechatImportError("记录 id 必须是正整数。", {
        uncertain: false,
      });
    }
    const response = await this.#getResponse(`/api/v1/admin/moments/${id}`);
    try {
      const status = response.status();
      if (status === 404) {
        return undefined;
      }
      if (status !== 200) {
        throw new WechatImportError(`读取后台记录失败（HTTP ${status}）。`, {
          status,
          uncertain: false,
        });
      }
      const json = await this.#readJsonSafe(response);
      return parseAdminMomentEdit(json);
    } finally {
      await this.#safeDisposeResponse(response);
    }
  }

  async findMomentIdBySlug(slug: string): Promise<number | undefined> {
    this.#assertActive();
    if (typeof slug !== "string" || slug.length === 0) {
      throw new WechatImportError("slug 必须是非空字符串。", {
        uncertain: false,
      });
    }
    const response = await this.#getResponse(
      `/api/v1/moments/${encodeURIComponent(slug)}`,
    );
    try {
      const status = response.status();
      if (status === 404) {
        return undefined;
      }
      if (status !== 200) {
        throw new WechatImportError(
          `按 slug 查询记录失败（HTTP ${status}）。`,
          {
            status,
            uncertain: false,
          },
        );
      }
      const json = await this.#readJsonSafe(response);
      if (
        !isRecord(json) ||
        json.ok === false ||
        !isRecord(json.detail) ||
        !isInteger(json.detail.id) ||
        typeof json.detail.slug !== "string"
      ) {
        throw new WechatImportError("记录详情响应格式不合法。", {
          status: 200,
          uncertain: false,
        });
      }
      if (json.detail.slug !== slug) {
        return undefined;
      }
      return json.detail.id;
    } finally {
      await this.#safeDisposeResponse(response);
    }
  }

  /** 新建草稿：固定 12 字段，强制 status:"draft"、allowComment:false，绝不公开。 */
  async createDraft(input: CreateDraftInput): Promise<AdminMomentSaved> {
    this.#assertActive();
    if (
      !input ||
      typeof input.title !== "string" ||
      typeof input.slug !== "string" ||
      typeof input.content !== "string" ||
      typeof input.momentDate !== "string"
    ) {
      throw new WechatImportError("新建草稿参数类型无效。", {
        uncertain: false,
      });
    }

    const body = {
      title: input.title,
      slug: input.slug,
      content: input.content,
      summary: null,
      coverUrl: null,
      mood: null,
      location: null,
      momentDate: input.momentDate,
      password: null,
      clearPassword: false,
      status: "draft",
      allowComment: false,
    };

    return this.#runWrite<AdminMomentSaved>(
      "/api/v1/admin/moments",
      (csrfToken) => ({
        headers: { "x-csrf-token": csrfToken },
        data: { ...body },
      }),
      {
        label: "新建草稿",
        expectedStatus: 201,
        parse: parseMomentSaved,
      },
    );
  }

  /**
   * 更新草稿：先校验 existing 仍为 draft 且 allowComment===false（否则不发请求直接拒绝），
   * 再用 POST（非 PUT）提交完整 12 字段，保留标题/slug/元数据与原密码设置。
   */
  async updateDraft(
    existing: AdminMomentEdit,
    content: string,
    coverUrl?: string | null,
  ): Promise<AdminMomentSaved> {
    this.#assertActive();
    if (
      !existing ||
      existing.status !== "draft" ||
      existing.allowComment !== false
    ) {
      throw new WechatImportError(
        "拒绝更新：仅允许更新 status 为 draft 且 allowComment 为 false 的草稿。",
        { uncertain: false },
      );
    }
    if (!Number.isSafeInteger(existing.id) || existing.id <= 0) {
      throw new WechatImportError("草稿 id 必须是正整数。", {
        uncertain: false,
      });
    }
    if (typeof content !== "string") {
      throw new WechatImportError("更新正文必须是字符串。", {
        uncertain: false,
      });
    }
    if (
      coverUrl !== undefined &&
      coverUrl !== null &&
      typeof coverUrl !== "string"
    ) {
      throw new WechatImportError("封面 URL 必须是字符串、null 或省略。", {
        uncertain: false,
      });
    }

    const body = {
      title: existing.title,
      slug: existing.slug,
      content,
      summary: existing.summary,
      coverUrl: coverUrl === undefined ? existing.coverUrl : coverUrl,
      mood: existing.mood,
      location: existing.location,
      momentDate: existing.momentDate,
      password: null,
      clearPassword: false,
      status: "draft",
      allowComment: false,
    };

    return this.#runWrite<AdminMomentSaved>(
      `/api/v1/admin/moments/${existing.id}`,
      (csrfToken) => ({
        headers: { "x-csrf-token": csrfToken },
        data: { ...body },
      }),
      {
        label: "更新草稿",
        expectedStatus: 200,
        parse: parseMomentSaved,
      },
    );
  }

  #assertActive(): void {
    if (this.#disposed) {
      throw new WechatImportError("客户端已 dispose，不能继续发送请求。", {
        uncertain: false,
      });
    }
  }

  #normalizeMediaUrl(raw: string): string {
    if (typeof raw !== "string" || raw.length === 0) {
      throw new WechatImportError("媒体 URL 必须是非空字符串。", {
        uncertain: false,
      });
    }
    if (/[\u0000-\u001f\u007f]/.test(raw) || raw.includes("\\")) {
      throw new WechatImportError("媒体 URL 含有非法字符。", {
        uncertain: false,
      });
    }
    if (raw.startsWith("/")) {
      if (raw.startsWith("//") || raw.startsWith("/\\")) {
        throw new WechatImportError("媒体相对 URL 不允许协议相对形式 //。", {
          uncertain: false,
        });
      }
      return raw;
    }

    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new WechatImportError("媒体 URL 不是合法的绝对或站内相对地址。", {
        uncertain: false,
      });
    }
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.origin === "null"
    ) {
      throw new WechatImportError("媒体 URL 协议或凭据不受允许。", {
        uncertain: false,
      });
    }
    return raw;
  }

  async #getResponse(target: string): Promise<APIResponse> {
    this.#assertActive();
    try {
      return await this.#context.get(target);
    } catch {
      throw new WechatImportError("GET 请求发生网络错误。", {
        uncertain: false,
      });
    }
  }

  async #getMePayload(): Promise<Record<string, unknown>> {
    const response = await this.#getResponse("/api/v1/me");
    try {
      const status = response.status();
      const json = await this.#readJsonSafe(response);
      if (
        status !== 200 ||
        !isRecord(json) ||
        json.ok === false ||
        !isNonEmptyString(json.csrfToken)
      ) {
        throw new WechatImportError("读取 /api/v1/me 的 CSRF token 失败。", {
          status,
          uncertain: false,
        });
      }
      return json;
    } finally {
      await this.#safeDisposeResponse(response);
    }
  }

  async #runWrite<T>(
    pathUrl: string,
    buildOptions: (csrfToken: string) => PostRequestOptions,
    spec: {
      label: string;
      expectedStatus: number;
      parse: (json: unknown) => T | undefined;
      isLogin?: boolean;
    },
  ): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      this.#assertActive();
      const csrfToken = this.#csrfToken;
      if (!csrfToken) {
        throw new WechatImportError("尚未登录或缺少 CSRF token，请先 login。", {
          uncertain: false,
        });
      }

      let response: APIResponse;
      try {
        response = await this.#context.post(pathUrl, buildOptions(csrfToken));
      } catch {
        throw new WechatImportError(
          `${spec.label}请求发生网络错误，结果不确定，请先对账再决定是否重试。`,
          { uncertain: true },
        );
      }

      try {
        const status = response.status();
        const json = await this.#readJsonSafe(response);

        if (status === 400 && isCsrfExpiredFailure(json) && attempt === 0) {
          // 标准防伪失败发生在业务执行之前：刷新 token 后仅重试一次。
          const refreshed = await this.#getMePayload();
          this.#csrfToken = refreshed.csrfToken as string;
          continue;
        }

        if (status === spec.expectedStatus) {
          const parsed = spec.parse(json);
          if (parsed !== undefined) {
            return parsed;
          }
          // 2xx 却返回 HTML/非预期 JSON：无法确认写入结果，登录除外按对账不确定处理。
          throw new WechatImportError(
            `${spec.label}响应不是预期的 JSON 成功结果（可能是 HTML 或格式不符）。`,
            {
              status,
              uncertain: !spec.isLogin && status >= 200 && status < 300,
            },
          );
        }

        if (spec.isLogin && status === 401) {
          throw new WechatImportError("登录失败：用户名或密码错误。", {
            status: 401,
            uncertain: false,
          });
        }

        const message =
          !spec.isLogin && isApiFailure(json)
            ? `${spec.label}失败：${json.message}`
            : `${spec.label}失败（HTTP ${status}）。`;
        throw new WechatImportError(message, {
          status,
          uncertain:
            status >= 500 || (!spec.isLogin && status >= 200 && status < 300),
        });
      } finally {
        await this.#safeDisposeResponse(response);
      }
    }

    // 循环最多两次，且第二次必 return 或 throw；此处仅为兜底。
    throw new WechatImportError(`${spec.label}请求未能完成。`, {
      uncertain: false,
    });
  }

  async #readJsonSafe(response: APIResponse): Promise<unknown> {
    const headers = this.#safeHeaders(response);
    const contentType = getHeader(headers, "content-type")?.toLowerCase() ?? "";
    if (contentType.includes("text/html")) {
      return INVALID_JSON;
    }
    try {
      if (typeof response.json === "function") {
        return (await response.json()) as unknown;
      }
      if (typeof response.text === "function") {
        return JSON.parse(await response.text()) as unknown;
      }
      return INVALID_JSON;
    } catch {
      return INVALID_JSON;
    }
  }

  #safeHeaders(response: APIResponse): Record<string, string> {
    try {
      if (typeof response.headers === "function") {
        return response.headers() || {};
      }
    } catch {
      // 忽略 headers 读取异常，后续按无 header 处理。
    }
    return {};
  }

  async #safeDisposeResponse(response: APIResponse): Promise<void> {
    try {
      if (typeof response.dispose === "function") {
        await response.dispose();
      }
    } catch {
      // 释放响应缓存失败不影响主流程结果。
    }
  }
}

export async function createWechatApiClient(
  options: WechatApiClientOptions,
): Promise<WechatApiClient> {
  return WechatApiClient.create(options);
}
