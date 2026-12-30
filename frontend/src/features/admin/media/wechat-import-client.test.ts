// @vitest-environment node
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import { request } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import {
  DEFAULT_API_TIMEOUT_MS,
  DEFAULT_MEDIA_HASH_MAX_BYTES,
  WechatApiClient,
  WechatImportError,
  assertSafeApiBaseUrl,
  createWechatApiClient,
} from "./wechat-import-client";
import type { AdminMomentEdit, CreateDraftInput } from "./wechat-import-client";

const TEST_USER = "unit-test-admin";
const TEST_PASSWORD = "UnitTest-Only-Fake-Pw!2026#";
const FIRST_CSRF = "csrf-token-from-first-me";
const SECOND_CSRF = "csrf-token-from-second-me";
const CSRF_EXPIRED = "页面已过期，请刷新后重试。";

interface FakeApiResponse {
  status: () => number;
  ok: () => boolean;
  headers: () => Record<string, string>;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
  body: Mock<() => Promise<Buffer>>;
  dispose: Mock<() => Promise<void>>;
}

interface PostOptions {
  headers?: Record<string, string>;
  data?: unknown;
  multipart?: Record<string, unknown>;
}

interface FakeContextHandles {
  context: APIRequestContext;
  get: Mock<(url: string, options?: unknown) => Promise<FakeApiResponse>>;
  post: Mock<(url: string, options?: PostOptions) => Promise<FakeApiResponse>>;
  put: Mock<(...args: unknown[]) => Promise<FakeApiResponse>>;
  dispose: Mock<() => Promise<void>>;
  cookies: Mock<() => Promise<unknown[]>>;
}

function fakeResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): FakeApiResponse {
  const isBuffer = Buffer.isBuffer(body);
  const raw = isBuffer
    ? (body as Buffer)
    : Buffer.from(
        typeof body === "string" ? body : JSON.stringify(body),
        "utf8",
      );
  const defaultHeaders: Record<string, string> =
    typeof body === "object" && body !== null && !isBuffer
      ? { "content-type": "application/json" }
      : typeof body === "string" && status !== 200
        ? { "content-type": "application/json" }
        : {};
  const headers = { ...defaultHeaders, ...extraHeaders };
  return {
    status: () => status,
    ok: () => status >= 200 && status < 300,
    headers: () => headers,
    json: async () => JSON.parse(raw.toString("utf8")) as unknown,
    text: async () => raw.toString("utf8"),
    body: vi.fn<() => Promise<Buffer>>(async () => raw),
    dispose: vi.fn<() => Promise<void>>(async () => {}),
  };
}

function makeFakeContext(): FakeContextHandles {
  const get =
    vi.fn<(url: string, options?: unknown) => Promise<FakeApiResponse>>();
  const post =
    vi.fn<(url: string, options?: PostOptions) => Promise<FakeApiResponse>>();
  const put = vi.fn<(...args: unknown[]) => Promise<FakeApiResponse>>();
  const dispose = vi.fn<() => Promise<void>>(async () => {});
  const cookies = vi.fn<() => Promise<unknown[]>>(async () => [
    {
      name: ".AspNetCore.Antiforgery.fake",
      value: "cookie-csrf-value-must-not-be-used",
    },
  ]);
  const context = {
    get,
    post,
    put,
    dispose,
    cookies,
  } as unknown as APIRequestContext;
  return { context, get, post, put, dispose, cookies };
}

function meBody(csrfToken: string, authenticated = false, user?: unknown) {
  return {
    ok: true,
    authenticated,
    user: authenticated
      ? user === undefined
        ? {
            id: 1,
            userName: TEST_USER,
            role: "owner",
            displayName: "测试",
          }
        : user
      : null,
    csrfToken,
    site: {},
    today: "2026-12-30",
  };
}

function loginSuccessJson() {
  return { ok: true, returnUrl: "/admin" };
}

function momentEdit(overrides: Partial<AdminMomentEdit> = {}): AdminMomentEdit {
  return {
    id: 42,
    title: "原标题",
    slug: "original-slug",
    content: "原始正文内容",
    summary: "原摘要",
    coverUrl: "/media/original-cover.jpg",
    mood: "平静",
    location: "杭州",
    momentDate: "2026-05-20T12:34:56",
    hasPassword: true,
    status: "draft",
    allowComment: false,
    url: "/moments/original-slug",
    ...overrides,
  };
}

function mediaPageBody(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    items: [
      {
        objectKey: "2026/abc.jpg",
        url: "/uploads/2026/abc.jpg",
        thumbUrl: "/uploads/2026/abc.thumb.jpg",
        previewUrl: "/uploads/2026/abc.preview.jpg",
        name: "abc.jpg",
        size: 1024,
        uploadedAt: "2026-12-29T10:00:00",
      },
    ],
    page: 2,
    pageSize: 24,
    totalCount: 30,
    totalPages: 2,
    hasPrevious: true,
    hasNext: false,
    driverName: "local",
    ...overrides,
  };
}

function momentSavedBody(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    id: 101,
    slug: "wechat-2026-001",
    url: "/moments/wechat-2026-001",
    ...overrides,
  };
}

async function primeLogin(
  client: WechatApiClient,
  fake: FakeContextHandles,
  firstToken = FIRST_CSRF,
  secondToken = SECOND_CSRF,
): Promise<void> {
  fake.get
    .mockResolvedValueOnce(fakeResponse(200, meBody(firstToken)))
    .mockResolvedValueOnce(
      fakeResponse(
        200,
        meBody(secondToken, true, {
          id: 1,
          userName: TEST_USER,
          role: "owner",
        }),
      ),
    );
  fake.post.mockResolvedValueOnce(fakeResponse(200, loginSuccessJson()));
  await client.login(TEST_USER, TEST_PASSWORD);
  fake.get.mockClear();
  fake.post.mockClear();
  fake.put.mockClear();
}

function postCall(
  fake: FakeContextHandles,
  index = 0,
): { url: string; options: PostOptions } {
  const call = fake.post.mock.calls[index];
  if (!call) throw new Error(`Expected post call at index ${index}`);
  return { url: call[0], options: call[1] ?? {} };
}

function getUrl(fake: FakeContextHandles, index = 0): string {
  const call = fake.get.mock.calls[index];
  if (!call) throw new Error(`Expected get call at index ${index}`);
  return call[0];
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("Expected promise to reject, but it resolved");
}

function expectNoSecret(error: unknown, secret: string): void {
  expect(error).toBeInstanceOf(Error);
  const err = error as Error;
  expect(err.message).not.toContain(secret);
  expect(String(err)).not.toContain(secret);
  expect(inspect(err)).not.toContain(secret);
  expect(inspect(err, { showHidden: true, depth: 5 })).not.toContain(secret);
  expect(JSON.stringify(err)).not.toContain(secret);
  expect(err.stack ?? "").not.toContain(secret);
}

function expectUncertain(
  error: unknown,
  uncertain: boolean,
  status?: number,
): void {
  expect(error).toBeInstanceOf(WechatImportError);
  const err = error as WechatImportError;
  expect(err.uncertain).toBe(uncertain);
  if (status !== undefined) {
    expect(err.status).toBe(status);
  }
}

const tempDirs: string[] = [];

async function makeTempFile(
  fileName: string,
  content: Buffer,
): Promise<{ dir: string; filePath: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wechat-client-test-"));
  tempDirs.push(dir);
  const filePath = path.join(dir, fileName);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
  return { dir, filePath };
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe("assertSafeApiBaseUrl", () => {
  it("returns normalized root origin for https and preserves non-default port", () => {
    expect(assertSafeApiBaseUrl("https://example.com")).toBe(
      "https://example.com",
    );
    expect(assertSafeApiBaseUrl("https://example.com/")).toBe(
      "https://example.com",
    );
    expect(assertSafeApiBaseUrl("HTTPS://Example.COM:8443/")).toBe(
      "https://example.com:8443",
    );
    expect(assertSafeApiBaseUrl("https://example.com:443/")).toBe(
      "https://example.com",
    );
  });

  it("allows http only on localhost, 127.0.0.1 and [::1] with ports preserved", () => {
    expect(assertSafeApiBaseUrl("http://localhost:3103")).toBe(
      "http://localhost:3103",
    );
    expect(assertSafeApiBaseUrl("http://localhost:3103/")).toBe(
      "http://localhost:3103",
    );
    expect(assertSafeApiBaseUrl("http://127.0.0.1:3103/")).toBe(
      "http://127.0.0.1:3103",
    );
    expect(assertSafeApiBaseUrl("http://[::1]:8080")).toBe("http://[::1]:8080");
    expect(assertSafeApiBaseUrl("http://LOCALHOST:80")).toBe(
      "http://localhost",
    );
  });

  it.each([
    "http://example.com",
    "http://example.com:8080",
    "http://192.168.1.10",
    "http://10.0.0.5:3000",
    "http://[::2]:3000",
    "http://localhost.evil.com",
    "http://127.0.0.1.evil.com",
  ])("rejects untrusted host or remote plaintext http: %s", (input) => {
    expect(() => assertSafeApiBaseUrl(input)).toThrow();
  });

  it.each([
    "ftp://localhost:21",
    "ws://localhost:3000",
    "wss://example.com",
    "file:///etc/passwd",
    "data:text/plain;base64,aGk=",
    "javascript:alert(1)",
    "not a url",
    "example.com",
    "",
    "   ",
  ])("rejects non-http(s) protocol or malformed input: %s", (input) => {
    expect(() => assertSafeApiBaseUrl(input)).toThrow();
  });

  it("rejects non-string and null inputs", () => {
    expect(() =>
      assertSafeApiBaseUrl(undefined as unknown as string),
    ).toThrow();
    expect(() => assertSafeApiBaseUrl(null as unknown as string)).toThrow();
    expect(() => assertSafeApiBaseUrl(123 as unknown as string)).toThrow();
  });

  it.each([
    "https://example.com/api",
    "https://example.com/admin/",
    "http://localhost:3000/api/v1",
    "https://example.com//",
  ])("rejects non-root pathname: %s", (input) => {
    expect(() => assertSafeApiBaseUrl(input)).toThrow();
  });

  it.each([
    "https://example.com/?a=1",
    "https://example.com?x=1",
    "https://example.com/?",
    "https://example.com?token=secretquery",
    "https://example.com#frag",
    "https://example.com/#",
    "https://example.com#token=secrethash",
  ])("rejects query or hash even when empty marker: %s", (input) => {
    expect(() => assertSafeApiBaseUrl(input)).toThrow();
  });

  it("rejects username or password in URL without leaking credentials in error", () => {
    const cases = [
      "https://user:supersecretpw123@example.com/",
      "https://user:supersecretpw123@example.com/api",
      "https://user@example.com/",
      "http://user:supersecretpw123@localhost:3103/",
      "https://:supersecretpw123@example.com/",
      "https://user:supersecretpw123@%zz/",
    ];
    for (const input of cases) {
      let caught: unknown;
      try {
        assertSafeApiBaseUrl(input);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expectNoSecret(caught, "supersecretpw123");
      expectNoSecret(caught, "user:");
    }
  });
});

describe("WechatApiClient factory, context injection and dispose", () => {
  it("create({baseUrl, timeoutMs}) uses request.newContext with normalized origin and timeout", async () => {
    const fake = makeFakeContext();
    const newContextSpy = vi
      .spyOn(request, "newContext")
      .mockResolvedValue(fake.context);

    const client = await WechatApiClient.create({
      baseUrl: "http://127.0.0.1:3103/",
      timeoutMs: 45_000,
    });

    expect(newContextSpy).toHaveBeenCalledTimes(1);
    expect(newContextSpy).toHaveBeenCalledWith({
      baseURL: "http://127.0.0.1:3103",
      timeout: 45_000,
    });
    expect(fake.get).not.toHaveBeenCalled();
    expect(fake.post).not.toHaveBeenCalled();

    fake.get.mockResolvedValueOnce(fakeResponse(200, momentEdit()));
    const moment = await client.getMoment(42);
    expect(moment?.id).toBe(42);
    expect(getUrl(fake)).toBe("/api/v1/admin/moments/42");

    await client.dispose();
    expect(fake.dispose).toHaveBeenCalledTimes(1);
  });

  it("create uses default timeout when timeoutMs omitted and standalone factory works", async () => {
    const fake = makeFakeContext();
    const newContextSpy = vi
      .spyOn(request, "newContext")
      .mockResolvedValue(fake.context);

    const client = await createWechatApiClient({
      baseUrl: "https://story.example.com:8443/",
    });
    expect(newContextSpy).toHaveBeenCalledTimes(1);
    expect(newContextSpy).toHaveBeenCalledWith({
      baseURL: "https://story.example.com:8443",
      timeout: DEFAULT_API_TIMEOUT_MS,
    });
    await client.dispose();
  });

  it("create rejects unsafe baseUrl before creating a context", async () => {
    const newContextSpy = vi.spyOn(request, "newContext");
    await expect(
      WechatApiClient.create({
        baseUrl: "http://public.example.com",
        timeoutMs: 1000,
      }),
    ).rejects.toThrow();
    await expect(
      WechatApiClient.create({ baseUrl: "https://user:pw@example.com" }),
    ).rejects.toThrow();
    expect(newContextSpy).not.toHaveBeenCalled();
  });

  it("supports constructor and static injection of APIRequestContext without newContext", async () => {
    const fake = makeFakeContext();
    const newContextSpy = vi.spyOn(request, "newContext");
    const viaConstructor = new WechatApiClient(fake.context);
    const viaStatic = WechatApiClient.fromContext(fake.context);
    expect(viaConstructor).toBeInstanceOf(WechatApiClient);
    expect(viaStatic).toBeInstanceOf(WechatApiClient);
    expect(newContextSpy).not.toHaveBeenCalled();
  });

  it("dispose is idempotent for sequential and concurrent calls", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);

    await Promise.all([client.dispose(), client.dispose()]);
    await client.dispose();

    expect(fake.dispose).toHaveBeenCalledTimes(1);
    await expect(client.getMoment(42)).rejects.toThrow();
    await expect(
      client.createDraft({
        title: "t",
        slug: "s",
        content: "c",
        momentDate: "2026-01-01",
      }),
    ).rejects.toThrow();
    expect(fake.get).not.toHaveBeenCalled();
    expect(fake.post).not.toHaveBeenCalled();
  });

  it("does not expose password or CSRF token via JSON.stringify or object spread", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);

    const serialized = JSON.stringify(client);
    const spread = JSON.stringify({ ...client });
    const keys = Object.keys(client);
    for (const text of [serialized, spread, JSON.stringify(keys)]) {
      expect(text).not.toContain(TEST_PASSWORD);
      expect(text).not.toContain(FIRST_CSRF);
      expect(text).not.toContain(SECOND_CSRF);
    }

    fake.post.mockResolvedValueOnce(
      fakeResponse(401, { ok: false, message: "请先登录后台。" }),
    );
    const error = await captureError(
      client.createDraft({
        title: "t",
        slug: "s",
        content: "c",
        momentDate: "2026-01-01",
      }),
    );
    expectNoSecret(error, TEST_PASSWORD);
    expectNoSecret(error, SECOND_CSRF);
    expectNoSecret(error, "cookie-csrf-value-must-not-be-used");
  });
});

describe("login", () => {
  it("runs exact GET /me -> POST /auth/login -> GET /me sequence with expected payload and CSRF header", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get
      .mockResolvedValueOnce(fakeResponse(200, meBody(FIRST_CSRF)))
      .mockResolvedValueOnce(
        fakeResponse(
          200,
          meBody(SECOND_CSRF, true, {
            id: 3,
            userName: TEST_USER,
            role: "owner",
          }),
        ),
      );
    fake.post.mockResolvedValueOnce(fakeResponse(200, loginSuccessJson()));

    await client.login(TEST_USER, TEST_PASSWORD);

    expect(fake.get).toHaveBeenCalledTimes(2);
    expect(fake.post).toHaveBeenCalledTimes(1);
    expect(getUrl(fake, 0)).toBe("/api/v1/me");
    expect(getUrl(fake, 1)).toBe("/api/v1/me");

    const orderGet1 = fake.get.mock.invocationCallOrder[0] ?? 0;
    const orderPost = fake.post.mock.invocationCallOrder[0] ?? 0;
    const orderGet2 = fake.get.mock.invocationCallOrder[1] ?? 0;
    expect(orderGet1).toBeLessThan(orderPost);
    expect(orderPost).toBeLessThan(orderGet2);

    const { url, options } = postCall(fake, 0);
    expect(url).toBe("/api/v1/auth/login");
    expect(options.data).toEqual({
      userName: TEST_USER,
      password: TEST_PASSWORD,
      rememberMe: false,
      returnUrl: "/admin",
    });
    if (options.data && typeof options.data === "object") {
      expect(Object.keys(options.data).sort()).toEqual(
        ["password", "rememberMe", "returnUrl", "userName"].sort(),
      );
    }
    expect(options.headers).toEqual({ "x-csrf-token": FIRST_CSRF });
    expect(options.multipart).toBeUndefined();
    expect(fake.cookies).not.toHaveBeenCalled();

    // Subsequent write uses the NEW csrf token from the second /me.
    fake.post.mockResolvedValueOnce(fakeResponse(201, momentSavedBody()));
    await client.createDraft({
      title: "标题",
      slug: "slug-1",
      content: "正文",
      momentDate: "2026-12-30",
    });
    expect(postCall(fake, 1).options.headers).toEqual({
      "x-csrf-token": SECOND_CSRF,
    });
  });

  it("never treats an already-authenticated first /me as skipping the login sequence", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get
      .mockResolvedValueOnce(
        fakeResponse(
          200,
          meBody(FIRST_CSRF, true, { id: 9, userName: "someone" }),
        ),
      )
      .mockResolvedValueOnce(
        fakeResponse(
          200,
          meBody(SECOND_CSRF, true, { id: 9, userName: "someone" }),
        ),
      );
    fake.post.mockResolvedValueOnce(fakeResponse(200, loginSuccessJson()));

    await client.login(TEST_USER, TEST_PASSWORD);
    expect(fake.post).toHaveBeenCalledTimes(1);
    expect(postCall(fake, 0).options.headers).toEqual({
      "x-csrf-token": FIRST_CSRF,
    });
  });

  it("401 on login gives generic error without password and does not retry or verify /me", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(fakeResponse(200, meBody(FIRST_CSRF)));
    fake.post.mockResolvedValueOnce(
      fakeResponse(401, { ok: false, message: "登录名或口令不对。" }),
    );

    const error = await captureError(client.login(TEST_USER, TEST_PASSWORD));
    expectNoSecret(error, TEST_PASSWORD);
    expectUncertain(error, false, 401);
    expect(fake.post).toHaveBeenCalledTimes(1);
    expect(fake.get).toHaveBeenCalledTimes(1);
  });

  it("rejects login when first /me fails or lacks a non-empty csrfToken, without POSTing", async () => {
    const cases = [
      fakeResponse(500, { ok: false, message: "err" }),
      fakeResponse(200, { authenticated: false, csrfToken: "" }),
      fakeResponse(200, { authenticated: false }),
      fakeResponse(200, "<html><body>login</body></html>", {
        "content-type": "text/html",
      }),
    ];
    for (const response of cases) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      fake.get.mockResolvedValueOnce(response);
      const error = await captureError(client.login(TEST_USER, TEST_PASSWORD));
      expect(error).toBeInstanceOf(Error);
      expectNoSecret(error, TEST_PASSWORD);
      expect(fake.post).not.toHaveBeenCalled();
      expect(fake.get).toHaveBeenCalledTimes(1);
    }
  });

  it("rejects login when second /me is unauthenticated, has null user, or lacks new csrfToken", async () => {
    const badSecondBodies = [
      meBody(SECOND_CSRF, false, null),
      meBody(SECOND_CSRF, true, null),
      { ...meBody(SECOND_CSRF, true, { id: 1 }), csrfToken: "" },
      { authenticated: true, user: { id: 1 }, csrfToken: "" },
    ];
    for (const body of badSecondBodies) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      fake.get
        .mockResolvedValueOnce(fakeResponse(200, meBody(FIRST_CSRF)))
        .mockResolvedValueOnce(fakeResponse(200, body));
      fake.post.mockResolvedValueOnce(fakeResponse(200, loginSuccessJson()));

      const error = await captureError(client.login(TEST_USER, TEST_PASSWORD));
      expect(error).toBeInstanceOf(Error);
      expectNoSecret(error, TEST_PASSWORD);
    }

    // Second /me returning HTML or non-200 must also fail.
    for (const secondResponse of [
      fakeResponse(200, "<html>not json</html>", {
        "content-type": "text/html",
      }),
      fakeResponse(500, { ok: false, message: "server error" }),
    ]) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      fake.get
        .mockResolvedValueOnce(fakeResponse(200, meBody(FIRST_CSRF)))
        .mockResolvedValueOnce(secondResponse);
      fake.post.mockResolvedValueOnce(fakeResponse(200, loginSuccessJson()));
      const error = await captureError(client.login(TEST_USER, TEST_PASSWORD));
      expectNoSecret(error, TEST_PASSWORD);
    }
  });

  it("login POST on CSRF-expired 400 refreshes /me once, retries once, then verifies final /me", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get
      .mockResolvedValueOnce(fakeResponse(200, meBody(FIRST_CSRF)))
      .mockResolvedValueOnce(fakeResponse(200, meBody("csrf-refreshed-login")))
      .mockResolvedValueOnce(
        fakeResponse(200, meBody("csrf-final-after-login", true, { id: 1 })),
      );
    fake.post
      .mockResolvedValueOnce(
        fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
      )
      .mockResolvedValueOnce(fakeResponse(200, loginSuccessJson()));

    await client.login(TEST_USER, TEST_PASSWORD);

    expect(fake.get).toHaveBeenCalledTimes(3);
    expect(fake.post).toHaveBeenCalledTimes(2);
    expect(postCall(fake, 0).options.headers).toEqual({
      "x-csrf-token": FIRST_CSRF,
    });
    expect(postCall(fake, 1).options.headers).toEqual({
      "x-csrf-token": "csrf-refreshed-login",
    });
    // Retried login payload still has rememberMe:false and no extra secrets leaked.
    expect(postCall(fake, 1).options.data).toEqual({
      userName: TEST_USER,
      password: TEST_PASSWORD,
      rememberMe: false,
      returnUrl: "/admin",
    });
  });

  it("login POST never retries on non-expired 400 and never leaks password on network/500 failure", async () => {
    const nonCsrf = makeFakeContext();
    const clientA = new WechatApiClient(nonCsrf.context);
    nonCsrf.get.mockResolvedValueOnce(fakeResponse(200, meBody(FIRST_CSRF)));
    nonCsrf.post.mockResolvedValueOnce(
      fakeResponse(400, { ok: false, message: "登录名或口令不对。" }),
    );
    const errA = await captureError(clientA.login(TEST_USER, TEST_PASSWORD));
    expectNoSecret(errA, TEST_PASSWORD);
    expect(nonCsrf.post).toHaveBeenCalledTimes(1);
    expect(nonCsrf.get).toHaveBeenCalledTimes(1);

    const netFail = makeFakeContext();
    const clientB = new WechatApiClient(netFail.context);
    netFail.get.mockResolvedValueOnce(fakeResponse(200, meBody(FIRST_CSRF)));
    netFail.post.mockRejectedValueOnce(
      new Error(`network failed while sending ${TEST_PASSWORD}`),
    );
    const errB = await captureError(clientB.login(TEST_USER, TEST_PASSWORD));
    expectNoSecret(errB, TEST_PASSWORD);
    expectUncertain(errB, true);
    expect(netFail.post).toHaveBeenCalledTimes(1);

    const http500 = makeFakeContext();
    const clientC = new WechatApiClient(http500.context);
    http500.get.mockResolvedValueOnce(fakeResponse(200, meBody(FIRST_CSRF)));
    http500.post.mockResolvedValueOnce(
      fakeResponse(500, { ok: false, message: "internal error" }),
    );
    const errC = await captureError(clientC.login(TEST_USER, TEST_PASSWORD));
    expectNoSecret(errC, TEST_PASSWORD);
    expectUncertain(errC, true, 500);
  });
});

describe("write request semantics (CSRF single retry, no blind retry, uncertain errors)", () => {
  const draftInput: CreateDraftInput = {
    title: "导入草稿",
    slug: "wechat-draft-1",
    content: "正文 ![x](/media/1.jpg)",
    momentDate: "2026-12-30",
  };

  it("retries once on standard CSRF-expired 400 with refreshed token from GET /me", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);

    fake.post
      .mockResolvedValueOnce(
        fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
      )
      .mockResolvedValueOnce(fakeResponse(201, momentSavedBody()));
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, meBody("csrf-after-expired-1")),
    );

    const result = await client.createDraft({
      title: "t",
      slug: "s",
      content: "c",
      momentDate: "2026-12-30",
    });
    expect(result.id).toBe(101);
    expect(fake.post).toHaveBeenCalledTimes(2);
    expect(fake.get).toHaveBeenCalledTimes(1);
    expect(getUrl(fake, 0)).toBe("/api/v1/me");
    expect(postCall(fake, 0).options.headers).toEqual({
      "x-csrf-token": SECOND_CSRF,
    });
    expect(postCall(fake, 1).options.headers).toEqual({
      "x-csrf-token": "csrf-after-expired-1",
    });
    expect(postCall(fake, 0).options.data).toEqual(
      postCall(fake, 1).options.data,
    );

    // Next write reuses the refreshed token without another /me.
    fake.post.mockResolvedValueOnce(fakeResponse(201, momentSavedBody()));
    await client.createDraft({
      title: "t2",
      slug: "s2",
      content: "c2",
      momentDate: "2026-12-30",
    });
    expect(postCall(fake, 2).options.headers).toEqual({
      "x-csrf-token": "csrf-after-expired-1",
    });
    expect(fake.get).toHaveBeenCalledTimes(1);
  });

  it("applies the same CSRF single retry semantics to uploadImage (multipart)", async () => {
    const { filePath } = await makeTempFile("pic.png", Buffer.from([1, 2, 3]));
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);

    fake.post
      .mockResolvedValueOnce(
        fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
      )
      .mockResolvedValueOnce(
        fakeResponse(200, { ok: true, url: "/uploads/pic.png" }),
      );
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, meBody("csrf-upload-refresh")),
    );

    const url = await client.uploadImage({ path: filePath, name: "pic.png" });
    expect(url).toBe("/uploads/pic.png");
    expect(fake.post).toHaveBeenCalledTimes(2);
    expect(fake.get).toHaveBeenCalledTimes(1);
    expect(postCall(fake, 1).options.headers).toEqual({
      "x-csrf-token": "csrf-upload-refresh",
    });
    // Both attempts carry identical file multipart and never a manual Content-Type.
    const firstMultipart = postCall(fake, 0).options.multipart;
    const secondMultipart = postCall(fake, 1).options.multipart;
    expect(Object.keys(firstMultipart ?? {})).toEqual(["file"]);
    expect(secondMultipart).toEqual(firstMultipart);
  });

  it("stops after exactly one CSRF retry when retry also returns 400 expired (not uncertain)", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);

    fake.post.mockResolvedValue(
      fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
    );
    fake.get.mockResolvedValue(fakeResponse(200, meBody("csrf-still-expired")));

    const error = await captureError(
      client.createDraft({
        title: "t",
        slug: "s",
        content: "c",
        momentDate: "2026-12-30",
      }),
    );
    expectUncertain(error, false, 400);
    expect(fake.post).toHaveBeenCalledTimes(2);
    expect(fake.get).toHaveBeenCalledTimes(1);
  });

  it("throws non-uncertain error without retry if refresh GET /me fails or has no token", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);

    fake.post.mockResolvedValueOnce(
      fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
    );
    fake.get.mockResolvedValueOnce(fakeResponse(200, { csrfToken: "" }));

    const error = await captureError(
      client.createDraft({
        title: "t",
        slug: "s",
        content: "c",
        momentDate: "2026-12-30",
      }),
    );
    expectUncertain(error, false);
    expect(fake.post).toHaveBeenCalledTimes(1);
    expect(fake.get).toHaveBeenCalledTimes(1);

    // Also non-JSON HTML from refresh /me fails cleanly.
    const fake2 = makeFakeContext();
    const client2 = new WechatApiClient(fake2.context);
    await primeLogin(client2, fake2);
    fake2.post.mockResolvedValueOnce(
      fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
    );
    fake2.get.mockResolvedValueOnce(
      fakeResponse(200, "<html></html>", { "content-type": "text/html" }),
    );
    await expect(
      client2.createDraft({
        title: "t",
        slug: "s",
        content: "c",
        momentDate: "2026-12-30",
      }),
    ).rejects.toThrow();
    expect(fake2.post).toHaveBeenCalledTimes(1);
  });

  it("does not treat non-standard 400 (missing ok:false or different message) as CSRF retry", async () => {
    const bodies = [
      { message: CSRF_EXPIRED },
      { ok: false, message: "其它参数错误" },
      { ok: true, message: CSRF_EXPIRED },
    ];
    for (const body of bodies) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      await primeLogin(client, fake);
      fake.post.mockResolvedValueOnce(fakeResponse(400, body));

      const error = await captureError(
        client.createDraft({
          title: "t",
          slug: "s",
          content: "c",
          momentDate: "2026-12-30",
        }),
      );
      expectUncertain(error, false, 400);
      expect(fake.post).toHaveBeenCalledTimes(1);
      expect(fake.get).not.toHaveBeenCalled();
    }
  });

  it.each([400, 401, 413, 422])(
    "never retries status %i (other 400/401/413/422) on draft or upload and marks non-uncertain",
    async (status) => {
      for (const kind of ["draft", "upload"] as const) {
        const fake = makeFakeContext();
        const client = new WechatApiClient(fake.context);
        await primeLogin(client, fake);
        fake.post.mockResolvedValueOnce(
          fakeResponse(status, { ok: false, message: `错误 ${status}` }),
        );
        const action =
          kind === "draft"
            ? client.createDraft(draftInput)
            : (async () => {
                const { filePath } = await makeTempFile(
                  `s-${status}.jpg`,
                  Buffer.from([1, 2, 3]),
                );
                return client.uploadImage({
                  path: filePath,
                  fileName: "up.jpg",
                });
              })();

        const error = await captureError(action);
        expectUncertain(error, false, status);
        expect(fake.post).toHaveBeenCalledTimes(1);
        expect(fake.get).not.toHaveBeenCalled();
      }
    },
  );

  it.each([500, 502, 503, 599])(
    "marks HTTP %i on write as uncertain with public error type and never retries",
    async (status) => {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      await primeLogin(client, fake);
      fake.post.mockResolvedValueOnce(
        fakeResponse(status, { ok: false, message: "server exploded" }),
      );

      const error = await captureError(client.createDraft(draftInput));
      expectUncertain(error, true, status);
      expect(fake.post).toHaveBeenCalledTimes(1);
      expect(fake.get).not.toHaveBeenCalled();

      // Upload path too.
      const { filePath } = await makeTempFile("u500.jpg", Buffer.from([9, 9]));
      fake.post.mockResolvedValueOnce(
        fakeResponse(status, "html error page", {
          "content-type": "text/html",
        }),
      );
      const uploadError = await captureError(
        client.uploadImage({ path: filePath, name: "u500.jpg" }),
      );
      expectUncertain(uploadError, true, status);
      expect(fake.post).toHaveBeenCalledTimes(2);
    },
  );

  it("marks network throw from context.post on write as uncertain and never retries", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockRejectedValueOnce(new Error("connect ECONNRESET"));

    const error = await captureError(client.createDraft(draftInput));
    expectUncertain(error, true);
    expect(fake.post).toHaveBeenCalledTimes(1);
    expect(fake.get).not.toHaveBeenCalled();

    const { filePath } = await makeTempFile("unet.jpg", Buffer.from([9, 9]));
    fake.post.mockRejectedValueOnce(new Error("socket hang up"));
    const uploadError = await captureError(
      client.uploadImage({ path: filePath }),
    );
    expectUncertain(uploadError, true);
    expect(fake.post).toHaveBeenCalledTimes(2);
  });

  it("network throw after CSRF refresh retry on write is also uncertain", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post
      .mockResolvedValueOnce(
        fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
      )
      .mockRejectedValueOnce(new Error("timeout of 30000ms exceeded"));
    fake.get.mockResolvedValueOnce(fakeResponse(200, meBody("csrf-retry-net")));

    const error = await captureError(client.createDraft(draftInput));
    expectUncertain(error, true);
    expect(fake.post).toHaveBeenCalledTimes(2);
    expect(fake.get).toHaveBeenCalledTimes(1);
  });

  it("does not treat HTML responses on write as success", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValue(
      fakeResponse(201, "<html><body>登录页</body></html>", {
        "content-type": "text/html",
      }),
    );

    await expect(client.createDraft(draftInput)).rejects.toThrow();

    const { filePath } = await makeTempFile("htmlup.jpg", Buffer.from([1]));
    fake.post.mockResolvedValue(
      fakeResponse(200, "<html><body>ok</body></html>", {
        "content-type": "text/html",
      }),
    );
    await expect(
      client.uploadImage({ path: filePath, name: "htmlup.jpg" }),
    ).rejects.toThrow();
    expect(fake.post).toHaveBeenCalledTimes(2);
  });

  it("rejects writes made before login without sending requests or CSRF-less calls", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    const error = await captureError(client.createDraft(draftInput));
    expect(error).toBeInstanceOf(Error);
    expectUncertain(error, false);
    expect(fake.post).not.toHaveBeenCalled();
  });

  it("propagates server message on known ApiFailure (422/400) for diagnostics without secrets", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValueOnce(
      fakeResponse(422, { ok: false, message: "还有几项没填好。" }),
    );
    const error = await captureError(client.createDraft(draftInput));
    expectUncertain(error, false, 422);
    expect((error as Error).message).toContain("还有几项没填好。");
    expect(fake.post).toHaveBeenCalledTimes(1);
  });
});

describe("uploadImage", () => {
  it("supports {path,name} and {path,fileName}, uses basename only and never full source path", async () => {
    const bytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2,
    ]);
    const { filePath } = await makeTempFile(
      path.join("nested", "original-very-long-source-name.jpg"),
      bytes,
    );
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValue(
      fakeResponse(200, { ok: true, url: "/uploads/stored-name.jpg" }),
    );

    const url1 = await client.uploadImage({
      path: filePath,
      name: "renamed.jpg",
    });
    expect(url1).toBe("/uploads/stored-name.jpg");

    const url2 = await client.uploadImage({
      path: filePath,
      fileName: "second-name.jpg",
    });
    expect(url2).toBe("/uploads/stored-name.jpg");

    // Also path-only fallback and full-path-like name are reduced to basename.
    const winLike = "C:\\Users\\someone\\Pictures\\wechat-export.png";
    await client.uploadImage({
      path: filePath,
      fileName: winLike,
    });
    await client.uploadImage({ path: filePath });

    expect(fake.post).toHaveBeenCalledTimes(4);
    const expectedNames = [
      "renamed.jpg",
      "second-name.jpg",
      "wechat-export.png",
      path.basename(filePath),
    ];
    for (let i = 0; i < 4; i += 1) {
      const { url, options } = postCall(fake, i);
      expect(url).toBe("/api/v1/admin/media");
      expect(options.multipart).toBeDefined();
      expect(Object.keys(options.multipart ?? {})).toEqual(["file"]);
      const file = (options.multipart as Record<string, unknown>).file as {
        name: string;
        mimeType: string;
        buffer: Buffer;
      };
      expect(Object.keys(file).sort()).toEqual(
        ["buffer", "mimeType", "name"].sort(),
      );
      expect(file.name).toBe(expectedNames[i]);
      expect(file.name).not.toBe(filePath);
      expect(file.name).not.toContain("/");
      expect(file.name).not.toContain("\\");
      expect(Buffer.isBuffer(file.buffer)).toBe(true);
      expect(file.buffer.equals(bytes)).toBe(true);
      expect(options.data).toBeUndefined();

      const headerKeys = Object.keys(options.headers ?? {}).map((key) =>
        key.toLowerCase(),
      );
      expect(headerKeys).toContain("x-csrf-token");
      expect(headerKeys).not.toContain("content-type");
      expect(headerKeys).not.toContain("cookie");
    }
  });

  it("maps extensions to image mime types case-insensitively", async () => {
    const cases: Array<[string, string]> = [
      ["a.jpg", "image/jpeg"],
      ["a.jpeg", "image/jpeg"],
      ["a.JPG", "image/jpeg"],
      ["a.png", "image/png"],
      ["a.PNG", "image/png"],
      ["a.gif", "image/gif"],
      ["a.webp", "image/webp"],
      ["a.avif", "image/avif"],
    ];
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValue(
      fakeResponse(200, { ok: true, url: "/uploads/x" }),
    );

    for (const [fileName] of cases) {
      const { filePath } = await makeTempFile(fileName, Buffer.from([1, 2, 3]));
      await client.uploadImage({ path: filePath, name: fileName });
    }
    for (let i = 0; i < cases.length; i += 1) {
      const file = (
        postCall(fake, i).options.multipart as Record<string, unknown>
      ).file as { name: string; mimeType: string };
      expect(file.mimeType).toBe(cases[i]?.[1]);
      expect(file.name).toBe(cases[i]?.[0]);
    }
  });

  it("upload 200 requires strict {ok:true, url:non-empty-string} JSON shape", async () => {
    const { filePath } = await makeTempFile("strict.jpg", Buffer.from([1, 2]));
    const invalidBodies: Array<[unknown, Record<string, string>]> = [
      [{ ok: true, url: "" }, {}],
      [{ ok: true, url: "   " }, {}],
      [{ ok: true }, {}],
      [{ ok: true, url: 123 }, {}],
      [{ ok: false, url: "/uploads/x" }, {}],
      [{ url: "/uploads/x" }, {}],
      ["<html>login</html>", { "content-type": "text/html" }],
      ["not json at all", { "content-type": "application/json" }],
    ];
    for (const [body, headers] of invalidBodies) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      await primeLogin(client, fake);
      fake.post.mockResolvedValueOnce(fakeResponse(200, body, headers));
      await expect(
        client.uploadImage({ path: filePath, name: "strict.jpg" }),
      ).rejects.toThrow();
    }

    // Non-200 status (e.g. 201 or 202) is not accepted for upload.
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValueOnce(
      fakeResponse(201, { ok: true, url: "/uploads/x" }),
    );
    const error = await captureError(
      client.uploadImage({ path: filePath, name: "strict.jpg" }),
    );
    expectUncertain(error, true);
  });

  it("local read failure rejects before any POST and is not uncertain", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    const missing = path.join(
      os.tmpdir(),
      `definitely-missing-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      "nope.jpg",
    );
    const error = await captureError(
      client.uploadImage({ path: missing, name: "nope.jpg" }),
    );
    expect(error).toBeInstanceOf(Error);
    expectUncertain(error, false);
    expect(fake.post).not.toHaveBeenCalled();
  });
});

describe("listMediaPage", () => {
  it("requests relative page URL and parses documented fields ignoring thumbUrl/previewUrl/hasPrevious", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(fakeResponse(200, mediaPageBody()));

    const page = await client.listMediaPage(2);

    expect(getUrl(fake, 0)).toBe("/api/v1/admin/media?page=2");
    expect(page.page).toBe(2);
    expect(page.pageSize).toBe(24);
    expect(page.totalCount).toBe(30);
    expect(page.totalPages).toBe(2);
    expect(page.hasNext).toBe(false);
    expect(page.driverName).toBe("local");
    expect(page.items).toEqual([
      {
        objectKey: "2026/abc.jpg",
        url: "/uploads/2026/abc.jpg",
        name: "abc.jpg",
        size: 1024,
        uploadedAt: "2026-12-29T10:00:00",
      },
    ]);
  });

  it.each([
    {
      items: [
        { objectKey: "a", url: "/a", name: "a", size: -1, uploadedAt: "x" },
      ],
    },
    {
      items: [
        { objectKey: "a", url: "/a", name: "a", size: 1.5, uploadedAt: "x" },
      ],
    },
    {
      items: [
        { objectKey: "a", url: "/a", name: "a", size: "12", uploadedAt: "x" },
      ],
    },
    {
      items: [{ objectKey: "a", url: "/a", name: "a", uploadedAt: "x" }],
    },
    {
      items: [{ objectKey: 1, url: "/a", name: "a", size: 1, uploadedAt: "x" }],
    },
    { page: "2" },
    { pageSize: -3 },
    { totalCount: 1.25 },
    { totalPages: "2" },
    { hasNext: "false" },
    { driverName: null },
    { items: "not-array" },
  ])("rejects invalid media page shape: %j", async (override) => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(fakeResponse(200, mediaPageBody(override)));
    await expect(client.listMediaPage(2)).rejects.toThrow();
  });

  it("does not treat HTML as media page and does not retry 500 or CSRF-like 400 on GET", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, "<html>login</html>", { "content-type": "text/html" }),
    );
    const htmlErr = await captureError(client.listMediaPage(1));
    expect(htmlErr).toBeInstanceOf(Error);
    expectUncertain(htmlErr, false);
    expect(fake.get).toHaveBeenCalledTimes(1);

    fake.get.mockResolvedValueOnce(
      fakeResponse(500, { ok: false, message: "boom" }),
    );
    const err500 = await captureError(client.listMediaPage(1));
    expectUncertain(err500, false, 500);
    expect(fake.get).toHaveBeenCalledTimes(2);

    fake.get.mockResolvedValueOnce(
      fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
    );
    await expect(client.listMediaPage(1)).rejects.toThrow();
    expect(fake.get).toHaveBeenCalledTimes(3);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid page %s before network",
    async (pageNumber) => {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      await expect(client.listMediaPage(pageNumber)).rejects.toThrow();
      expect(fake.get).not.toHaveBeenCalled();
    },
  );
});

describe("mediaHash", () => {
  it("item10 缺少/空/非数字/负数/小数 Content-Length 均在 body() 前明确拒绝且 bodyCalls=0", async () => {
    for (const value of [undefined, "", "abc", "-1", "1.5"]) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      const headers: Record<string, string> = {
        "content-type": "image/jpeg",
      };
      if (value !== undefined) headers["content-length"] = value;
      const resp = fakeResponse(
        200,
        Buffer.from("chunked-stream-without-valid-length"),
        headers,
      );
      fake.get.mockResolvedValueOnce(resp);

      const err = await captureError(client.mediaHash("/chunked.jpg", 1024));
      expect(err).toBeInstanceOf(WechatImportError);
      expectUncertain(err, false);
      expect(resp.body).toHaveBeenCalledTimes(0);
    }
  });
  it("hashes relative URL binary content with real sha256 and returns byte size", async () => {
    const payload = Buffer.alloc(256 * 1024);
    for (let i = 0; i < payload.length; i += 1) {
      payload[i] = (i * 31 + 7) % 256;
    }
    // Make sure first bytes are image-like, not text.
    payload[0] = 0x89;
    payload[1] = 0x50;

    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, payload, {
        "content-type": "image/jpeg",
        "content-length": String(payload.byteLength),
      }),
    );

    const result = await client.mediaHash("/uploads/photo.jpg");

    expect(getUrl(fake, 0)).toBe("/uploads/photo.jpg");
    expect(result.size).toBe(payload.byteLength);
    expect(result.sha256).toBe(
      createHash("sha256").update(payload).digest("hex"),
    );
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hashes absolute http(s) URL and matches known SHA-256 test vector", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, Buffer.from("abc"), {
        "content-type": "image/png",
        "content-length": "3",
      }),
    );

    const result = await client.mediaHash(
      "https://cdn.example.com/images/a.png",
      1024,
    );
    expect(getUrl(fake, 0)).toBe("https://cdn.example.com/images/a.png");
    expect(result).toEqual({
      size: 3,
      sha256:
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    });
  });

  it("uses default maxBytes of 20MiB and honors custom maxBytes", async () => {
    expect(DEFAULT_MEDIA_HASH_MAX_BYTES).toBe(20 * 1024 * 1024);

    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    const resp = fakeResponse(200, Buffer.from("01234567890"), {
      "content-type": "image/jpeg",
      "content-length": "11",
    });
    fake.get.mockResolvedValueOnce(resp);
    const err = await captureError(client.mediaHash("/a.jpg", 10));
    expect(resp.body).toHaveBeenCalledTimes(0);
    expect(err).toBeInstanceOf(Error);
    expectUncertain(err, false);
  });

  it("rejects when Content-Length exceeds maxBytes before reading body", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    const resp = fakeResponse(200, Buffer.from("tiny"), {
      "content-type": "image/jpeg",
      "content-length": String(20 * 1024 * 1024 + 1),
    });
    fake.get.mockResolvedValueOnce(resp);

    const err = await captureError(client.mediaHash("/big.jpg"));
    expect(err).toBeInstanceOf(Error);
    expect(resp.body).not.toHaveBeenCalled();
    expectUncertain(err, false);
  });

  it("rejects when Content-Length missing (bodyCalls=0) or lying about size (body checked against maxBytes)", async () => {
    const missingFake = makeFakeContext();
    const missingClient = new WechatApiClient(missingFake.context);
    const missingResp = fakeResponse(200, Buffer.from("12345678901234567890"), {
      "content-type": "image/jpeg",
    });
    missingFake.get.mockResolvedValueOnce(missingResp);
    await expect(missingClient.mediaHash("/missing.jpg", 10)).rejects.toThrow();
    expect(missingResp.body).toHaveBeenCalledTimes(0);

    const lyingFake = makeFakeContext();
    const lyingClient = new WechatApiClient(lyingFake.context);
    const lyingResp = fakeResponse(200, Buffer.from("12345678901234567890"), {
      "content-type": "image/jpeg",
      "content-length": "2",
    });
    lyingFake.get.mockResolvedValueOnce(lyingResp);
    await expect(lyingClient.mediaHash("/lying.jpg", 10)).rejects.toThrow();
    expect(lyingResp.body).toHaveBeenCalledTimes(1); // 有合法长度后仍核实际 body 上限
  });

  it("rejects non-200 status, HTML and JSON even if content-type is spoofed", async () => {
    const htmlBody = (body: string, type: string): FakeApiResponse =>
      fakeResponse(200, body, {
        "content-type": type,
        "content-length": String(Buffer.byteLength(body)),
      });
    const cases: Array<FakeApiResponse> = [
      fakeResponse(302, "<html>redirect</html>", {
        "content-type": "text/html",
      }),
      htmlBody(
        "<!DOCTYPE html><html><body>请登录</body></html>",
        "text/html; charset=utf-8",
      ),
      htmlBody('{"ok":false,"message":"请先登录后台。"}', "application/json"),
      htmlBody('  \n  {"id":1}', "image/jpeg"),
      htmlBody("<html><body>not an image</body></html>", "image/jpeg"),
      fakeResponse(401, Buffer.from("unauthorized"), {
        "content-type": "image/jpeg",
      }),
      fakeResponse(404, Buffer.from("not found"), {
        "content-type": "image/png",
      }),
      fakeResponse(500, Buffer.from("server error"), {
        "content-type": "image/jpeg",
      }),
    ];
    for (const resp of cases) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      fake.get.mockResolvedValueOnce(resp);
      const err = await captureError(client.mediaHash("/media/x.jpg"));
      expect(err).toBeInstanceOf(Error);
      expectUncertain(err, false);
      expect(fake.get).toHaveBeenCalledTimes(1);
    }
  });

  it("network failure on mediaHash GET rejects without uncertain:true (never marks upload succeeded)", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockRejectedValueOnce(new Error("network down"));

    const error = await captureError(client.mediaHash("/media/x.jpg"));
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(WechatImportError);
    expect((error as WechatImportError).uncertain).not.toBe(true);
    expect(fake.post).not.toHaveBeenCalled();
  });

  it("rejects unsafe URLs (non-http scheme, embedded credentials, protocol-relative) before GET", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    for (const bad of [
      "file:///etc/passwd",
      "data:image/png;base64,aaaa",
      "javascript:alert(1)",
      "//evil.example.com/a.jpg",
      "https://user:pass123@example.com/a.jpg",
      "\\\\evil\\share\\a.jpg",
      "not-a-valid-url",
    ]) {
      const err = await captureError(client.mediaHash(bad));
      expect(err).toBeInstanceOf(Error);
      expectUncertain(err, false);
    }
    expect(fake.get).not.toHaveBeenCalled();
  });
});

describe("getMoment", () => {
  it("requests /api/v1/admin/moments/{id}, strictly parses all 13 fields on 200 and returns undefined on 404", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    const full = momentEdit();
    fake.get.mockResolvedValueOnce(fakeResponse(200, full));

    const result = await client.getMoment(42);
    expect(getUrl(fake, 0)).toBe("/api/v1/admin/moments/42");
    expect(result).toEqual(full);

    // Nullable fields set to null are also valid.
    fake.get.mockResolvedValueOnce(
      fakeResponse(
        200,
        momentEdit({
          summary: null,
          coverUrl: null,
          mood: null,
          location: null,
          hasPassword: false,
        }),
      ),
    );
    const nullableResult = await client.getMoment(42);
    expect(nullableResult?.summary).toBeNull();
    expect(nullableResult?.mood).toBeNull();

    fake.get.mockResolvedValueOnce(
      fakeResponse(404, { ok: false, message: "这条记录不存在。" }),
    );
    const missing = await client.getMoment(999);
    expect(missing).toBeUndefined();
    expect(getUrl(fake, 2)).toBe("/api/v1/admin/moments/999");
  });

  const editFields = Object.keys(momentEdit());

  it.each(editFields)(
    "strictly rejects 200 JSON missing field %s",
    async (field) => {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      const body: Record<string, unknown> = { ...momentEdit() };
      delete body[field];
      fake.get.mockResolvedValueOnce(fakeResponse(200, body));
      await expect(client.getMoment(42)).rejects.toThrow();
    },
  );

  it.each([
    ["id", "42"],
    ["title", 123],
    ["slug", null],
    ["content", undefined],
    ["summary", 42],
    ["summary", undefined],
    ["coverUrl", 123],
    ["mood", {}],
    ["location", false],
    ["momentDate", null],
    ["hasPassword", "false"],
    ["status", null],
    ["allowComment", 0],
    ["url", null],
  ])("strictly rejects wrong type for %s (%s)", async (field, value) => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, { ...momentEdit(), [field]: value }),
    );
    await expect(client.getMoment(42)).rejects.toThrow();
  });

  it("does not treat HTML 200 as a moment, throws on 401/500 without retry, and validates id", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, "<html>login</html>", { "content-type": "text/html" }),
    );
    await expect(client.getMoment(42)).rejects.toThrow();
    expect(fake.get).toHaveBeenCalledTimes(1);

    fake.get.mockResolvedValueOnce(
      fakeResponse(401, { ok: false, message: "请先登录后台。" }),
    );
    const err401 = await captureError(client.getMoment(42));
    expectUncertain(err401, false, 401);
    expect(fake.get).toHaveBeenCalledTimes(2);

    fake.get.mockResolvedValueOnce(fakeResponse(500, { ok: false }));
    const err500 = await captureError(client.getMoment(42));
    expectUncertain(err500, false, 500);
    expect(fake.get).toHaveBeenCalledTimes(3);

    for (const badId of [0, -1, 1.5, Number.NaN]) {
      await expect(client.getMoment(badId)).rejects.toThrow();
    }
    expect(fake.get).toHaveBeenCalledTimes(3);
  });
});

describe("findMomentIdBySlug", () => {
  it("encodes slug in relative URL and returns detail.id only when detail.id/slug match", async () => {
    const slug = "微信 导入/测试?x=1#tag";
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, {
        ok: true,
        detail: { id: 77, slug, title: "标题" },
        contentHtml: "<p>正文</p>",
      }),
    );

    const id = await client.findMomentIdBySlug(slug);
    expect(id).toBe(77);
    expect(getUrl(fake, 0)).toBe(`/api/v1/moments/${encodeURIComponent(slug)}`);
  });

  it("returns undefined on 404 or slug mismatch, never returning mismatched id", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    fake.get
      .mockResolvedValueOnce(
        fakeResponse(404, { ok: false, message: "这段记录不存在。" }),
      )
      .mockResolvedValueOnce(
        fakeResponse(200, {
          ok: true,
          detail: { id: 99, slug: "different-slug" },
        }),
      );

    expect(await client.findMomentIdBySlug("wanted-slug")).toBeUndefined();
    expect(await client.findMomentIdBySlug("wanted-slug")).toBeUndefined();
    expect(fake.get).toHaveBeenCalledTimes(2);
  });

  it("throws on malformed 200 shape or HTML or non-404 error status", async () => {
    const responses = [
      fakeResponse(200, "<html>login</html>", { "content-type": "text/html" }),
      fakeResponse(200, { ok: true }),
      fakeResponse(200, { detail: { id: "1", slug: "s" } }),
      fakeResponse(200, { detail: { slug: "s" } }),
      fakeResponse(500, { ok: false }),
      fakeResponse(401, { ok: false }),
    ];
    for (const response of responses) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      fake.get.mockResolvedValueOnce(response);
      const err = await captureError(client.findMomentIdBySlug("s"));
      expect(err).toBeInstanceOf(Error);
      expectUncertain(err, false);
      expect(fake.get).toHaveBeenCalledTimes(1);
    }
  });
});

describe("createDraft", () => {
  it("POSTs exact 12 fields with draft defaults and status 201 result", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValueOnce(fakeResponse(201, momentSavedBody()));

    const input: CreateDraftInput = {
      title: "微信照片 · 2026年5月",
      slug: "wechat-2026-05",
      content: "![img](/uploads/1.jpg)",
      momentDate: "2026-05-01T08:00:00",
    };
    const saved = await client.createDraft(input);

    expect(saved).toEqual({
      id: 101,
      slug: "wechat-2026-001",
      url: "/moments/wechat-2026-001",
      ok: true,
    });
    const { url, options } = postCall(fake, 0);
    expect(url).toBe("/api/v1/admin/moments");
    expect(options.headers).toEqual({ "x-csrf-token": SECOND_CSRF });
    expect(options.data).toEqual({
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
    });
    if (options.data && typeof options.data === "object") {
      expect(Object.keys(options.data)).toHaveLength(12);
    }
    expect(options.multipart).toBeUndefined();
  });

  it("never allows caller to sneak status=published, allowComment=true, password or coverUrl into draft creation", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValueOnce(fakeResponse(201, momentSavedBody()));

    const malicious = {
      title: "标题",
      slug: "safe-slug",
      content: "正文",
      momentDate: "2026-06-01",
      status: "published",
      allowComment: true,
      password: "attacker-password",
      clearPassword: true,
      coverUrl: "https://evil.example/x.jpg",
      summary: "attacker summary",
    } as unknown as CreateDraftInput;

    await client.createDraft(malicious);
    const data = postCall(fake, 0).options.data as Record<string, unknown>;
    expect(Object.keys(data)).toHaveLength(12);
    expect(data.status).toBe("draft");
    expect(data.allowComment).toBe(false);
    expect(data.password).toBeNull();
    expect(data.clearPassword).toBe(false);
    expect(data.coverUrl).toBeNull();
    expect(data.summary).toBeNull();
    expect(data.title).toBe("标题");
    expect(data.slug).toBe("safe-slug");
    expect(data.momentDate).toBe("2026-06-01");
  });

  it("requires HTTP 201 and strict {id:number,slug,url,ok:true} JSON", async () => {
    const badResponses: FakeApiResponse[] = [
      fakeResponse(200, momentSavedBody()),
      fakeResponse(201, momentSavedBody({ ok: false })),
      fakeResponse(201, { id: 101, slug: "a", url: "/moments/a" }),
      fakeResponse(201, momentSavedBody({ id: "101" })),
      fakeResponse(201, { ok: true, id: 101, slug: "a" }),
      fakeResponse(201, "<html>created</html>", {
        "content-type": "text/html",
      }),
    ];
    for (const response of badResponses) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      await primeLogin(client, fake);
      fake.post.mockResolvedValueOnce(response);
      const error = await captureError(
        client.createDraft({
          title: "t",
          slug: "s",
          content: "c",
          momentDate: "2026-01-01",
        }),
      );
      expectUncertain(error, true);
    }
  });
});

describe("updateDraft", () => {
  it("POSTs (not PUT) to /api/v1/admin/moments/{id} with full 12 fields preserving metadata and password flag", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValueOnce(
      fakeResponse(200, momentSavedBody({ id: 42, slug: "original-slug" })),
    );

    const existing = momentEdit();
    const saved = await client.updateDraft(existing, "全新正文内容");

    expect(saved.id).toBe(42);
    expect(saved.ok).toBe(true);
    expect(fake.put).not.toHaveBeenCalled();
    const { url, options } = postCall(fake, 0);
    expect(url).toBe("/api/v1/admin/moments/42");
    expect(options.data).toEqual({
      title: existing.title,
      slug: existing.slug,
      content: "全新正文内容",
      summary: existing.summary,
      coverUrl: existing.coverUrl,
      mood: existing.mood,
      location: existing.location,
      momentDate: existing.momentDate,
      password: null,
      clearPassword: false,
      status: "draft",
      allowComment: false,
    });
    if (options.data && typeof options.data === "object") {
      expect(Object.keys(options.data)).toHaveLength(12);
    }
    expect(options.headers).toEqual({ "x-csrf-token": SECOND_CSRF });
  });

  it("allows a replacement cover URL while preserving all other draft fields", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValueOnce(
      fakeResponse(200, momentSavedBody({ id: 42, slug: "original-slug" })),
    );
    const existing = momentEdit({ coverUrl: "/uploads/old.jpg" });

    await client.updateDraft(
      existing,
      "![图片](/uploads/new.jpg)",
      "/uploads/new.jpg",
    );

    const data = postCall(fake, 0).options.data as Record<string, unknown>;
    expect(data.coverUrl).toBe("/uploads/new.jpg");
    expect(data.content).toBe("![图片](/uploads/new.jpg)");
    expect(data.title).toBe(existing.title);
    expect(data.slug).toBe(existing.slug);
    expect(data.summary).toBe(existing.summary);
    expect(data.password).toBeNull();
    expect(data.clearPassword).toBe(false);
    expect(data.status).toBe("draft");
    expect(data.allowComment).toBe(false);
  });

  it("preserves null metadata values as null (keys not dropped or turned into undefined) and password flags", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockResolvedValueOnce(
      fakeResponse(200, momentSavedBody({ id: 7 })),
    );
    const existing = momentEdit({
      id: 7,
      summary: null,
      coverUrl: null,
      mood: null,
      location: null,
      hasPassword: true,
      content: "old body that must be replaced",
    });

    await client.updateDraft(existing, "new body");
    const data = postCall(fake, 0).options.data as Record<string, unknown>;
    expect(data).toEqual({
      title: existing.title,
      slug: existing.slug,
      content: "new body",
      summary: null,
      coverUrl: null,
      mood: null,
      location: null,
      momentDate: existing.momentDate,
      password: null,
      clearPassword: false,
      status: "draft",
      allowComment: false,
    });
    for (const key of ["summary", "coverUrl", "mood", "location"]) {
      expect(key in data).toBe(true);
      expect(data[key]).toBeNull();
    }
    expect(JSON.stringify(data)).not.toContain("old body");
    expect(JSON.stringify(data)).toContain("new body");
  });

  it.each([
    { status: "published" },
    { status: "Published" },
    { status: "public" },
    { status: "" },
    { allowComment: true },
  ])(
    "rejects non-draft or allowComment=true before any network call: %j",
    async (override) => {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      await primeLogin(client, fake);

      const error = await captureError(
        client.updateDraft(momentEdit(override), "new content"),
      );
      expect(error).toBeInstanceOf(Error);
      expectUncertain(error, false);
      expect(fake.post).not.toHaveBeenCalled();
      expect(fake.get).not.toHaveBeenCalled();
      expect(fake.put).not.toHaveBeenCalled();
    },
  );

  it("updateDraft sends identical full payload across a single CSRF retry", async () => {
    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);

    fake.post
      .mockResolvedValueOnce(
        fakeResponse(400, { ok: false, message: CSRF_EXPIRED }),
      )
      .mockResolvedValueOnce(fakeResponse(200, momentSavedBody({ id: 42 })));
    fake.get.mockResolvedValueOnce(
      fakeResponse(200, meBody("csrf-update-retry")),
    );

    const existing = momentEdit();
    await client.updateDraft(existing, "retry body");

    expect(fake.post).toHaveBeenCalledTimes(2);
    expect(fake.get).toHaveBeenCalledTimes(1);
    expect(postCall(fake, 0).url).toBe("/api/v1/admin/moments/42");
    expect(postCall(fake, 1).url).toBe("/api/v1/admin/moments/42");
    expect(postCall(fake, 0).options.data).toEqual(
      postCall(fake, 1).options.data,
    );
    expect(postCall(fake, 1).options.headers).toEqual({
      "x-csrf-token": "csrf-update-retry",
    });
  });

  it("updateDraft 422/404/401 are non-uncertain and not retried; 500/network are uncertain", async () => {
    for (const [status, uncertain] of [
      [422, false],
      [404, false],
      [401, false],
      [500, true],
    ] as const) {
      const fake = makeFakeContext();
      const client = new WechatApiClient(fake.context);
      await primeLogin(client, fake);
      fake.post.mockResolvedValueOnce(
        fakeResponse(status, { ok: false, message: "更新失败" }),
      );
      const error = await captureError(
        client.updateDraft(momentEdit(), "content"),
      );
      expectUncertain(error, uncertain, status);
      expect(fake.post).toHaveBeenCalledTimes(1);
    }

    const fake = makeFakeContext();
    const client = new WechatApiClient(fake.context);
    await primeLogin(client, fake);
    fake.post.mockRejectedValueOnce(new Error("ECONNRESET"));
    const netErr = await captureError(
      client.updateDraft(momentEdit(), "content"),
    );
    expectUncertain(netErr, true);
    expect(fake.post).toHaveBeenCalledTimes(1);
  });
});
