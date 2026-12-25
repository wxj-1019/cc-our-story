import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  AffinityPage as AffinityData,
  AffinityToday,
} from "@/lib/api-types";
import { AffinityPageView } from "./affinity-page";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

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

function data(overrides: Partial<AffinityData> = {}): AffinityData {
  return {
    myName: "阿明",
    partnerName: "小予",
    today: today(),
    stats: {
      totalAnswers: 1,
      currentStreak: 1,
      sameChoiceAnswerDays: 1,
      createdQuestions: 2,
    },
    history: [
      {
        dailyQuestionId: 3,
        day: "2026-12-24",
        loveDay: 2440,
        creatorName: "阿明",
        question: "下雨天，你最想和我一起做什么？",
        category: "相处方式",
        type: "singleChoice",
        myAnswer: "在家煮一锅热汤",
        myAnsweredAt: "2026-12-24T16:44:50",
        partnerAnswer: "在家煮一锅热汤",
        partnerAnsweredAt: "2026-12-24T18:44:50",
        rewardPoints: 5,
        hasSameAnswer: true,
      },
    ],
    page: 1,
    pageSize: 8,
    totalCount: 17,
    totalPages: 3,
    hasPrevious: false,
    hasNext: true,
    ok: true,
    ...overrides,
  };
}

describe("AffinityPageView", () => {
  it("还没答：题干、选项和四个统计数字，答题足迹里有两个人都答完的题", () => {
    render(<AffinityPageView data={data()} />);

    expect(
      screen.getByRole("heading", { name: "周末更想做什么？" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "提交我的答案" }),
    ).toBeInTheDocument();
    expect(screen.getByText("累计答题")).toBeInTheDocument();
    expect(screen.getByText("连续答题")).toBeInTheDocument();
    expect(screen.getByText("答案相同")).toBeInTheDocument();
    expect(screen.getByText("我的出题")).toBeInTheDocument();

    const history = document.getElementById("affinity-history-3");
    expect(history).not.toBeNull();
    expect(history).toHaveTextContent("下雨天，你最想和我一起做什么？");
    expect(history).toHaveTextContent("相同答案");
    expect(history).toHaveTextContent("2026.12.24");
    // 两个人的答案各占一块，都带着称呼和作答时间
    expect(history).toHaveTextContent("阿明");
    expect(history).toHaveTextContent("小予");
    expect(history).toHaveTextContent("16:44");
    expect(history).toHaveTextContent("18:44");

    // 分页：第 1 页没有「上一页」，下一页指向第 2 页
    expect(screen.queryByRole("link", { name: "上一页" })).toBeNull();
    expect(screen.getByRole("link", { name: "下一页" })).toHaveAttribute(
      "href",
      "/affinity?page=2",
    );
  });

  it("自己已经答了、对方还没答：只显示自己的选择和等待提示", () => {
    render(
      <AffinityPageView
        data={data({
          today: today({
            myAnswer: { selectedOptionIndexes: [1], text: null },
            myAnsweredAt: "2026-12-25T09:12:00",
          }),
        })}
      />,
    );

    expect(screen.getByText("你的答案已经提交")).toBeInTheDocument();
    expect(screen.getByText(/等待 小予 回答/)).toBeInTheDocument();
    expect(screen.getByText(/你的选择：出门走走/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "提交我的答案" })).toBeNull();
    // 没有揭晓：不该出现「答案已揭晓」和对方那一块
    expect(screen.queryByText("答案已揭晓")).toBeNull();
  });

  it("两个人都答完：揭晓，两个人的答案并排", () => {
    render(
      <AffinityPageView
        data={data({
          today: today({
            myAnswer: { selectedOptionIndexes: [0], text: null },
            myAnsweredAt: "2026-12-25T09:12:00",
            partnerAnswer: { selectedOptionIndexes: [1], text: null },
            partnerAnsweredAt: "2026-12-25T10:12:00",
          }),
        })}
      />,
    );

    expect(screen.getByText("答案已揭晓")).toBeInTheDocument();
    expect(screen.getByText("在家做饭")).toBeInTheDocument();
    expect(screen.getByText("出门走走")).toBeInTheDocument();
    expect(screen.getByText("09:12")).toBeInTheDocument();
    expect(screen.getByText("10:12")).toBeInTheDocument();
  });

  it("没有题可出时：提示去后台添加", () => {
    render(<AffinityPageView data={data({ today: null })} />);

    expect(screen.getByText("今天的题目还在路上")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "管理题库" })).toHaveAttribute(
      "href",
      "/admin/affinity",
    );
  });

  it("还没有共同答案时给一句空状态；没有下一页时不摆翻页器", () => {
    render(
      <AffinityPageView
        data={data({
          history: [],
          totalCount: 0,
          totalPages: 1,
          hasNext: false,
        })}
      />,
    );

    expect(
      screen.getByText("第一份共同答案，会从这里开始被好好收藏。"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "下一页" })).toBeNull();
  });

  it("没有脚本时也能读到题目和足迹，只是不能答题", () => {
    const html = renderToStaticMarkup(<AffinityPageView data={data()} />);

    expect(html).toContain("周末更想做什么？");
    expect(html).toContain("下雨天，你最想和我一起做什么？");
    expect(html).toContain("答题需要启用 JavaScript");
  });
});
