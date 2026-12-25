import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CycleSettingsData } from "@/lib/api-types";
import { CycleSettingsForm } from "./cycle-settings-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function settings(
  overrides: Partial<CycleSettingsData> = {},
): CycleSettingsData {
  return {
    enabled: false,
    baseUrl: "https://llm.example.com/v1",
    model: "model-x",
    hasApiKey: true,
    tone: "温柔一点",
    timeoutSeconds: 45,
    maxOutputTokens: 1024,
    refreshHours: 12,
    isUsable: true,
    usesModel: true,
    ...overrides,
  };
}

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 200,
    body: { ok: true },
  },
) {
  const seen: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({ path, body: init.body ? JSON.parse(String(init.body)) : {} });
      const answer =
        path === "/api/v1/me"
          ? { status: 200, body: { ok: true, csrfToken: "token-1" } }
          : reply;
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return seen;
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("CycleSettingsForm", () => {
  it("密钥框是空的：留空就是不变，页面上只写「已保存一份」", () => {
    render(<CycleSettingsForm settings={settings()} />);

    const apiKey = screen.getByLabelText(/^API Key/);
    expect(apiKey).toHaveValue("");
    expect(apiKey).toHaveAttribute("type", "password");
    expect(screen.getByText(/已保存一份；留空表示不变/)).toBeInTheDocument();
    // 已有的配置都填在表里，密钥本身不在
    expect(screen.getByLabelText("模型名称")).toHaveValue("model-x");
    expect(screen.getByLabelText("语气偏好")).toHaveValue("温柔一点");
  });

  it("保存：数字按数字交出去，密钥框清空、页面重新取", async () => {
    const seen = stubBackend();
    render(<CycleSettingsForm settings={settings()} />);

    await userEvent.type(screen.getByLabelText(/^API Key/), "new-secret");
    await userEvent.click(screen.getByRole("button", { name: "保存设置" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(
      seen.find((call) => call.path === "/api/v1/admin/cycles")?.body,
    ).toMatchObject({
      enabled: false,
      baseUrl: "https://llm.example.com/v1",
      model: "model-x",
      apiKey: "new-secret",
      tone: "温柔一点",
      timeoutSeconds: 45,
      maxOutputTokens: 1024,
      refreshHours: 12,
    });
    expect(toast.success).toHaveBeenCalledWith("花信如期设置已经保存。");
    expect(screen.getByLabelText(/^API Key/)).toHaveValue("");
  });

  it("后端按字段拒绝：错误放到那一栏旁边", async () => {
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: { timeoutSeconds: "花信小结调用超时必须在 5 到 300 秒之间" },
      },
    });
    render(<CycleSettingsForm settings={settings()} />);

    await userEvent.click(screen.getByRole("button", { name: "保存设置" }));

    expect(
      await screen.findByText("花信小结调用超时必须在 5 到 300 秒之间"),
    ).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("试写一次：显示通道的回执和小结，不写进任何保存", async () => {
    const seen = stubBackend({
      status: 200,
      body: {
        ok: true,
        message: "模型通道连接正常。",
        text: "这次记录很规律。",
      },
    });
    render(<CycleSettingsForm settings={settings()} />);

    await userEvent.click(screen.getByRole("button", { name: "试写一次小结" }));

    expect(await screen.findByText("模型通道连接正常。")).toBeInTheDocument();
    expect(screen.getByText("这次记录很规律。")).toBeInTheDocument();
    expect(
      seen.some((call) => call.path === "/api/v1/admin/cycles/probe"),
    ).toBe(true);
    expect(
      seen.some((call) => call.path === "/api/v1/admin/cycles" && call.body),
    ).toBe(false);
  });
});
