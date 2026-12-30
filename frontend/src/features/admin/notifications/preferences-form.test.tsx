import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationPreferencesForm } from "./preferences-form";
import type { NotificationPreferencesData } from "@/lib/api-types";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./push-subscription-button", () => ({
  PushSubscriptionButton: () => null,
}));

const preferences: NotificationPreferencesData = {
  enabled: true,
  webPushEnabled: true,
  emailEnabled: true,
  moments: true,
  anniversaries: true,
  shop: true,
  missYou: true,
  comments: true,
  affinity: true,
  cycle: true,
  hasEmailAddress: true,
  remindAt: "21:00",
};
const refresh = vi.fn();

function stubBackend() {
  const seen: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({
        path,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      const answer =
        path === "/api/v1/me"
          ? { ok: true, csrfToken: "token-1" }
          : path.endsWith("/test-email")
            ? { ok: true, sent: true, message: "测试邮件已发送。" }
            : { ok: true };
      return new Response(JSON.stringify(answer), { status: 200 });
    }),
  );
  return seen;
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

function deferredBackend() {
  const seen: string[] = [];
  let release!: () => void;
  const gate = new Promise<Response>((resolve) => {
    release = () => resolve(new Response(JSON.stringify({ ok: true })));
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === "/api/v1/me") {
        return new Response(JSON.stringify({ ok: true, csrfToken: "token-1" }));
      }
      if (path === "/api/v1/admin/notifications") {
        seen.push(path);
        return gate;
      }
      seen.push(path);
      return new Response(
        JSON.stringify({ ok: true, sent: true, message: "测试邮件已发送。" }),
      );
    }),
  );
  return { seen, release };
}

describe("通知偏好", () => {
  it("发测试邮件之前先保存表单里的偏好", async () => {
    const seen = stubBackend();
    render(
      <NotificationPreferencesForm
        preferences={preferences}
        emailConfigured
        publicKey="public-key"
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "发一封测试邮件" }),
    );

    await waitFor(() =>
      expect(seen.some((call) => call.path.endsWith("/test-email"))).toBe(true),
    );
    const paths = seen
      .map((call) => call.path)
      .filter((path) => path !== "/api/v1/me");
    expect(paths).toEqual([
      "/api/v1/admin/notifications",
      "/api/v1/admin/notifications/test-email",
    ]);
    expect(screen.getByLabelText(/^接收通知的邮箱/)).toHaveValue("");
    expect(
      seen.find((call) => call.path === "/api/v1/admin/notifications")?.body,
    ).toMatchObject({
      emailAddress: "",
      remindAt: "21:00",
    });
    expect(
      seen.find((call) => call.path.endsWith("/test-email"))?.body,
    ).toEqual({ address: "" });
  });

  it("只有新输入邮箱时才把新地址交给服务器", async () => {
    const seen = stubBackend();
    render(
      <NotificationPreferencesForm
        preferences={preferences}
        emailConfigured
        publicKey="public-key"
      />,
    );

    await userEvent.type(
      screen.getByLabelText(/^接收通知的邮箱/),
      "new@example.com",
    );
    await userEvent.click(screen.getByRole("button", { name: "保存通知偏好" }));

    await waitFor(() =>
      expect(
        seen.some((call) => call.path === "/api/v1/admin/notifications"),
      ).toBe(true),
    );
    expect(
      seen.find((call) => call.path === "/api/v1/admin/notifications")?.body,
    ).toMatchObject({ emailAddress: "new@example.com" });
    expect(screen.getByLabelText(/^接收通知的邮箱/)).toHaveValue(
      "new@example.com",
    );
  });

  it("保存进行中不能同时发测试邮件", async () => {
    const { seen, release } = deferredBackend();
    render(
      <NotificationPreferencesForm
        preferences={preferences}
        emailConfigured
        publicKey="public-key"
      />,
    );

    const testEmail = screen.getByRole("button", { name: "发一封测试邮件" });
    await userEvent.click(screen.getByRole("button", { name: "保存通知偏好" }));
    expect(testEmail).toBeDisabled();
    await userEvent.click(testEmail);
    expect(seen.some((path) => path.endsWith("/test-email"))).toBe(false);
    release();
    await waitFor(() => expect(seen).toContain("/api/v1/admin/notifications"));
  });

  it("发送测试邮件进行中不能重复保存", async () => {
    const { seen, release } = deferredBackend();
    render(
      <NotificationPreferencesForm
        preferences={preferences}
        emailConfigured
        publicKey="public-key"
      />,
    );

    const testEmail = screen.getByRole("button", { name: "发一封测试邮件" });
    const saveButton = screen.getByRole("button", { name: "保存通知偏好" });
    await userEvent.click(testEmail);
    expect(saveButton).toBeDisabled();
    await userEvent.click(saveButton);
    expect(
      seen.filter((path) => path === "/api/v1/admin/notifications"),
    ).toHaveLength(1);
    release();
    await waitFor(() =>
      expect(seen.some((path) => path.endsWith("/test-email"))).toBe(true),
    );
  });
});
