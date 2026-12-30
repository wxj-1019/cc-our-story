import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AtmosphereMemberData } from "@/lib/api-types";
import { MemberForm } from "./member-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const push = vi.fn();

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 201,
    body: { ok: true, id: "new-id" },
  },
) {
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

const existing: AtmosphereMemberData = {
  id: "m1",
  name: "小暖",
  avatarUrl: null,
  baseUrl: "https://llm.example.com/v1",
  model: "model-x",
  hasApiKey: true,
  prompt: "温柔一点",
  enabled: true,
  allowImages: false,
  commentChance: 60,
  replyChance: 70,
  delayMinMinutes: 3,
  delayMaxMinutes: 90,
  maxOutputTokens: 1024,
  commentCount: 0,
};

beforeEach(() => {
  push.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ push } as never);
});

describe("MemberForm", () => {
  it("改已有角色：值都填好，Key 留空表示不变", async () => {
    const seen = stubBackend();
    render(<MemberForm member={existing} />);

    expect(screen.getByLabelText("名字")).toHaveValue("小暖");
    expect(screen.getByLabelText("服务地址")).toHaveValue(
      "https://llm.example.com/v1",
    );
    expect(screen.getByLabelText("模型名称")).toHaveValue("model-x");
    expect(screen.getByLabelText(/^API Key/)).toHaveValue("");

    await userEvent.click(screen.getByRole("button", { name: "保存角色" }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(
      seen.find((call) => call.path === "/api/v1/admin/atmosphere/members")
        ?.body,
    ).toMatchObject({
      id: "m1",
      name: "小暖",
      baseUrl: "https://llm.example.com/v1",
      model: "model-x",
      apiKey: "",
      prompt: "温柔一点",
      enabled: true,
    });
  });

  it("新角色没填 API Key：先拦下来，不发出请求", async () => {
    const seen = stubBackend();
    render(<MemberForm member={null} />);

    await userEvent.type(screen.getByLabelText("名字"), "小暖");
    await userEvent.type(
      screen.getByLabelText("服务地址"),
      "https://llm.example.com/v1",
    );
    await userEvent.type(screen.getByLabelText("模型名称"), "model-x");
    await userEvent.click(screen.getByRole("button", { name: "添加角色" }));

    await waitFor(() => expect(seen.length).toBe(0));
    expect(push).not.toHaveBeenCalled();
  });
});
