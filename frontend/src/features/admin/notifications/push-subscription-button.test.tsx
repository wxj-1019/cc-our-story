import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applicationServerKey,
  PushSubscriptionButton,
} from "./push-subscription-button";
import { apiSend } from "@/lib/client-api";

vi.mock("@/lib/client-api", () => ({ apiSend: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(apiSend).mockReset();
});

afterEach(() => vi.unstubAllGlobals());

describe("PushSubscriptionButton", () => {
  it("VAPID 公钥按 base64url 解码", () => {
    expect([...applicationServerKey("AQIDBA")]).toEqual([1, 2, 3, 4]);
    expect([...applicationServerKey("-_8")]).toEqual([251, 255]);
  });

  it("点击后先同步请求权限，再注册 Service Worker 和订阅设备", async () => {
    const events: string[] = [];
    const subscription = {
      endpoint: "https://push.example.test/subscription/1",
      toJSON: () => ({ keys: { p256dh: "key", auth: "auth" } }),
      unsubscribe: vi.fn(async () => true),
    };
    const registration = {
      pushManager: {
        getSubscription: vi.fn(async () => null),
        subscribe: vi.fn(async () => {
          events.push("subscribe");
          return subscription;
        }),
      },
    };
    const serviceWorker = {
      getRegistration: vi.fn(async () => null),
      register: vi.fn(async () => {
        events.push("register");
        return registration;
      }),
      ready: Promise.resolve(registration),
    };
    Object.defineProperty(navigator, "serviceWorker", {
      value: serviceWorker,
      configurable: true,
    });
    Object.defineProperty(window, "isSecureContext", {
      value: true,
      configurable: true,
    });
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", {
      permission: "default",
      requestPermission: vi.fn(async () => {
        events.push("permission");
        return "granted";
      }),
    });
    vi.mocked(apiSend).mockImplementation(async (path) => {
      events.push(`api:${path}`);
      return { ok: true, device: "Edge" } as never;
    });
    const changed = vi.fn();
    render(<PushSubscriptionButton publicKey="AQIDBA" onChanged={changed} />);

    await screen.findByText("这台设备还没有开启通知。");
    await userEvent.click(
      screen.getByRole("button", { name: "开启这台设备的通知" }),
    );

    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(events[0]).toBe("permission");
    expect(events.indexOf("permission")).toBeLessThan(
      events.indexOf("register"),
    );
    expect(events.indexOf("register")).toBeLessThan(
      events.indexOf("subscribe"),
    );
    expect(events.indexOf("subscribe")).toBeLessThan(
      events.indexOf("api:/api/push/subscribe"),
    );
    expect(vi.mocked(apiSend).mock.calls[0][1]).toMatchObject({
      endpoint: subscription.endpoint,
      p256dh: "key",
      auth: "auth",
      allowTransfer: true,
    });
    expect(localStorage.getItem("cc-push-endpoint")).toBe(
      subscription.endpoint,
    );
    expect(localStorage.getItem("cc-push-device")).not.toBeNull();
  });

  it("页面打开时的自动恢复不声明跨账号接管", async () => {
    const subscription = {
      endpoint: "https://push.example.test/subscription/new",
      toJSON: () => ({ keys: { p256dh: "key", auth: "auth" } }),
      unsubscribe: vi.fn(async () => true),
    };
    const registration = {
      pushManager: { getSubscription: vi.fn(async () => subscription) },
    };
    Object.defineProperty(navigator, "serviceWorker", {
      value: { getRegistration: vi.fn(async () => registration) },
      configurable: true,
    });
    Object.defineProperty(window, "isSecureContext", {
      value: true,
      configurable: true,
    });
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", { permission: "granted" });
    localStorage.setItem(
      "cc-push-endpoint",
      "https://push.example.test/subscription/old",
    );
    vi.mocked(apiSend).mockImplementation(async (path) => {
      if (path === "/api/push/state")
        return { ok: true, state: "unknown" } as never;
      return { ok: true, device: "Edge" } as never;
    });
    render(<PushSubscriptionButton publicKey="AQIDBA" onChanged={vi.fn()} />);

    await waitFor(() =>
      expect(
        vi
          .mocked(apiSend)
          .mock.calls.some(([path]) => path === "/api/push/subscribe"),
      ).toBe(true),
    );
    const subscribe = vi
      .mocked(apiSend)
      .mock.calls.find(([path]) => path === "/api/push/subscribe");
    expect(subscribe?.[1]).toMatchObject({
      endpoint: subscription.endpoint,
      previousEndpoint: "https://push.example.test/subscription/old",
      allowTransfer: false,
    });
  });
});
