import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CycleDayEditor } from "./cycle-day-editor";
import { makeOptions } from "./cycle-fixtures";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 200,
    body: { status: "saved", message: "新增了一条补充记录。", recordId: 1 },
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

const onSaved = vi.fn();
const onCancel = vi.fn();
const options = makeOptions();

function renderEditor() {
  return render(
    <CycleDayEditor
      date="2026-12-25"
      options={options}
      onSaved={onSaved}
      onCancel={onCancel}
    />,
  );
}

/** 某一块的「填写」开关。 */
function toggle(module: "经期记录" | "日常记录" | "亲密记录") {
  const section = screen
    .getByRole("heading", { name: module })
    .closest("section");
  if (!section) throw new Error(`找不到 ${module} 那一块`);
  return within(section as HTMLElement).getByRole("checkbox");
}

const submissions = (seen: { path: string; body: Record<string, unknown> }[]) =>
  seen.filter((call) => call.path === "/api/v1/cycles/days");

beforeEach(() => {
  onSaved.mockReset();
  onCancel.mockReset();
  vi.mocked(toast.success).mockClear();
});

describe("CycleDayEditor", () => {
  it("三块都不填就提交：先拦下来，不发请求", async () => {
    const seen = stubBackend();
    renderEditor();

    await userEvent.click(screen.getByRole("button", { name: "添加记录" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "至少填写一项状态",
    );
    expect(submissions(seen)).toHaveLength(0);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("只填日常：其余字段都按没填交出去", async () => {
    const seen = stubBackend();
    renderEditor();

    await userEvent.click(toggle("日常记录"));
    await userEvent.selectOptions(screen.getByLabelText("心情"), "2");
    await userEvent.type(
      screen.getByLabelText("想记录的话"),
      "下午休息后舒服了一些",
    );
    await userEvent.click(screen.getByRole("button", { name: "添加记录" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(submissions(seen)[0]?.body).toEqual({
      date: "2026-12-25",
      flow: 0,
      mood: 2,
      pain: 0,
      symptoms: [],
      note: "下午休息后舒服了一些",
      isIntimate: false,
      intimacyCount: 1,
      intimacyProtection: 0,
      intimacyOutcome: 0,
    });
    expect(toast.success).toHaveBeenCalledWith(
      "12 月 25 日新增了一条补充记录。",
    );
  });

  it("主要身体状况和其他身体状况互斥", async () => {
    renderEditor();
    await userEvent.click(toggle("经期记录"));

    const primary = screen.getByLabelText("主要身体状况");
    // 先勾其他：主要那项还是「未选择」，选择框可用
    await userEvent.click(screen.getByRole("checkbox", { name: "腰酸" }));
    expect(primary).toHaveValue("0");
    expect(primary).toBeEnabled();

    // 再选主要：其他那组被清空并禁用
    await userEvent.selectOptions(primary, "1");
    expect(screen.getByRole("checkbox", { name: "腰酸" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "腰酸" })).toBeDisabled();

    // 主要改回未选择：其他那组又能勾了；勾上以后主要那项又被清空
    await userEvent.selectOptions(primary, "0");
    const other = screen.getByRole("checkbox", { name: "腰酸" });
    await userEvent.click(other);
    expect(primary).toHaveValue("0");
    expect(other).toBeChecked();
  });

  it("只填经期：日常和亲密都按没填，主要症状放进 symptoms", async () => {
    const seen = stubBackend();
    renderEditor();
    await userEvent.click(toggle("经期记录"));
    await userEvent.selectOptions(screen.getByLabelText("经量"), "3");
    await userEvent.selectOptions(screen.getByLabelText("不适程度"), "2");
    await userEvent.selectOptions(screen.getByLabelText("主要身体状况"), "1");
    await userEvent.click(screen.getByRole("button", { name: "添加记录" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(submissions(seen)[0]?.body).toMatchObject({
      flow: 3,
      pain: 2,
      symptoms: [1],
      mood: 0,
      note: "",
      isIntimate: false,
    });
  });

  it("后端拒绝：原话显示出来，表单留着", async () => {
    stubBackend({
      status: 422,
      body: { ok: false, message: "至少填写一项状态" },
    });
    renderEditor();
    await userEvent.click(toggle("日常记录"));
    await userEvent.selectOptions(screen.getByLabelText("心情"), "2");
    await userEvent.click(screen.getByRole("button", { name: "添加记录" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "至少填写一项状态",
    );
    expect(onSaved).not.toHaveBeenCalled();
  });
});
