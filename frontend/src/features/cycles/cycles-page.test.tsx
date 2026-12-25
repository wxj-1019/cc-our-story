import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CyclePage } from "@/lib/api-types";
import { CyclesPageView } from "./cycles-page";
import { makeCalendar, makeOptions } from "./cycle-fixtures";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function data(overrides: Partial<CyclePage> = {}): CyclePage {
  return {
    current: {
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
      detail: "两个人一起记录，周期参考会越来越准。",
      progress: 0.4,
      summary: null,
      summaryFromModel: false,
    },
    statistics: {
      totalRecords: 0,
      completedRecords: 0,
      averageCycleDays: null,
      averagePeriodDays: null,
      shortestCycleDays: null,
      longestCycleDays: null,
      cycleSwingDays: null,
      analyzer: "rule",
      nextPrediction: null,
    },
    calendar: makeCalendar(),
    history: [],
    page: 1,
    pageSize: 10,
    totalCount: 0,
    totalPages: 1,
    hasPrevious: false,
    hasNext: false,
    options: makeOptions(),
    ok: true,
    ...overrides,
  };
}

describe("CyclesPageView", () => {
  it("还没有记录：统计是空值，历史给一句等待，月历和今天都在", () => {
    render(<CyclesPageView data={data()} />);

    expect(screen.getByText("等待下一次花信")).toBeInTheDocument();
    expect(screen.getByText(/等待第一封花信/)).toBeInTheDocument();
    expect(screen.getByText("记录 2 次开始日期后可计算")).toBeInTheDocument();
    expect(screen.getByText("继续共同记录后即可生成")).toBeInTheDocument();
    expect(screen.getAllByText("卵泡期").length).toBeGreaterThan(0);
    expect(screen.getByText("周期第 12 天")).toBeInTheDocument();
    // 不能登记未来这一天的提示在，替代专业诊疗的说明也在
    expect(screen.getByText(/它不能替代专业诊疗/)).toBeInTheDocument();
  });

  it("有记录：历史卡片带着区间、标签、各项数字、备注和记录人", () => {
    const page = data({
      statistics: {
        ...data().statistics,
        totalRecords: 1,
        completedRecords: 1,
        averagePeriodDays: 5,
        nextPrediction: {
          expectedStart: "2027-01-20",
          windowStart: "2027-01-18",
          windowEnd: "2027-01-22",
          windowDays: 5,
          ovulation: "2027-01-06",
          fertileStart: "2027-01-01",
          fertileEnd: "2027-01-07",
          sampleCount: 3,
          confidence: 80,
        },
      },
      history: [
        {
          id: 7,
          start: "2026-11-25",
          end: "2026-11-29",
          range: "11 月 25 日 – 11 月 29 日",
          duration: 5,
          cycleDays: null,
          isActive: false,
          note: "这次有点累",
          summary: "这次和以往差不多。",
          fromModel: false,
          tags: [{ text: "正常", tone: "normal" }],
          logCount: 2,
          peakFlowName: "适中",
          symptomNames: ["腹痛", "腰酸"],
          createdByName: "小予",
        },
      ],
      totalCount: 1,
    });
    render(<CyclesPageView data={page} />);

    expect(screen.getByText("11 月 25 日 – 11 月 29 日")).toBeInTheDocument();
    expect(screen.getByText("正常")).toBeInTheDocument();
    expect(screen.getByText("5 天")).toBeInTheDocument();
    expect(screen.getByText("首次")).toBeInTheDocument();
    expect(screen.getByText("适中")).toBeInTheDocument();
    expect(screen.getByText("2 条")).toBeInTheDocument();
    expect(screen.getByText("腹痛、腰酸")).toBeInTheDocument();
    expect(screen.getByText("这次有点累")).toBeInTheDocument();
    expect(screen.getByText(/小予 记录/)).toBeInTheDocument();
    expect(screen.getByText(/预计 1 月 20 日/)).toBeInTheDocument();
    expect(
      screen.getByText(/易孕期 1 月 1 日 – 1 月 7 日/),
    ).toBeInTheDocument();
  });

  it("正在经期：标出第几天，按钮换成「今天结束」", () => {
    render(
      <CyclesPageView
        data={data({
          current: {
            ...data().current,
            isActive: true,
            activeRecordId: 3,
            activeDay: 2,
            startedOn: "2026-12-24",
            headline: "本次经期第 2 天",
            detail: "今天也可以补充身体的变化。",
            phaseName: "经期",
          },
        })}
      />,
    );

    expect(screen.getByText("经期第 2 天")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "今天结束" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "今天开始" })).toBeNull();
  });

  it("有本次小结：默认收起，可以展开读", () => {
    render(
      <CyclesPageView
        data={data({
          current: {
            ...data().current,
            summary: "这次和以往差不多，注意保暖。",
            summaryFromModel: true,
          },
        })}
      />,
    );

    expect(screen.getByText(/模型生成/)).toBeInTheDocument();
    const details = document.querySelector("details.cycle-summary");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    expect(details).toHaveTextContent("这次和以往差不多，注意保暖。");
  });
});
