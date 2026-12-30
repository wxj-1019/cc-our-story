import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(
  path.resolve(process.cwd(), "public/sw.js"),
  "utf8",
);

describe("Service Worker 的推送订阅换发", () => {
  it("换发时由浏览器取防伪令牌，并带旧端点登记新订阅", async () => {
    const listeners: Record<string, (event: unknown) => void> = {};
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, csrfToken: "token-renew" }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );
    const worker = {
      addEventListener: vi.fn(
        (name: string, listener: (event: unknown) => void) => {
          listeners[name] = listener;
        },
      ),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn(), matchAll: vi.fn(), openWindow: vi.fn() },
      registration: {
        pushManager: { subscribe: vi.fn() },
        showNotification: vi.fn(),
      },
    };
    vm.runInNewContext(source, { self: worker, fetch: fetchMock, URL });

    const oldSubscription = {
      endpoint: "https://push.example.test/old",
      options: { applicationServerKey: new Uint8Array([1]) },
    };
    const newSubscription = {
      endpoint: "https://push.example.test/new",
      toJSON: () => ({ keys: { p256dh: "public-key", auth: "auth-secret" } }),
    };
    let pending: Promise<void> | undefined;
    listeners.pushsubscriptionchange({
      oldSubscription,
      newSubscription,
      waitUntil: (promise: Promise<void>) => {
        pending = promise;
      },
    });
    await pending;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/me");
    const [path, init] = fetchMock.mock.calls[1];
    expect(path).toBe("/api/push/subscribe");
    expect(init.headers["x-csrf-token"]).toBe("token-renew");
    expect(JSON.parse(init.body)).toEqual({
      endpoint: "https://push.example.test/new",
      p256dh: "public-key",
      auth: "auth-secret",
      previousEndpoint: "https://push.example.test/old",
    });
  });

  it("不建立页面或图片缓存", () => {
    expect(source).not.toContain("caches.");
    expect(source).not.toContain("cache.add");
  });
});
