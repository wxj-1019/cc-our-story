import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AffinityQuestionForm } from "./affinity-question-form";
import { splitOptions } from "./affinity-question-schema";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const push = vi.fn();
const categories = ["日常", "爱情", "回忆"];

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 201,
    body: { ok: true, id: 9 },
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

const creations = (seen: { path: string; body: unknown }[]) =>
  seen.filter((call) => call.path === "/api/v1/admin/affinity/questions");

beforeEach(() => {
  push.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ push } as never);
});

describe("splitOptions", () => {
  it("一行一个，去空白行、去重", () => {
    expect(
      splitOptions("在家做饭\n\n出门走走 \n在家做饭\n  \n看一场电影"),
    ).toEqual(["在家做饭", "出门走走", "看一场电影"]);
  });
});

describe("AffinityQuestionForm", () => {
  it("选项不够两行：先拦下来，不发出创建请求", async () => {
    const seen = stubBackend();
    render(<AffinityQuestionForm categories={categories} />);

    await userEvent.type(screen.getByLabelText("题目"), "周末更想做什么？");
    await userEvent.type(screen.getByLabelText("选项（每行一个）"), "只有一项");
    await userEvent.click(screen.getByRole("button", { name: "创建并封存" }));

    expect(
      await screen.findByText(
        "单选题和多选题请填写 2 到 8 个不重复选项，每行一个",
      ),
    ).toBeInTheDocument();
    expect(creations(seen)).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("正常创建：题干、分类、题型和拆好的选项，成功后回题库", async () => {
    const seen = stubBackend();
    render(<AffinityQuestionForm categories={categories} />);

    await userEvent.type(screen.getByLabelText("题目"), "周末更想做什么？");
    await userEvent.selectOptions(screen.getByLabelText("分类"), "回忆");
    await userEvent.click(screen.getByRole("radio", { name: /多选题/ }));
    await userEvent.type(
      screen.getByLabelText("选项（每行一个）"),
      "在家做饭{enter}出门走走{enter}在家做饭{enter}看一场电影",
    );
    await userEvent.click(screen.getByRole("button", { name: "创建并封存" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/affinity"));
    expect(creations(seen)[0]?.body).toEqual({
      text: "周末更想做什么？",
      category: "回忆",
      type: "multipleChoice",
      options: ["在家做饭", "出门走走", "看一场电影"],
    });
    expect(toast.success).toHaveBeenCalledWith("题目已创建并经封存");
  });

  it("开放题：选项框禁用，交出去的是空数组", async () => {
    const seen = stubBackend();
    render(<AffinityQuestionForm categories={categories} />);

    await userEvent.click(screen.getByRole("radio", { name: /开放题/ }));
    expect(screen.getByLabelText("选项（每行一个）")).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText("题目"),
      "最近有什么想对我说的话？",
    );
    await userEvent.click(screen.getByRole("button", { name: "创建并封存" }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(creations(seen)[0]?.body).toMatchObject({
      type: "openEnded",
      options: [],
    });
  });

  it("后端按字段拒绝：错误放到那一栏旁边，填的东西不丢", async () => {
    const seen = stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: { options: "每个选项不能超过 120 字。" },
      },
    });
    render(<AffinityQuestionForm categories={categories} />);

    await userEvent.type(screen.getByLabelText("题目"), "周末更想做什么？");
    await userEvent.type(
      screen.getByLabelText("选项（每行一个）"),
      "在家做饭{enter}出门走走",
    );
    await userEvent.click(screen.getByRole("button", { name: "创建并封存" }));

    expect(
      await screen.findByText("每个选项不能超过 120 字。"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("题目")).toHaveValue("周末更想做什么？");
    expect(push).not.toHaveBeenCalled();
    expect(creations(seen)).toHaveLength(1);
  });

  it("后端只回一句总提示时：显示那一句，表单还在这一页", async () => {
    stubBackend({
      status: 422,
      body: { ok: false, message: "题干、分类或选项不符合要求。" },
    });
    render(<AffinityQuestionForm categories={categories} />);

    await userEvent.type(screen.getByLabelText("题目"), "周末更想做什么？");
    await userEvent.type(
      screen.getByLabelText("选项（每行一个）"),
      "在家做饭{enter}出门走走",
    );
    await userEvent.click(screen.getByRole("button", { name: "创建并封存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "题干、分类或选项不符合要求。",
    );
    expect(push).not.toHaveBeenCalled();
  });
});
