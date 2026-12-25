import { cookies, headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "./api";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

function stubCookieHeader(value: string) {
  const entries = value
    ? value.split("; ").map((part) => {
        const [name, ...rest] = part.split("=");
        return { name, value: rest.join("=") };
      })
    : [];
  vi.mocked(cookies).mockResolvedValue({ getAll: () => entries } as never);
}

/** 浏览器发给 Next 的那几个请求头（Next 会自动补上访客的真实地址）。 */
function stubRequestHeaders(record: Record<string, string>) {
  vi.mocked(headers).mockResolvedValue(new Headers(record) as never);
}

function stubFetch(
  status: number,
  body: unknown,
  contentType = "application/json",
) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const fetchMock = vi
    .fn()
    .mockResolvedValue(
      new Response(text, { status, headers: { "content-type": contentType } }),
    );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sentRequest(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { url, init, headers: new Headers(init.headers) };
}

beforeEach(() => {
  // restoreMocks 会把上一条的假实现清掉：默认当作访客什么都没带。
  stubRequestHeaders({});
});

afterEach(() => vi.unstubAllGlobals());

describe("apiFetch", () => {
  it("服务端取数带上访客的 Cookie，并且明确不进缓存", async () => {
    stubCookieHeader(".ourstory.auth=abc; ourstory.unlocked=xyz");
    const fetchMock = stubFetch(200, { ok: true });

    await expect(apiFetch("/api/v1/me")).resolves.toEqual({ ok: true });

    const { url, init, headers } = sentRequest(fetchMock);
    expect(url).toBe("http://127.0.0.1:5080/api/v1/me");
    expect(init.cache).toBe("no-store");
    expect(headers.get("cookie")).toBe(
      ".ourstory.auth=abc; ourstory.unlocked=xyz",
    );
    expect(headers.get("accept")).toBe("application/json");
  });

  it("没有 Cookie 时不发送空的 cookie 头", async () => {
    stubCookieHeader("");
    const fetchMock = stubFetch(200, { ok: true });

    await apiFetch("/api/v1/home");

    expect(sentRequest(fetchMock).headers.has("cookie")).toBe(false);
  });

  it("JSON 请求体自动声明类型", async () => {
    stubCookieHeader("");
    const fetchMock = stubFetch(200, { ok: true });

    await apiFetch("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ userName: "boy" }),
    });

    expect(sentRequest(fetchMock).headers.get("content-type")).toBe(
      "application/json",
    );
  });

  it("上传时不碰 content-type，让浏览器自己带上 multipart 的 boundary", async () => {
    stubCookieHeader("");
    const fetchMock = stubFetch(200, { ok: true });
    const form = new FormData();
    form.append("file", new Blob(["x"]), "a.jpg");

    await apiFetch("/api/v1/admin/media", { method: "POST", body: form });

    expect(sentRequest(fetchMock).headers.has("content-type")).toBe(false);
  });

  it("调用方显式给的类型不被覆盖", async () => {
    stubCookieHeader("");
    const fetchMock = stubFetch(200, { ok: true });

    await apiFetch("/api/v1/x", {
      method: "POST",
      body: "abc",
      headers: { "content-type": "text/plain" },
    });

    expect(sentRequest(fetchMock).headers.get("content-type")).toBe(
      "text/plain",
    );
  });

  it("出错时抛出带状态码、提示和字段错误的 ApiError", async () => {
    stubCookieHeader("");
    stubFetch(422, {
      ok: false,
      message: "还有几项没填好。",
      errors: { content: "写点什么吧" },
    });

    const error = await apiFetch("/api/v1/moments/a/comments", {
      method: "POST",
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      message: "还有几项没填好。",
      fields: { content: "写点什么吧" },
    });
  });

  it("错误体不是 JSON（比如网关的 HTML）时给出通用提示，而不是崩在解析上", async () => {
    stubCookieHeader("");
    stubFetch(502, "<html>Bad Gateway</html>", "text/html");

    await expect(apiFetch("/api/v1/home")).rejects.toMatchObject({
      name: "ApiError",
      status: 502,
      message: "服务暂时没有响应，请稍后重试。",
      fields: {},
    });
  });

  it("没有内容的成功响应不强行解析 JSON", async () => {
    stubCookieHeader("");
    const fetchMock = stubFetch(200, "", "application/json");

    await expect(apiFetch("/api/v1/x")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("替访客取数时带上访客自己的 User-Agent 和真实地址：后端靠这两样认访客", async () => {
    stubCookieHeader("");
    stubRequestHeaders({
      "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)",
      "x-forwarded-for": "203.0.113.7",
    });
    const fetchMock = stubFetch(200, { ok: true });

    await apiFetch("/api/v1/home");

    const { headers } = sentRequest(fetchMock);
    expect(headers.get("user-agent")).toBe(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)",
    );
    expect(headers.get("x-forwarded-for")).toBe("203.0.113.7");
  });

  it("访客没带 User-Agent 和地址时不自己编一个", async () => {
    stubCookieHeader("");
    const fetchMock = stubFetch(200, { ok: true });

    await apiFetch("/api/v1/home");

    expect(sentRequest(fetchMock).headers.has("user-agent")).toBe(false);
    expect(sentRequest(fetchMock).headers.has("x-forwarded-for")).toBe(false);
  });

  it("这两样只认访客自己的：调用方冒充不了别的访客", async () => {
    stubCookieHeader("");
    stubRequestHeaders({
      "user-agent": "visitor-browser/1.0",
      "x-forwarded-for": "198.51.100.4",
    });
    const fetchMock = stubFetch(200, { ok: true });

    await apiFetch("/api/v1/home", {
      headers: {
        "user-agent": "someone-else/9.9",
        "x-forwarded-for": "1.1.1.1",
      },
    });

    const { headers } = sentRequest(fetchMock);
    expect(headers.get("user-agent")).toBe("visitor-browser/1.0");
    expect(headers.get("x-forwarded-for")).toBe("198.51.100.4");
  });
});
