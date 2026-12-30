import { ApiError, GENERIC_ERROR_MESSAGE, NETWORK_ERROR } from "./api-error";
import type { ApiFailure, Bootstrap } from "./api-types";

type SendOptions = {
  signal?: AbortSignal;
};

type UploadOptions = SendOptions & {
  /** 上传进度，0 到 1；浏览器拿不到总大小时不会被调用。 */
  onProgress?: (ratio: number) => void;
};

const UNREACHABLE_MESSAGE = "网络好像不太顺畅，请检查连接后再试。";

/** 请求体超过大小上限时网关只会回一个状态码，没有一句人话；这里补上。 */
const TOO_LARGE_MESSAGE = "内容太大了，传不上去，换小一点的试试。";

// 这一页已经要到手的防伪令牌；之后的写请求都复用它，不用每次都多跑一趟。
let tokenRequest: Promise<string> | null = null;

/** 后端拒绝时，把它给的那句人话和按字段归类的错误包成 ApiError。 */
function failure(response: Response): Promise<ApiError> {
  return response
    .json()
    .catch(() => null)
    .then((payload) =>
      rejected(
        response.status,
        (payload as ApiFailure | null)?.message,
        (payload as ApiFailure | null)?.errors,
        payload,
      ),
    );
}

/** 按状态码、提示和字段错误组一个 ApiError；提示缺失时按状态码给一句通用的。 */
function rejected(
  status: number,
  message: string | undefined,
  errors: Record<string, string> | null | undefined,
  data?: unknown,
): ApiError {
  return new ApiError(
    status,
    message || (status === 413 ? TOO_LARGE_MESSAGE : GENERIC_ERROR_MESSAGE),
    errors ?? {},
    data,
  );
}

/** 发不出去（断网、超时）统一成 ApiError，调用方只需要处理一种错误；调用方主动取消的请求原样抛出。 */
function unreachable(error: unknown): unknown {
  if (error instanceof DOMException && error.name === "AbortError")
    return error;
  return new ApiError(NETWORK_ERROR, UNREACHABLE_MESSAGE);
}

async function request(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
    });
  } catch (error) {
    throw unreachable(error);
  }
}

/**
 * 向后端要一个防伪令牌，给这一页的写请求用。
 *
 * 令牌必须和浏览器手里的防伪 Cookie 配成一对才有效，所以这一对得由浏览器自己发起的请求去要：
 * 后端在 /api/v1/me 的响应里同时给出令牌、种下 Cookie。
 * 页面里虽然也嵌着一个令牌，但它配的是 Next 替访客取引导数据那一次请求里的 Cookie，
 * 浏览器拿不到那个 Cookie，所以用不了。
 */
function requestToken(): Promise<string> {
  if (tokenRequest) return tokenRequest;

  // 每个页面期间只请求一次；请求失败了就清掉，下一次写操作再要。
  tokenRequest = (async () => {
    const response = await request("/api/v1/me", {
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw await failure(response);

    const bootstrap = (await response
      .json()
      .catch(() => null)) as Bootstrap | null;
    if (!bootstrap?.csrfToken) {
      throw new ApiError(NETWORK_ERROR, GENERIC_ERROR_MESSAGE);
    }
    return bootstrap.csrfToken;
  })().catch((error: unknown) => {
    tokenRequest = null;
    throw error;
  });
  return tokenRequest;
}

/** 浏览器里的同源只读请求；不需要 CSRF，也不进入缓存。 */
export async function apiGet<T>(
  path: string,
  { signal }: SendOptions = {},
): Promise<T> {
  const response = await request(path, {
    headers: { accept: "application/json" },
    signal,
  });
  if (!response.ok) throw await failure(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/**
 * 浏览器里给后端发写请求。同源，自动带上 Cookie；防伪令牌由这里自己向后端要，调用方不用管。
 *
 * 服务端渲染取数走 api.ts 的 apiFetch，不要在客户端组件里引用那一个（它依赖 next/headers）。
 */
export async function apiSend<T>(
  path: string,
  body: unknown,
  { signal }: SendOptions = {},
): Promise<T> {
  let response: Response;
  for (let attempt = 0; ; attempt++) {
    response = await request(path, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-csrf-token": await requestToken(),
      },
      body: JSON.stringify(body),
      signal,
    });

    // 「页面已过期」是令牌和浏览器手里的 Cookie 配不上了（页面开了很久、浏览器中途重开过，会话 Cookie 就没了）。
    // 重新要一对再试一次，不用访客自己去刷新；还是不行就把后端的话原样告诉访客。
    if (response.status !== 400 || attempt > 0) break;
    tokenRequest = null;
  }

  if (!response.ok) throw await failure(response);
  return (await response.json()) as T;
}

/**
 * 带防伪校验下载一份私密文件，返回尚未读取正文的响应。
 * 和 apiSend 一样，防伪 Cookie 配对失效时重新要一对令牌再试一次。
 */
export async function apiDownload(path: string): Promise<Response> {
  let response: Response;
  for (let attempt = 0; ; attempt++) {
    response = await request(path, {
      method: "POST",
      headers: {
        accept: "application/zip, application/json",
        "content-type": "application/json",
        "x-csrf-token": await requestToken(),
      },
      body: "{}",
    });
    if (response.status !== 400 || attempt > 0) break;
    tokenRequest = null;
  }

  if (!response.ok) throw await failure(response);
  return response;
}

/**
 * 发一份表单而不是 JSON。给自带专用令牌的旧接口用（心动），
 * 所以这里不带防伪请求头，也不要令牌。
 */
export async function apiSendForm<T>(
  path: string,
  body: URLSearchParams,
  { signal }: SendOptions = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      signal,
    });
  } catch (error) {
    throw unreachable(error);
  }

  if (!response.ok) throw await failure(response);
  return (await response.json()) as T;
}

/**
 * 上传文件。只有 XMLHttpRequest 能报上传进度，所以不走 fetch；令牌和重试规则与 apiSend 一致。
 * 调用方主动取消时抛出的是名字为 AbortError 的 DOMException，和 fetch 一样。
 */
export async function apiUpload<T>(
  path: string,
  form: FormData,
  options: UploadOptions = {},
): Promise<T> {
  let result: { status: number; body: unknown };
  for (let attempt = 0; ; attempt++) {
    result = await xhrSend(path, form, await requestToken(), options);
    if (result.status !== 400 || attempt > 0) break;
    tokenRequest = null;
  }

  if (result.status < 200 || result.status >= 300) {
    const payload = result.body as ApiFailure | null | undefined;
    throw rejected(result.status, payload?.message, payload?.errors, payload);
  }
  return result.body as T;
}

function xhrSend(
  path: string,
  form: FormData,
  token: string,
  { onProgress, signal }: UploadOptions,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path);
    // 后端出错时网关可能回一段 HTML；按文本收，读不出 JSON 再当成没有提示处理。
    xhr.responseType = "text";
    xhr.setRequestHeader("accept", "application/json");
    xhr.setRequestHeader("x-csrf-token", token);
    xhr.timeout = 120_000;

    if (onProgress) {
      xhr.upload.addEventListener("progress", (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(event.loaded / event.total);
        }
      });
    }

    xhr.addEventListener("load", () => {
      let body: unknown = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = null;
      }
      resolve({ status: xhr.status, body });
    });
    xhr.addEventListener("error", () =>
      reject(new ApiError(NETWORK_ERROR, UNREACHABLE_MESSAGE)),
    );
    xhr.addEventListener("timeout", () =>
      reject(new ApiError(NETWORK_ERROR, UNREACHABLE_MESSAGE)),
    );
    xhr.addEventListener("abort", () =>
      reject(new DOMException("Aborted", "AbortError")),
    );

    // 中途取消：调用方已经不关心结果，直接把请求掐掉。
    signal?.addEventListener(
      "abort",
      () => {
        if (xhr.readyState !== XMLHttpRequest.DONE) xhr.abort();
      },
      { once: true },
    );

    xhr.send(form);
  });
}
