import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ViewRecorder } from "./view-recorder";

// 「同一页里只报一次」是按模块记的，所以每个用例用不同的 slug，互不干扰。

function stubBackend() {
  const seen: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({ path, init });
      const body =
        path === "/api/v1/me"
          ? { ok: true, csrfToken: "token-1" }
          : { ok: true };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return () => seen.filter((call) => call.path !== "/api/v1/me");
}

afterEach(() => vi.unstubAllGlobals());

describe("ViewRecorder", () => {
  it("显示出来以后向后端报一次浏览：地址里的字符转义，同源发送", async () => {
    const writes = stubBackend();

    render(<ViewRecorder slug="sea side" />);

    await waitFor(() => expect(writes()).toHaveLength(1));
    const { path, init } = writes()[0];
    expect(path).toBe("/api/v1/moments/sea%20side/view");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
  });

  it("同一页里同一篇记录只报一次：组件重新挂载也不再报", async () => {
    const writes = stubBackend();

    const first = render(<ViewRecorder slug="once" />);
    await waitFor(() => expect(writes()).toHaveLength(1));
    first.unmount();
    render(<ViewRecorder slug="once" />);

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(writes()).toHaveLength(1);
  });

  it("不同的记录各报各的", async () => {
    const writes = stubBackend();

    render(<ViewRecorder slug="alpha" />);
    render(<ViewRecorder slug="beta" />);

    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map((call) => call.path)).toEqual([
      "/api/v1/moments/alpha/view",
      "/api/v1/moments/beta/view",
    ]);
  });

  it("报不上也不打扰访客：不抛错、不重试", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    render(<ViewRecorder slug="offline" />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 30));
    // 只试了取令牌那一次；取不到就不发写请求。
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("自己不画任何东西", () => {
    stubBackend();
    const { container } = render(<ViewRecorder slug="silent" />);
    expect(container).toBeEmptyDOMElement();
  });
});
