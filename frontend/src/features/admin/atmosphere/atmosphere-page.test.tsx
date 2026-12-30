import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AtmospherePage } from "@/lib/api-types";
import { AtmospherePageView } from "./atmosphere-page";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function data(overrides: Partial<AtmospherePage> = {}): AtmospherePage {
  return {
    settings: {
      enabled: true,
      includeProtected: false,
      maxCommentsPerMoment: 6,
      quietMinutes: 30,
      recentDays: 3,
      sweepMinutes: 20,
      timeoutSeconds: 60,
      maxImages: 3,
    },
    members: [
      {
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
        commentCount: 4,
      },
    ],
    orphanCount: 2,
    topics: [{ id: 3, title: "海边的下午" }],
    ok: true,
    ...overrides,
  };
}

describe("AtmospherePageView", () => {
  it("公用规矩和角色卡片：有没有 API Key、留过几条、人设和话题都在", () => {
    render(<AtmospherePageView data={data()} />);

    expect(screen.getByLabelText("一条记录最多留几条")).toHaveValue(6);
    expect(screen.getByLabelText("两条留言至少隔几分钟")).toHaveValue(30);
    expect(screen.getByLabelText("回看多少天")).toHaveValue(3);
    expect(screen.getByLabelText("巡检间隔（分钟）")).toHaveValue(20);
    expect(screen.getByLabelText("调用超时（秒）")).toHaveValue(60);
    expect(screen.getByLabelText("一次最多发几张图")).toHaveValue(3);

    expect(screen.getByText("小暖")).toBeInTheDocument();
    expect(screen.getByText(/已存 API Key/)).toBeInTheDocument();
    expect(screen.getByText(/留过 4 条/)).toBeInTheDocument();
    expect(screen.getByText(/另有 2 条已删角色留下的留言/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "编辑" })).toHaveAttribute(
      "href",
      "/admin/atmosphere/edit?id=m1",
    );
    expect(
      screen.getByRole("button", { name: "试写一次" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "复制" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除" })).toBeInTheDocument();
    expect(screen.getByLabelText("话题")).toBeInTheDocument();
  });

  it("没有角色时给一句空状态", () => {
    render(<AtmospherePageView data={data({ members: [] })} />);
    expect(
      screen.getByText(/还没有角色。点「添加角色」起第一个/),
    ).toBeInTheDocument();
  });
});
