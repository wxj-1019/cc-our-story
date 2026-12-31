import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TarotSettingsData } from "@/lib/api-types";
import { TarotSettingsForm } from "./tarot-settings-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function settings(
  overrides: Partial<TarotSettingsData> = {},
): TarotSettingsData {
  return {
    enabled: true,
    baseUrl: "https://llm.example.com/v1",
    model: "model-x",
    hasApiKey: true,
    tone: "温柔一点",
    timeoutSeconds: 45,
    maxOutputTokens: 1024,
    source: "tarot",
    sourceModel: "model-x",
    sourceHasApiKey: true,
    isUsable: true,
    ok: true,
    ...overrides,
  };
}

function stubBackend(
  reply:
    | { status: number; body: unknown }
    | ((path: string) => { status: number; body: unknown }) = {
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
          : typeof reply === "function"
            ? reply(path)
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
  vi.mocked(toast.error).mockClear();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("TarotSettingsForm", () => {
  it("状态行：按来源说明当前用的是哪份模型配置", () => {
    const { rerender } = render(
      <TarotSettingsForm
        settings={settings({
          source: "none",
          sourceModel: "",
          isUsable: false,
        })}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "还没有可用的模型通道：填好这里的配置，或者打开「花信如期」里的模型配置。",
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "AI 解读暂时不会生成。",
    );

    rerender(
      <TarotSettingsForm
        settings={settings({ source: "tarot", sourceModel: "tarot-model" })}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "当前用的是塔罗自己的配置（模型：tarot-model）。",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent(
      "AI 解读暂时不会生成。",
    );

    rerender(
      <TarotSettingsForm
        settings={settings({ source: "cycles", sourceModel: "cycle-model" })}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "当前沿用「花信如期」的模型配置（模型：cycle-model）。",
    );
  });

  it("状态行：isUsable 为 false 时提醒暂时不会生成 AI 解读", () => {
    render(
      <TarotSettingsForm
        settings={settings({ source: "tarot", isUsable: false })}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "当前用的是塔罗自己的配置（模型：model-x）。AI 解读暂时不会生成。",
    );
  });

  it("密钥框是空的：按是否已保存给占位提示，密钥本身不回显", () => {
    const { rerender } = render(
      <TarotSettingsForm settings={settings({ hasApiKey: true })} />,
    );

    const apiKey = screen.getByLabelText(/^API Key/);
    expect(apiKey).toHaveValue("");
    expect(apiKey).toHaveAttribute("type", "password");
    expect(apiKey).toHaveAttribute("placeholder", "已保存，留空则不修改");
    expect(screen.getByLabelText("模型名称")).toHaveValue("model-x");
    expect(screen.getByLabelText("语气偏好")).toHaveValue("温柔一点");

    rerender(<TarotSettingsForm settings={settings({ hasApiKey: false })} />);
    expect(screen.getByLabelText(/^API Key/)).toHaveAttribute(
      "placeholder",
      "留空则沿用花信小结的配置",
    );
  });

  it("保存：数字按数字交出去，密钥按输入的字符串交出去，不带补写间隔", async () => {
    const seen = stubBackend();
    render(<TarotSettingsForm settings={settings()} />);

    await userEvent.click(screen.getByLabelText(/^启用 AI 解读/));
    await userEvent.type(screen.getByLabelText(/^API Key/), "new-secret");
    await userEvent.click(screen.getByRole("button", { name: "保存设置" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const body = seen.find((call) => call.path === "/api/v1/admin/tarot")?.body;
    expect(body).toMatchObject({
      enabled: false,
      baseUrl: "https://llm.example.com/v1",
      model: "model-x",
      apiKey: "new-secret",
      tone: "温柔一点",
      timeoutSeconds: 45,
      maxOutputTokens: 1024,
    });
    expect(body).not.toHaveProperty("refreshHours");
    expect(toast.success).toHaveBeenCalledWith("塔罗占卜设置已经保存。");
    expect(screen.getByLabelText(/^API Key/)).toHaveValue("");
  });

  it("保存：密钥留空时交空字符串，表示不修改已保存的密钥", async () => {
    const seen = stubBackend();
    render(<TarotSettingsForm settings={settings({ hasApiKey: true })} />);

    await userEvent.click(screen.getByRole("button", { name: "保存设置" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(
      seen.find((call) => call.path === "/api/v1/admin/tarot")?.body,
    ).toMatchObject({
      enabled: true,
      apiKey: "",
      timeoutSeconds: 45,
      maxOutputTokens: 1024,
    });
  });

  it("后端按字段拒绝：错误放到那一栏旁边，顶部提示放在 role=alert", async () => {
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: {
          baseUrl: "服务地址必须是 http(s) 地址",
          timeoutSeconds: "调用超时必须在 5 到 300 秒之间",
        },
      },
    });
    render(<TarotSettingsForm settings={settings()} />);

    await userEvent.click(screen.getByRole("button", { name: "保存设置" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "还有几项没填好。",
    );
    expect(
      screen.getByLabelText(/^服务地址/).closest("label"),
    ).toHaveTextContent("服务地址必须是 http(s) 地址");
    expect(
      screen.getByLabelText(/^超时（秒）/).closest("label"),
    ).toHaveTextContent("调用超时必须在 5 到 300 秒之间");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("没有可用模型通道时，试写按钮不可点并说明原因", () => {
    render(
      <TarotSettingsForm
        settings={settings({ isUsable: false, source: "none" })}
      />,
    );

    const button = screen.getByRole("button", { name: "试写一次" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", expect.stringMatching(/模型通道/));
  });

  it("试写一次成功：POST 到试写接口，展示模型写的示例解读", async () => {
    const seen = stubBackend((path) =>
      path === "/api/v1/admin/tarot/probe"
        ? {
            status: 200,
            body: {
              ok: true,
              success: true,
              message: "模型通道连接正常。",
              text: "愚者正位：带着好奇心迈出新的一步。",
            },
          }
        : { status: 200, body: { ok: true } },
    );
    render(<TarotSettingsForm settings={settings()} />);

    const button = screen.getByRole("button", { name: "试写一次" });
    expect(button).toBeEnabled();
    await userEvent.click(button);

    expect(
      await screen.findByText("愚者正位：带着好奇心迈出新的一步。"),
    ).toBeInTheDocument();
    expect(screen.getByText("模型写的示例解读")).toBeInTheDocument();
    expect(
      seen.some(
        (call) =>
          call.path === "/api/v1/admin/tarot/probe" &&
          Object.keys(call.body).length === 0,
      ),
    ).toBe(true);
    expect(seen.some((call) => call.path === "/api/v1/admin/tarot")).toBe(
      false,
    );
  });

  it("试写一次失败：把通道给的原因放进 role=alert", async () => {
    stubBackend({
      status: 200,
      body: {
        ok: true,
        success: false,
        message: "模型通道暂时连不上，请稍后再试。",
        text: "",
      },
    });
    render(<TarotSettingsForm settings={settings()} />);

    await userEvent.click(screen.getByRole("button", { name: "试写一次" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "模型通道暂时连不上，请稍后再试。",
    );
  });
});
