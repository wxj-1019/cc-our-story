import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CycleLogPayload } from "@/lib/api-types";
import { CycleCalendar } from "./cycle-calendar";
import { makeCalendar, makeOptions } from "./cycle-fixtures";

const log: CycleLogPayload = {
  flow: 0,
  flowName: "未填",
  mood: 2,
  moodName: "平静",
  pain: 0,
  painName: "没有不适",
  symptoms: 0,
  symptomNames: [],
  note: "下午休息后舒服了一些",
  isIntimate: false,
  intimacyCount: 1,
  protectionName: "未记录",
  outcomeName: "未记录",
  recordedBy: "小予",
  recordedAt: "2026-12-25T16:44:50",
  recordedAtText: "12-25 16:44",
};

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("CycleCalendar", () => {
  it("月历 35 格，今天被选中，那一天的补充直接读得到", () => {
    const calendar = makeCalendar();
    calendar.days = calendar.days.map((day) =>
      day.isToday ? { ...day, logs: [log] } : day,
    );
    render(
      <CycleCalendar
        initialMonth={calendar}
        options={makeOptions()}
        page={1}
      />,
    );

    expect(screen.getAllByRole("button", { name: /，卵泡期/ })).toHaveLength(
      35,
    );
    const today = screen.getByRole("button", { name: /12 月 25 日，今天/ });
    expect(today).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("下午休息后舒服了一些")).toBeInTheDocument();
    expect(screen.getByText("小予 · 12-25 16:44")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "补充这一天" })).toBeEnabled();
    // 名词说明和图例按接口给的列出来
    expect(
      screen.getByRole("button", { name: "周期说明" }),
    ).toBeInTheDocument();
    for (const name of ["选择年份", "选择月份"]) {
      expect(screen.getByRole("combobox", { name })).toHaveClass("min-h-11");
      expect(screen.getByRole("combobox", { name })).toHaveClass("text-base");
      expect(screen.getByRole("combobox", { name })).toHaveClass("md:text-sm");
    }
    expect(screen.getAllByText("卵泡期").length).toBeGreaterThan(0);
  });

  it("点另一天：那一格被选中，提示换成那一天的", async () => {
    render(
      <CycleCalendar
        initialMonth={makeCalendar()}
        options={makeOptions()}
        page={1}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: /^12 月 24 日/ }));

    expect(
      screen.getByRole("button", { name: /^12 月 24 日/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("这一天还没有补充记录。")).toBeInTheDocument();
    // 未来的日子不能补充
    const future = screen.getByRole("button", { name: /^12 月 26 日/ });
    await userEvent.click(future);
    expect(screen.getByRole("button", { name: "补充这一天" })).toBeDisabled();
  });

  it("点补充这一天：表单展开，可以取消", async () => {
    render(
      <CycleCalendar
        initialMonth={makeCalendar()}
        options={makeOptions()}
        page={1}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "补充这一天" }));
    expect(screen.getByText(/补充这一天（12 月 25 日）/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByText(/补充这一天（12 月 25 日）/)).toBeNull();
  });

  it("键盘方向键：一个月历只有一个 Tab 停靠点，移动时同步详情和焦点", async () => {
    render(
      <CycleCalendar
        initialMonth={makeCalendar()}
        options={makeOptions()}
        page={1}
      />,
    );

    const today = screen.getByRole("button", { name: /12 月 25 日，今天/ });
    expect(
      screen
        .getAllByRole("button")
        .filter(
          (button) =>
            button.hasAttribute("data-cycle-day") &&
            button.getAttribute("tabindex") === "0",
        ),
    ).toHaveLength(1);

    await userEvent.click(today);
    await userEvent.keyboard("{ArrowRight}");
    const next = screen.getByRole("button", { name: /^12 月 26 日/ });
    expect(next).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(next).toHaveFocus());
    expect(
      screen
        .getAllByRole("button")
        .filter(
          (button) =>
            button.hasAttribute("data-cycle-day") &&
            button.getAttribute("tabindex") === "0",
        ),
    ).toHaveLength(1);

    await userEvent.keyboard("{ArrowDown}");
    const nextWeek = screen.getByRole("button", { name: /^1 月 2 日/ });
    await waitFor(() => expect(nextWeek).toHaveFocus());
    expect(nextWeek).toHaveAttribute("aria-pressed", "true");
  });

  it("打开编辑器聚焦标题，取消后焦点返回补充按钮", async () => {
    render(
      <CycleCalendar
        initialMonth={makeCalendar()}
        options={makeOptions()}
        page={1}
      />,
    );

    const trigger = screen.getByRole("button", { name: "补充这一天" });
    await userEvent.click(trigger);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByText(/补充这一天（12 月 25 日）/),
      ),
    );

    await userEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("翻月：按接口取下一个月，失败时给重试", async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        seen.push(path);
        return new Response(
          JSON.stringify(makeCalendar({ year: 2027, month: 1 })),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      }),
    );
    render(
      <CycleCalendar
        initialMonth={makeCalendar()}
        options={makeOptions()}
        page={1}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "下一个月" }));

    await waitFor(() =>
      expect(seen).toEqual(["/api/v1/cycles/calendar?year=2027&month=1"]),
    );
    expect(screen.getByLabelText("选择年份")).toHaveValue("2027");

    // 失败时给一句人话和重试
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    await userEvent.click(screen.getByRole("button", { name: "上一个月" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "服务暂时没有响应",
    );
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
  });

  it("没有脚本时：格子不是按钮，翻月是普通的链接", () => {
    const html = renderToStaticMarkup(
      <CycleCalendar
        initialMonth={makeCalendar()}
        options={makeOptions()}
        page={1}
      />,
    );

    expect(html).not.toContain("补充这一天");
    expect(html).toContain("/cycles?year=2026&amp;month=11");
    expect(html).toContain("/cycles?year=2027&amp;month=1");
    expect(html).toContain("卵泡期");
  });
});
