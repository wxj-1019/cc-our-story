import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VisitRecorder } from "./visit-recorder";

// 「同一个人一天只报一次」是按模块记的，所以每个用例用不同的日期或账号，互不干扰。

function stubBackend() {
  const seen: { path: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({ path, init });
      const body =
        path === "/api/v1/me" ? { ok: true, csrfToken: "t" } : { ok: true };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return () => seen.filter((call) => call.path !== "/api/v1/me");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("VisitRecorder", () => {
  it("打开首页后向后端报一声「今天来过」，带上防伪令牌", async () => {
    const writes = stubBackend();

    render(<VisitRecorder today="2026-12-25" userId={1} />);

    await waitFor(() => expect(writes()).toHaveLength(1));
    const { path, init } = writes()[0];
    expect(path).toBe("/api/v1/visit");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("t");
    expect(init.credentials).toBe("same-origin");
  });

  it("同一个人同一天只报一次：首页重新挂载也不再报", async () => {
    const writes = stubBackend();

    const first = render(<VisitRecorder today="2026-12-25" userId={2} />);
    await waitFor(() => expect(writes()).toHaveLength(1));
    first.unmount();
    render(<VisitRecorder today="2026-12-25" userId={2} />);

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(writes()).toHaveLength(1);
  });

  it("换了人、或者过了一天，各报各的", async () => {
    const writes = stubBackend();

    render(<VisitRecorder today="2026-12-25" userId={3} />);
    render(<VisitRecorder today="2026-12-25" userId={4} />);
    render(<VisitRecorder today="2026-12-26" userId={3} />);

    await waitFor(() => expect(writes()).toHaveLength(3));
  });

  it("报不上也不打扰访客", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    render(<VisitRecorder today="2026-12-25" userId={5} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("自己不画任何东西", () => {
    stubBackend();
    const { container } = render(
      <VisitRecorder today="2026-12-25" userId={6} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
