import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnniversaryEditData } from "@/lib/api-types";
import { AnniversaryForm } from "./anniversary-form";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const push = vi.fn();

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
      const answer = path.includes("lunar-months")
        ? {
            status: 200,
            body: {
              months: [
                { value: "7", label: "七月", days: 29 },
                { value: "8", label: "八月", days: 30 },
              ],
            },
          }
        : path === "/api/v1/me"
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

const item: AnniversaryEditData = {
  id: 3,
  title: "第一次一起旅行",
  note: "两张站票",
  coverUrl: "/uploads/demo/dawn.jpg",
  kind: "travel",
  calendarType: "solar",
  anniversaryDate: "2022-10-03",
  lunarYear: null,
  lunarMonthKey: null,
  lunarDay: null,
  repeatYearly: true,
  isPrivate: false,
  ok: true,
};

beforeEach(() => {
  push.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ push } as never);
});

describe("AnniversaryForm", () => {
  it("编辑时按原来的填好，保存后回列表", async () => {
    const seen = stubBackend({ status: 200, body: { ok: true, id: 3 } });
    render(<AnniversaryForm item={item} />);

    expect(screen.getByLabelText(/^名称/)).toHaveValue("第一次一起旅行");
    expect(screen.getByLabelText("日期")).toHaveValue("2022-10-03");
    expect(screen.getByLabelText("这一天的故事")).toHaveValue("两张站票");

    await userEvent.click(screen.getByRole("button", { name: "保存这个日子" }));

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/admin/anniversaries"),
    );
    expect(
      seen.find((call) => call.path === "/api/v1/admin/anniversaries")?.body,
    ).toMatchObject({
      id: 3,
      title: "第一次一起旅行",
      calendarType: "solar",
      anniversaryDate: "2022-10-03",
      kind: "travel",
      repeatYearly: true,
      isPrivate: false,
    });
  });

  it("农历：年份和月份天数由接口给，日号按农历日交出去", async () => {
    const seen = stubBackend();
    render(<AnniversaryForm item={null} />);

    await userEvent.click(screen.getByRole("radio", { name: "农历" }));
    await userEvent.type(screen.getByLabelText("农历年份"), "2020");
    await waitFor(() =>
      expect(
        screen.getByLabelText("农历月份").querySelectorAll("option").length,
      ).toBeGreaterThan(1),
    );
    await userEvent.selectOptions(screen.getByLabelText("农历月份"), "7");
    await userEvent.selectOptions(screen.getByLabelText("农历日"), "7");
    await userEvent.type(screen.getByLabelText(/^名称/), "七夕");
    await userEvent.click(screen.getByRole("button", { name: "创建这个日子" }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(
      seen.find((call) => call.path === "/api/v1/admin/anniversaries")?.body,
    ).toMatchObject({
      calendarType: "lunar",
      lunarYear: 2020,
      lunarMonthKey: "7",
      lunarDay: 7,
    });
  });

  it("编辑已有农历日子：进入页面就预加载全年月份", async () => {
    const seen = stubBackend();
    render(
      <AnniversaryForm
        item={{
          ...item,
          calendarType: "lunar",
          lunarYear: 2020,
          lunarMonthKey: "7",
          lunarDay: 7,
        }}
      />,
    );

    await waitFor(() =>
      expect(
        screen.getByLabelText("农历月份").querySelectorAll("option").length,
      ).toBe(2),
    );
    expect(screen.getByLabelText("农历月份")).toHaveValue("7");
    expect(
      seen.some((call) => call.path.includes("/lunar-months?year=2020")),
    ).toBe(true);
  });

  it("后端按字段拒绝：错误放到那一栏旁边，内容不丢", async () => {
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: { title: "名称不能为空" },
      },
    });
    render(<AnniversaryForm item={item} />);

    await userEvent.click(screen.getByRole("button", { name: "保存这个日子" }));

    expect(await screen.findByText("名称不能为空")).toBeInTheDocument();
    expect(screen.getByLabelText(/^名称/)).toHaveValue("第一次一起旅行");
    expect(push).not.toHaveBeenCalled();
  });
});
