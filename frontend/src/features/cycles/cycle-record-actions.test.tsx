import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CycleCurrentData } from "@/lib/api-types";
import { CycleRecordActions } from "./cycle-record-actions";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function current(overrides: Partial<CycleCurrentData> = {}): CycleCurrentData {
  return {
    isActive: false,
    activeRecordId: null,
    startedOn: null,
    activeDay: 0,
    expectedEnd: null,
    daysUntilExpectedStart: null,
    isLate: false,
    phaseName: "卵泡期",
    dayOfCycle: 12,
    cycleLength: 28,
    headline: "等待下一次花信",
    detail: "",
    progress: 0.4,
    summary: null,
    summaryFromModel: false,
    ...overrides,
  };
}

function stubBackend(
  respond: (
    path: string,
    body: Record<string, unknown>,
  ) => { status: number; body: unknown },
) {
  const seen: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const body = init.body ? JSON.parse(String(init.body)) : {};
      seen.push({ path, body });
      const answer =
        path === "/api/v1/me"
          ? { status: 200, body: { ok: true, csrfToken: "token-1" } }
          : respond(path, body);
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

describe("CycleRecordActions", () => {
  it("今天开始：带上幂等键，成功后重新取这一页", async () => {
    const seen = stubBackend(() => ({
      status: 200,
      body: { status: "saved", message: "开始日期已记下。", recordId: 5 },
    }));
    render(<CycleRecordActions current={current()} />);

    await userEvent.click(screen.getByRole("button", { name: "今天开始" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const start = seen.find((call) => call.path === "/api/v1/cycles/start");
    expect(start?.body.confirmSuspicious).toBe(false);
    expect(String(start?.body.requestKey)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("后端说需要确认：先弹确认框，确认后用同一个幂等键再提交一次", async () => {
    const keys: string[] = [];
    const seen = stubBackend((path, body) => {
      if (path !== "/api/v1/cycles/start")
        return { status: 200, body: { ok: true } };
      keys.push(String(body.requestKey));
      return body.confirmSuspicious
        ? {
            status: 200,
            body: { status: "saved", message: "开始日期已记下。", recordId: 6 },
          }
        : {
            status: 409,
            body: {
              status: "requiresConfirmation",
              message: "所填日期与已有记录重叠，可能是双方重复登记。",
            },
          };
    });
    render(<CycleRecordActions current={current()} />);

    await userEvent.click(screen.getByRole("button", { name: "今天开始" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("所填日期与已有记录重叠");
    expect(refresh).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "确认并保存" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    // 两次提交用的是同一个幂等键，第二次带着确认标记
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(
      seen
        .filter((call) => call.path === "/api/v1/cycles/start")
        .map((call) => call.body.confirmSuspicious),
    ).toEqual([false, true]);
  });

  it("正在经期时是「今天结束」；没有进行中的记录时把后端的话说出来", async () => {
    stubBackend((path) =>
      path === "/api/v1/cycles/end"
        ? {
            status: 409,
            body: { status: "conflict", message: "当前没有正在进行的记录。" },
          }
        : { status: 200, body: { ok: true } },
    );
    render(
      <CycleRecordActions
        current={current({ isActive: true, activeRecordId: 3, activeDay: 2 })}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "今天结束" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("当前没有正在进行的记录。"),
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("补记一次：开始日期必填，日期和备注一起交出去", async () => {
    const seen = stubBackend(() => ({
      status: 200,
      body: { status: "saved", message: "完整记录已保存。", recordId: 7 },
    }));
    render(<CycleRecordActions current={current()} />);

    await userEvent.click(screen.getByRole("button", { name: "补记一次" }));
    // 没填开始日期：先拦下
    await userEvent.click(screen.getByRole("button", { name: "保存这次记录" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "请填写开始日期。",
    );
    expect(
      seen.filter((call) => call.path === "/api/v1/cycles/records"),
    ).toHaveLength(0);

    await userEvent.type(screen.getByLabelText("开始日期"), "2026-11-25");
    await userEvent.type(
      screen.getByLabelText("结束日期（可留空）"),
      "2026-11-29",
    );
    await userEvent.type(screen.getByLabelText("备注"), "这次有点累");
    await userEvent.click(screen.getByRole("button", { name: "保存这次记录" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(
      seen.find((call) => call.path === "/api/v1/cycles/records")?.body,
    ).toMatchObject({
      startDate: "2026-11-25",
      endDate: "2026-11-29",
      note: "这次有点累",
      confirmSuspicious: false,
    });
  });
});
