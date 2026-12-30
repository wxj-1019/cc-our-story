import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceList } from "./device-list";
import type { PushDeviceData } from "@/lib/api-types";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const device: PushDeviceData = {
  id: 7,
  name: "书桌上的 Edge",
  createdAt: "2026-12-01T10:00:00",
  lastPushedAt: null,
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
          : path === "/api/push/test"
            ? { ok: true, message: "测试通知已送达。" }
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

describe("推送设备", () => {
  it("测试只发给选中的设备，移除走删除接口", async () => {
    const seen = stubBackend();
    render(<DeviceList devices={[device]} />);
    const row = screen.getByRole("listitem");

    await userEvent.click(
      within(row).getByRole("button", { name: "发一条测试" }),
    );
    await waitFor(() =>
      expect(seen.some((call) => call.path === "/api/push/test")).toBe(true),
    );
    expect(seen.find((call) => call.path === "/api/push/test")?.body).toEqual({
      deviceId: 7,
    });

    await userEvent.click(
      within(row).getByRole("button", { name: "移除这台设备" }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "移除" }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(
      seen.some(
        (call) => call.path === "/api/v1/admin/notifications/devices/7/delete",
      ),
    ).toBe(true);
  });
});
