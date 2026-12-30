"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";

const ENDPOINT_KEY = "cc-push-endpoint";
const DEVICE_KEY = "cc-push-device";
const SLOW_MESSAGE = "这台设备的通知状态暂时没能读完，按钮仍可以再试一次。";

type PushState = { ok: boolean; state: "mine" | "other" | "unknown" };
type SubscribeResult = { ok: boolean; device?: string };

/** VAPID 公钥在 JSON 里是 base64url，PushManager 要字节数组。 */
export function applicationServerKey(value: string): Uint8Array {
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (value.length % 4)) % 4);
  const raw = window.atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // 隐私模式下本地存储可能不可用；这次订阅仍然能完成。
  }
}

function deviceKey(): string {
  const existing = storageGet(DEVICE_KEY);
  if (existing) return existing;
  const created = (
    crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`
  ).replace(/-/g, "");
  storageSet(DEVICE_KEY, created);
  return created;
}

async function within<T>(
  promise: Promise<T>,
  milliseconds: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(SLOW_MESSAGE)), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration ? registration.pushManager.getSubscription() : null;
}

/** 当前浏览器的订阅开关。权限请求必须直接由点击触发，不能先等网络。 */
export function PushSubscriptionButton({
  publicKey,
  onChanged,
}: {
  publicKey: string;
  onChanged: () => void;
}) {
  const [enabled, setEnabled] = useState(() =>
    Boolean(storageGet(ENDPOINT_KEY)),
  );
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("正在确认这台设备的通知状态…");
  const subscription = useRef<PushSubscription | null>(null);

  useEffect(() => {
    let live = true;
    const apple =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      queueMicrotask(() => {
        if (!live) return;
        setSupported(false);
        setNote(
          apple && !standalone
            ? "请先在 Safari 里「分享 → 添加到主屏幕」，再从主屏幕打开本站，才能开启通知。"
            : "这个浏览器不支持网页通知；通知偏好和其他设备的管理仍可使用。",
        );
      });
      return;
    }
    if (!window.isSecureContext) {
      queueMicrotask(() => {
        if (!live) return;
        setSupported(false);
        setNote("浏览器推送只在 HTTPS 或 localhost 下可用。");
      });
      return;
    }
    if (apple && !standalone) {
      queueMicrotask(() => {
        if (!live) return;
        setSupported(false);
        setNote(
          "iPhone 和 iPad 需要先把本站添加到主屏幕，再从主屏幕图标打开。",
        );
      });
      return;
    }

    void (async () => {
      try {
        if (Notification.permission === "denied") {
          setEnabled(false);
          setNote("通知权限已被拒绝，请在浏览器的站点设置里改为「允许」。");
          return;
        }
        const existing = await within(currentSubscription(), 6000);
        subscription.current = existing;
        if (!existing) {
          setEnabled(false);
          storageSet(ENDPOINT_KEY, null);
          setNote("这台设备还没有开启通知。");
          return;
        }

        const remembered = storageGet(ENDPOINT_KEY);
        storageSet(ENDPOINT_KEY, existing.endpoint);
        const owned = await apiSend<PushState>("/api/push/state", {
          endpoint: existing.endpoint,
        });
        if (!live) return;
        if (owned.state === "mine") {
          setEnabled(true);
          setNote("这台设备已经开启通知。");
        } else if (owned.state === "other") {
          setEnabled(false);
          setNote(
            "这份浏览器订阅登记在另一个账号下；点开启可明确切换到当前账号。",
          );
        } else {
          // 浏览器还留着、服务端却查无此条的订阅可以安全补登记；别人的订阅不悄悄抢过来。
          await claim(existing, false, remembered);
          if (live) setNote("已把历史订阅重新登记到当前账号。");
        }
      } catch (cause) {
        if (!live) return;
        setNote(
          cause instanceof Error && cause.message === SLOW_MESSAGE
            ? SLOW_MESSAGE
            : "通知状态暂时无法核实，可以点开关重试。",
        );
      }
    })();

    return () => {
      live = false;
    };
    // 只在进入页面时核实一次；保存偏好导致的 RSC 刷新不该重新申请权限或订阅。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function claim(
    existing: PushSubscription,
    allowTransfer = false,
    previousEndpoint?: string | null,
  ) {
    const json = existing.toJSON();
    if (!json.keys?.p256dh || !json.keys.auth)
      throw new Error("订阅凭证不完整，请重新开启。");
    const previous =
      previousEndpoint === undefined
        ? storageGet(ENDPOINT_KEY)
        : previousEndpoint;
    const result = await apiSend<SubscribeResult>("/api/push/subscribe", {
      endpoint: existing.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      deviceKey: deviceKey(),
      previousEndpoint:
        previous && previous !== existing.endpoint ? previous : null,
      // 自动恢复只能认回自己的记录；跨账号接管只在明确点击「开启」时为 true。
      allowTransfer,
    });
    subscription.current = existing;
    storageSet(ENDPOINT_KEY, existing.endpoint);
    setEnabled(true);
    onChanged();
    return result;
  }

  async function enable() {
    // 这一行必须紧跟点击调用栈：先等接口或 Service Worker，浏览器可能把权限弹窗当成自动弹窗。
    const permissionRequest = Notification.requestPermission();
    setBusy(true);
    try {
      const permission = await permissionRequest;
      if (permission !== "granted") {
        setEnabled(false);
        setNote(
          permission === "denied"
            ? "通知权限已被拒绝，请在浏览器站点设置里修改。"
            : "还没有允许通知，再点一次并选择允许。",
        );
        return;
      }
      if (!publicKey) {
        setNote("站点还没有配好推送密钥，暂时不能开启。");
        return;
      }

      setNote("正在这台设备上开启通知…");
      const registration = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      await within(navigator.serviceWorker.ready, 8000);
      const previous = await within(
        registration.pushManager.getSubscription(),
        8000,
      );
      const existing =
        previous ??
        (await within(
          registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationServerKey(
              publicKey,
            ) as BufferSource,
          }),
          8000,
        ));
      try {
        await claim(existing, true);
        setNote("通知已开启，这台设备会收到新动态。");
      } catch (cause) {
        // 新建的订阅登记失败就撤掉；已有的可能属于另一个账号，不能擅自销毁。
        if (!previous) await existing.unsubscribe().catch(() => false);
        throw cause;
      }
    } catch (cause) {
      setEnabled(false);
      setNote(
        cause instanceof ApiError
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const existing =
        subscription.current ?? (await within(currentSubscription(), 6000));
      const endpoint = existing?.endpoint ?? storageGet(ENDPOINT_KEY);
      if (endpoint) await apiSend("/api/push/unsubscribe", { endpoint });
      if (existing) await existing.unsubscribe();
      subscription.current = null;
      storageSet(ENDPOINT_KEY, null);
      setEnabled(false);
      setNote("这台设备的通知已经关闭，其他设备不受影响。");
      onChanged();
    } catch (cause) {
      setNote(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-2xl border border-border bg-surface-soft p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={!supported || busy}
          aria-pressed={enabled}
          onClick={() => void (enabled ? disable() : enable())}
          className="rounded-full"
        >
          {busy
            ? "请稍候…"
            : enabled
              ? "关闭这台设备的通知"
              : "开启这台设备的通知"}
        </Button>
        <p
          role="status"
          className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground"
        >
          {note}
        </p>
      </div>
    </div>
  );
}
