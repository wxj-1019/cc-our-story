import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AffinityToday } from "@/lib/api-types";
import { AnswerForm } from "./answer-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function today(overrides: Partial<AffinityToday> = {}): AffinityToday {
  return {
    dailyQuestionId: 12,
    day: "2026-12-25",
    loveDay: 2441,
    creatorName: "系统预置",
    question: "周末更想做什么？",
    category: "日常",
    type: "singleChoice",
    options: ["在家做饭", "出门走走"],
    rewardPoints: 5,
    myAnswer: null,
    myAnsweredAt: null,
    partnerAnswer: null,
    partnerAnsweredAt: null,
    hasSameAnswer: false,
    ...overrides,
  };
}

/** 假的后端：取令牌单独答复，答题按给定的答复。 */
function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 200,
    body: { ok: true },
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

const answers = (seen: { path: string; body: unknown }[]) =>
  seen.filter((call) => call.path === "/api/v1/affinity/answers");

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("AnswerForm", () => {
  it("单选不选就提交：先拦下来，不发出答题请求", async () => {
    const seen = stubBackend();
    render(<AnswerForm today={today()} />);

    await userEvent.click(screen.getByRole("button", { name: "提交我的答案" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("请先填写答案");
    expect(answers(seen)).toHaveLength(0);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("选一项提交：带上题号和选项序号，成功后重新取这一页", async () => {
    const seen = stubBackend();
    render(<AnswerForm today={today()} />);

    await userEvent.click(screen.getByRole("radio", { name: /出门走走/ }));
    await userEvent.click(screen.getByRole("button", { name: "提交我的答案" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(answers(seen)).toEqual([
      {
        path: "/api/v1/affinity/answers",
        body: { dailyQuestionId: 12, selectedOptionIndexes: [1], text: null },
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith(
      "答案已经提交啦，等两个人都完成后一起揭晓。",
    );
  });

  it("后端说已经答过了：原话显示出来，刚才选的那一项还在", async () => {
    stubBackend({
      status: 409,
      body: {
        ok: false,
        message: "今天已经回答过啦，每个人每天只能提交一次。",
      },
    });
    render(<AnswerForm today={today()} />);

    const option = screen.getByRole("radio", { name: /出门走走/ });
    await userEvent.click(option);
    await userEvent.click(screen.getByRole("button", { name: "提交我的答案" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "今天已经回答过啦，每个人每天只能提交一次。",
    );
    expect(option).toBeChecked();
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "提交我的答案" })).toBeEnabled();
  });

  it("多选可以选好几项，交出去按选项的顺序排", async () => {
    const seen = stubBackend();
    render(
      <AnswerForm
        today={today({
          type: "multipleChoice",
          options: ["在家做饭", "出门走走", "看一场电影"],
        })}
      />,
    );

    await userEvent.click(screen.getByRole("checkbox", { name: /看一场电影/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /在家做饭/ }));
    await userEvent.click(screen.getByRole("button", { name: "提交我的答案" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(answers(seen)[0]?.body).toEqual({
      dailyQuestionId: 12,
      selectedOptionIndexes: [0, 2],
      text: null,
    });
  });

  it("开放题：只写空白不行，写了字按原文交出去", async () => {
    const seen = stubBackend();
    render(<AnswerForm today={today({ type: "openEnded", options: [] })} />);

    await userEvent.click(screen.getByRole("button", { name: "提交我的答案" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("请先填写答案");

    await userEvent.type(
      screen.getByLabelText("写下你的回答"),
      "今天也很想你。",
    );
    await userEvent.click(screen.getByRole("button", { name: "提交我的答案" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(answers(seen)[0]?.body).toEqual({
      dailyQuestionId: 12,
      selectedOptionIndexes: [],
      text: "今天也很想你。",
    });
  });

  it("提交途中按钮禁用，不会再发第二次", async () => {
    let release: ((value: Response) => void) | undefined;
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((path: string) => {
        seen.push(path);
        if (path !== "/api/v1/me") return gate;
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, csrfToken: "token-1" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    );
    render(<AnswerForm today={today()} />);

    await userEvent.click(screen.getByRole("radio", { name: /在家做饭/ }));
    await userEvent.click(screen.getByRole("button", { name: "提交我的答案" }));
    const button = await screen.findByRole("button", { name: "正在提交…" });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(
      seen.filter((path) => path === "/api/v1/affinity/answers"),
    ).toHaveLength(1);

    release?.(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});
