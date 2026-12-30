import { afterEach, describe, expect, it, vi } from "vitest";
import { NETWORK_ERROR } from "./api-error";

type Reply = { status: number; body: unknown };

const token = (value: string): Reply => ({
  status: 200,
  body: { ok: true, csrfToken: value },
});
const accepted: Reply = { status: 200, body: { ok: true } };
const expired: Reply = {
  status: 400,
  body: { ok: false, message: "页面已过期，请刷新后重试。" },
};

/** 假的后端：按请求先后依次答复。取令牌（GET /api/v1/me）和写请求（POST）都走这里。 */
function stubBackend(...replies: Reply[]) {
  const seen: { path: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      if (init.signal?.aborted) {
        throw new DOMException("The user aborted a request.", "AbortError");
      }
      seen.push({ path: String(input), init });
      const reply = replies[Math.min(seen.length - 1, replies.length - 1)];
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { "content-type": "application/json" },
      });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, seen };
}

/**
 * 令牌是按「这一页」记着的，所以每个用例都换一份干净的模块。
 * 换了模块，client-api 用的 ApiError 也跟着是新的一份，要比对就得从同一份模块里取。
 */
async function freshSend() {
  vi.resetModules();
  const { apiSend } = await import("./client-api");
  const { ApiError } = await import("./api-error");
  return { apiSend, ApiError };
}

const writes = (seen: { path: string; init: RequestInit }[]) =>
  seen.filter((call) => call.init.method === "POST");

afterEach(() => vi.unstubAllGlobals());

describe("apiSend（浏览器里发写请求）", () => {
  // 令牌必须和浏览器手里的防伪 Cookie 配成一对，而那一对只能出自浏览器自己发起的请求。
  it("提交之前先由浏览器向后端要一对防伪令牌，再带着令牌、同源、不进缓存地提交", async () => {
    const { apiSend } = await freshSend();
    const { fetchMock, seen } = stubBackend(token("token-1"), accepted);

    await expect(apiSend("/api/v1/heartbeat", { n: 1 })).resolves.toEqual({
      ok: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [ask, post] = seen;
    expect(ask.path).toBe("/api/v1/me");
    expect(ask.init.method).toBeUndefined();
    expect(ask.init.cache).toBe("no-store");

    expect(post.path).toBe("/api/v1/heartbeat");
    expect(post.init.method).toBe("POST");
    expect(post.init.credentials).toBe("same-origin");
    expect(post.init.cache).toBe("no-store");
    const headers = new Headers(post.init.headers);
    expect(headers.get("x-csrf-token")).toBe("token-1");
    expect(headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(post.init.body as string)).toEqual({ n: 1 });
  });

  it("同一页里的第二次写请求复用令牌，不再多跑一趟", async () => {
    const { apiSend } = await freshSend();
    const { fetchMock } = stubBackend(token("token-1"), accepted, accepted);

    await apiSend("/api/v1/visit", {});
    await apiSend("/api/v1/visit", {});

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("并发发出的两个写请求也只向后端要一次令牌", async () => {
    const { apiSend } = await freshSend();
    const { seen } = stubBackend(
      token("token-1"),
      accepted,
      accepted,
      accepted,
    );

    await Promise.all([apiSend("/api/v1/a", {}), apiSend("/api/v1/b", {})]);

    expect(seen.filter((call) => call.path === "/api/v1/me")).toHaveLength(1);
  });
});

describe("令牌过期", () => {
  it("后端说「页面已过期」：重新要一对再试一次，第二次成功", async () => {
    const { apiSend } = await freshSend();
    const { seen } = stubBackend(
      token("token-1"),
      expired,
      token("token-2"),
      accepted,
    );

    await expect(apiSend("/api/v1/visit", {})).resolves.toEqual({ ok: true });

    const [first, second] = writes(seen).map((call) =>
      new Headers(call.init.headers).get("x-csrf-token"),
    );
    expect(first).toBe("token-1");
    expect(second).toBe("token-2");
  });

  it("重试后还是过期：把后端的提示原样抛出，不再重试", async () => {
    const { apiSend } = await freshSend();
    const { fetchMock } = stubBackend(
      token("token-1"),
      expired,
      token("token-2"),
      expired,
    );

    await expect(apiSend("/api/v1/visit", {})).rejects.toMatchObject({
      name: "ApiError",
      status: 400,
      message: "页面已过期，请刷新后重试。",
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("别的失败状态不重试", async () => {
    const { apiSend, ApiError } = await freshSend();
    const { fetchMock } = stubBackend(token("token-1"), {
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: { text: "写点什么吧" },
      },
    });

    const error = await apiSend("/api/v1/moments/a/comments", {}).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      message: "还有几项没填好。",
      fields: { text: "写点什么吧" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("要不到令牌", () => {
  it("后端没给令牌时不发写请求，按网络问题处理", async () => {
    // 取令牌的请求带着后端给的状态码；写请求一次都没发出去。
    const { apiSend } = await freshSend();
    const { fetchMock } = stubBackend({ status: 500, body: { ok: false } });

    await expect(apiSend("/api/v1/visit", {})).rejects.toMatchObject({
      name: "ApiError",
      status: 500,
      message: "服务暂时没有响应，请稍后重试。",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("要令牌时后端拒绝：带着后端的状态码和提示抛出", async () => {
    const { apiSend } = await freshSend();
    stubBackend({
      status: 503,
      body: { ok: false, message: "站点维护中。" },
    });

    await expect(apiSend("/api/v1/visit", {})).rejects.toMatchObject({
      status: 503,
      message: "站点维护中。",
    });
  });

  it("上一次没要到，下一次写请求会重新要", async () => {
    const { apiSend, ApiError } = await freshSend();
    stubBackend(
      { status: 500, body: { ok: false } },
      token("token-1"),
      accepted,
    );

    await expect(apiSend("/api/v1/visit", {})).rejects.toBeInstanceOf(ApiError);
    await expect(apiSend("/api/v1/visit", {})).resolves.toEqual({ ok: true });
  });
});

describe("发不出去", () => {
  it("断网时也抛 ApiError，状态码为 0，调用方只需处理一种错误", async () => {
    const { apiSend } = await freshSend();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );

    await expect(apiSend("/api/v1/visit", {})).rejects.toMatchObject({
      name: "ApiError",
      status: NETWORK_ERROR,
    });
  });

  it("调用方主动取消时原样抛出，不当成网络错误", async () => {
    const { apiSend } = await freshSend();
    stubBackend(token("token-1"), accepted);
    const controller = new AbortController();
    controller.abort();

    const error = await apiSend(
      "/api/v1/visit",
      {},
      { signal: controller.signal },
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe("AbortError");
  });
});

describe("apiGet（浏览器里的同源只读请求）", () => {
  async function freshGet() {
    vi.resetModules();
    const { apiGet } = await import("./client-api");
    return { apiGet };
  }

  it("不申请 CSRF 令牌，同源、no-store 并解析 JSON", async () => {
    const { apiGet } = await freshGet();
    const { fetchMock, seen } = stubBackend({
      status: 200,
      body: { ok: true, condition: "clear" },
    });

    await expect(apiGet("/api/v1/weather")).resolves.toMatchObject({
      condition: "clear",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seen[0].path).toBe("/api/v1/weather");
    expect(seen[0].init.method).toBeUndefined();
    expect(seen[0].init.credentials).toBe("same-origin");
    expect(seen[0].init.cache).toBe("no-store");
    expect(new Headers(seen[0].init.headers).get("accept")).toBe(
      "application/json",
    );
  });

  it("204 返回空值，错误沿用统一 ApiError", async () => {
    const { apiGet } = await freshGet();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    await expect(apiGet("/api/v1/weather")).resolves.toBeUndefined();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { ok: false, message: "天气暂时不可用。" },
          { status: 503 },
        ),
      ),
    );
    await expect(apiGet("/api/v1/weather")).rejects.toMatchObject({
      status: 503,
      message: "天气暂时不可用。",
    });
  });
});

describe("apiDownload（带防伪校验下载私密文件）", () => {
  async function freshDownload() {
    vi.resetModules();
    const { apiDownload } = await import("./client-api");
    return { apiDownload };
  }

  it("带令牌请求文件，成功时把未读取的响应交给调用方", async () => {
    const { apiDownload } = await freshDownload();
    const { seen } = stubBackend(token("token-1"), accepted);

    const response = await apiDownload("/api/v1/admin/backup/export");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    const post = writes(seen)[0];
    expect(post.path).toBe("/api/v1/admin/backup/export");
    expect(new Headers(post.init.headers).get("x-csrf-token")).toBe("token-1");
  });

  it("防伪令牌过期时重新要一对再试一次", async () => {
    const { apiDownload } = await freshDownload();
    const { seen } = stubBackend(
      token("token-1"),
      expired,
      token("token-2"),
      accepted,
    );

    const response = await apiDownload("/api/v1/admin/backup/download");

    expect(response.status).toBe(200);
    expect(
      writes(seen).map((call) =>
        new Headers(call.init.headers).get("x-csrf-token"),
      ),
    ).toEqual(["token-1", "token-2"]);
  });
});

describe("apiSendForm（发一份表单，给自带令牌的旧接口用）", () => {
  async function freshForm() {
    vi.resetModules();
    const form = await import("./client-api");
    const { ApiError } = await import("./api-error");
    return { ...form, ApiError };
  }

  it("原样发出表单；不去要防伪令牌，也不带防伪请求头", async () => {
    const { apiSendForm } = await freshForm();
    const { fetchMock, seen } = stubBackend(accepted);

    const body = new URLSearchParams({ _: "heart-token" });
    body.append("taps[]", "12");
    body.append("taps[]", "40");
    await expect(apiSendForm("/api/heartbeat", body)).resolves.toEqual({
      ok: true,
    });

    // 只有这一次请求：没有先去 /api/v1/me 要令牌。
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [post] = seen;
    expect(post.path).toBe("/api/heartbeat");
    expect(post.init.method).toBe("POST");
    expect(post.init.credentials).toBe("same-origin");
    expect(post.init.cache).toBe("no-store");
    const headers = new Headers(post.init.headers);
    expect(headers.get("content-type")).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(headers.has("x-csrf-token")).toBe(false);
    expect(String(post.init.body)).toBe(
      "_=heart-token&taps%5B%5D=12&taps%5B%5D=40",
    );
  });

  it("后端拒绝时带着状态码和提示抛出", async () => {
    const { apiSendForm, ApiError } = await freshForm();
    stubBackend({
      status: 403,
      body: { ok: false, message: "页面停留太久啦，刷新一下再点。" },
    });

    const error = await apiSendForm(
      "/api/heartbeat",
      new URLSearchParams(),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 403,
      message: "页面停留太久啦，刷新一下再点。",
    });
  });

  it("断网时也抛 ApiError，状态码为 0", async () => {
    const { apiSendForm } = await freshForm();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );

    await expect(
      apiSendForm("/api/heartbeat", new URLSearchParams()),
    ).rejects.toMatchObject({ name: "ApiError", status: NETWORK_ERROR });
  });
});

/** 可控的假 XMLHttpRequest：请求发出去之后，什么时候回、回什么，都由测试决定。 */
class FakeXHR {
  static queue: FakeXHR[] = [];
  static waiters: (() => void)[] = [];

  method = "";
  url = "";
  headers: Record<string, string> = {};
  body: FormData | null = null;
  status = 0;
  responseText = "";
  readyState = 1;
  timeout = 0;
  upload = {
    progress: [] as ((event: ProgressEvent) => void)[],
    addEventListener: (
      type: string,
      listener: (event: ProgressEvent) => void,
    ) => {
      if (type === "progress") this.upload.progress.push(listener);
    },
  };
  private listeners = new Map<string, (() => void)[]>();

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(body: FormData) {
    this.body = body;
    FakeXHR.queue.push(this);
    for (const wake of FakeXHR.waiters.splice(0)) wake();
  }

  abort() {
    if (this.readyState !== 4) this.emit("abort");
  }

  /** 浏览器报告上传进度。 */
  progress(loaded: number, total: number) {
    for (const listener of this.upload.progress) {
      listener({ lengthComputable: true, loaded, total } as ProgressEvent);
    }
  }

  /** 后端回了。 */
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = typeof body === "string" ? body : JSON.stringify(body);
    this.readyState = 4;
    this.emit("load");
  }

  /** 网络断了。 */
  drop() {
    this.emit("error");
  }

  private emit(type: string) {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
}

function stubXhr() {
  FakeXHR.queue = [];
  FakeXHR.waiters = [];
  vi.stubGlobal("XMLHttpRequest", FakeXHR);
  return {
    /** 等到下一个请求发出去，把它交给测试。 */
    async next(): Promise<FakeXHR> {
      while (FakeXHR.queue.length === 0) {
        await new Promise<void>((resolve) => FakeXHR.waiters.push(resolve));
      }
      return FakeXHR.queue.shift() as FakeXHR;
    },
  };
}

describe("apiUpload（上传文件）", () => {
  async function freshUpload() {
    vi.resetModules();
    const upload = await import("./client-api");
    const { ApiError } = await import("./api-error");
    return { ...upload, ApiError };
  }

  const photo = () => {
    const form = new FormData();
    form.append("file", new Blob(["bytes"], { type: "image/jpeg" }), "a.jpg");
    return form;
  };

  it("带着防伪令牌把表单原样发出，拿到可直接使用的地址", async () => {
    const { apiUpload } = await freshUpload();
    stubBackend(token("token-1"));
    const xhr = stubXhr();
    const form = photo();

    const pending = apiUpload<{ ok: boolean; url: string }>(
      "/api/v1/admin/media",
      form,
    );
    const request = await xhr.next();

    expect(request.method).toBe("POST");
    expect(request.url).toBe("/api/v1/admin/media");
    expect(request.headers["x-csrf-token"]).toBe("token-1");
    expect(request.headers["accept"]).toBe("application/json");
    // 不自己写 content-type：multipart 的分隔符要由浏览器生成。
    expect(request.headers["content-type"]).toBeUndefined();
    expect(request.body).toBe(form);

    request.respond(200, { ok: true, url: "/uploads/a.jpg" });
    await expect(pending).resolves.toEqual({ ok: true, url: "/uploads/a.jpg" });
  });

  it("上传过程中报告进度", async () => {
    const { apiUpload } = await freshUpload();
    stubBackend(token("token-1"));
    const xhr = stubXhr();
    const onProgress = vi.fn();

    const pending = apiUpload("/api/v1/admin/media", photo(), {
      onProgress,
    });
    const request = await xhr.next();

    request.progress(50, 200);
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith(0.25);

    request.respond(200, { ok: true });
    await pending;
  });

  it("后端说「页面已过期」：重新要一对令牌再发一次", async () => {
    const { apiUpload } = await freshUpload();
    // 上传本身走 XMLHttpRequest，不走 fetch；假后端收到的两个请求都是「要令牌」。
    stubBackend(token("token-1"), token("token-2"));
    const xhr = stubXhr();

    const pending = apiUpload("/api/v1/admin/media", photo());
    const first = await xhr.next();
    expect(first.headers["x-csrf-token"]).toBe("token-1");

    first.respond(400, { ok: false, message: "页面已过期，请刷新后重试。" });
    const second = await xhr.next();
    expect(second.headers["x-csrf-token"]).toBe("token-2");
    expect(second.body).toBe(first.body);

    second.respond(200, { ok: true, url: "/uploads/b.jpg" });
    await pending;
  });

  it("后端拒绝：带着状态码、提示和按字段归类的错误抛出", async () => {
    const { apiUpload, ApiError } = await freshUpload();
    stubBackend(token("token-1"));
    const xhr = stubXhr();

    const pending = apiUpload("/api/v1/admin/media", photo());
    (await xhr.next()).respond(422, {
      ok: false,
      message: "还有几项没填好。",
      errors: { title: "标题不能为空。" },
    });

    const error = await pending.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      message: "还有几项没填好。",
      fields: { title: "标题不能为空。" },
    });
  });

  it("网关只回了一个状态码、没有提示时（比如文件太大）：按状态码给一句人话", async () => {
    const { apiUpload } = await freshUpload();
    stubBackend(token("token-1"));
    const xhr = stubXhr();

    const pending = apiUpload("/api/v1/admin/media", photo());
    (await xhr.next()).respond(413, "");

    await expect(pending).rejects.toMatchObject({
      name: "ApiError",
      status: 413,
      message: "内容太大了，传不上去，换小一点的试试。",
    });
  });

  it("网关回的是一段网页而不是接口数据：按通用提示处理", async () => {
    const { apiUpload } = await freshUpload();
    stubBackend(token("token-1"));
    const xhr = stubXhr();

    const pending = apiUpload("/api/v1/admin/media", photo());
    (await xhr.next()).respond(502, "<html>bad gateway</html>");

    await expect(pending).rejects.toMatchObject({
      status: 502,
      message: "服务暂时没有响应，请稍后重试。",
    });
  });

  it("断网时抛 ApiError，状态码为 0", async () => {
    const { apiUpload } = await freshUpload();
    stubBackend(token("token-1"));
    const xhr = stubXhr();

    const pending = apiUpload("/api/v1/admin/media", photo());
    (await xhr.next()).drop();

    await expect(pending).rejects.toMatchObject({
      name: "ApiError",
      status: NETWORK_ERROR,
    });
  });

  it("调用方中途取消：请求被掐断，抛出 AbortError", async () => {
    const { apiUpload } = await freshUpload();
    stubBackend(token("token-1"));
    const xhr = stubXhr();
    const controller = new AbortController();

    const pending = apiUpload("/api/v1/admin/media", photo(), {
      signal: controller.signal,
    });
    const request = await xhr.next();
    controller.abort();
    expect(request.readyState).not.toBe(4);

    const error = await pending.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe("AbortError");
  });
});
