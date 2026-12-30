import { cookies, headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch, getDefaultWeather, getHome } from "./api";
import { GENERIC_ERROR_MESSAGE, NETWORK_ERROR } from "./api-error";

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
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(status === 204 ? null : text, {
      status,
      headers: { "content-type": contentType },
    }),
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
  it("默认天气未配置时把 204 归一成 null，仍走访客透传", async () => {
    stubCookieHeader("ourstory.auth=abc");
    stubRequestHeaders({ "user-agent": "weather-test" });
    const fetchMock = stubFetch(204, null);

    await expect(getDefaultWeather()).resolves.toBeNull();

    const { url, headers } = sentRequest(fetchMock);
    expect(url).toBe("http://127.0.0.1:5080/api/v1/weather");
    expect(headers.get("cookie")).toBe("ourstory.auth=abc");
    expect(headers.get("user-agent")).toBe("weather-test");
  });

  it("getDefaultWeather 以 6000ms 超时并把 signal 原样透传给 fetch", async () => {
    stubCookieHeader("");
    const controller = new AbortController();
    const timeoutSpy = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(controller.signal);
    const body = {
      ok: true,
      boyCity: "上海",
      girlCity: "哈尔滨",
      boy: { locationLabel: "上海" },
      girl: null,
    };
    const fetchMock = stubFetch(200, body);

    await expect(getDefaultWeather()).resolves.toEqual(body);

    expect(timeoutSpy).toHaveBeenCalledTimes(1);
    expect(timeoutSpy).toHaveBeenCalledWith(6000);
    expect(sentRequest(fetchMock).init.signal).toBe(controller.signal);
    expect(controller.signal.aborted).toBe(false);
  });

  it("其他服务端取数接口不附带天气超时 signal", async () => {
    stubCookieHeader("");
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    const fetchMock = stubFetch(200, { ok: true });

    await getHome();

    expect(timeoutSpy).not.toHaveBeenCalled();
    expect(sentRequest(fetchMock).init.signal).toBeUndefined();
  });

  it("getDefaultWeather 超时 abort 被 apiFetch 包成 ApiError", async () => {
    stubCookieHeader("");
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const fetchMock = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            reject(new Error("expected fetch to receive an AbortSignal"));
            return;
          }
          const onAbort = () =>
            reject(
              signal.reason ??
                new DOMException("The operation was aborted.", "AbortError"),
            );
          if (signal.aborted) {
            onAbort();
            return;
          }
          signal.addEventListener("abort", onAbort, { once: true });
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const errorPromise = getDefaultWeather().catch((e: unknown) => e);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sentRequest(fetchMock).init.signal).toBe(controller.signal);

    controller.abort(
      new DOMException("The operation timed out.", "TimeoutError"),
    );
    const error = await errorPromise;

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: NETWORK_ERROR,
      message: GENERIC_ERROR_MESSAGE,
    });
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
