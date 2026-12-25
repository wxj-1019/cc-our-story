import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AffinityAdminPage } from "@/lib/api-types";
import { AdminAffinityPageView } from "./admin-affinity-page";

function data(overrides: Partial<AffinityAdminPage> = {}): AffinityAdminPage {
  return {
    categories: ["日常", "爱情", "回忆"],
    questions: {
      items: [
        {
          id: 7,
          category: "日常",
          type: "singleChoice",
          optionCount: 3,
          rewardPoints: 5,
          creatorName: "阿明",
          createdAt: "2026-12-25T09:00:00",
        },
        {
          id: 8,
          category: "爱情",
          type: "openEnded",
          optionCount: 0,
          rewardPoints: 5,
          creatorName: "小予",
          createdAt: "2026-12-25T10:00:00",
        },
      ],
      page: 1,
      pageSize: 20,
      totalCount: 2,
      totalPages: 1,
      hasPrevious: false,
      hasNext: false,
    },
    answered: {
      items: [
        {
          dailyQuestionId: 3,
          day: "2026-12-24",
          loveDay: 2440,
          question: "下雨天，你最想和我一起做什么？",
          category: "相处方式",
          type: "singleChoice",
          rewardPoints: 5,
          creatorName: "阿明",
          revealedAt: "2026-12-24T18:44:50",
          historyUrl: "/affinity#affinity-history-3",
        },
      ],
      page: 2,
      pageSize: 20,
      totalCount: 41,
      totalPages: 3,
      hasPrevious: true,
      hasNext: true,
    },
    ok: true,
    ...overrides,
  };
}

describe("AdminAffinityPageView", () => {
  it("待启封的题只有元数据：编号、分类、题型、选项数、创建者，没有题干", () => {
    render(<AdminAffinityPageView data={data()} />);

    const card = screen.getByText("待启封题目 #007").closest("li");
    expect(card).toHaveTextContent("日常");
    expect(card).toHaveTextContent("单选题");
    expect(card).toHaveTextContent("3 项");
    expect(card).toHaveTextContent("阿明");
    expect(card).toHaveTextContent("封存只读");
    expect(card).not.toHaveTextContent("周末更想做什么");
    expect(screen.getByText("待启封题目 #008").closest("li")).toHaveTextContent(
      "无需选项",
    );
  });

  it("共同作答记录链到前台的那一条足迹", () => {
    render(<AdminAffinityPageView data={data()} />);

    const link = screen.getByRole("link", {
      name: /下雨天，你最想和我一起做什么？/,
    });
    expect(link).toHaveAttribute("href", "/affinity#affinity-history-3");
    expect(link).toHaveTextContent("2026.12.24");
    expect(link).toHaveTextContent("揭晓");
  });

  it("两个分页各走各的参数，翻其中一个时另一个的页码带着走", () => {
    render(<AdminAffinityPageView data={data()} />);

    // 题库只有一页，不摆翻页器；共同作答在第 2 页，翻页参数叫 answeredPage
    expect(
      screen.getByRole("navigation", { name: "共同作答记录翻页" }),
    ).toBeInTheDocument();
    const next = screen.getByRole("link", { name: "下一页" });
    expect(next).toHaveAttribute("href", "/admin/affinity?answeredPage=3");
    expect(screen.getByRole("link", { name: "上一页" })).toHaveAttribute(
      "href",
      // 第 1 页就是栏目本身，不带参数
      "/admin/affinity",
    );
    expect(
      screen.queryByRole("navigation", { name: "待启封题目翻页" }),
    ).toBeNull();
  });

  it("都没有内容时给两个空状态", () => {
    const empty = data();
    empty.questions = { ...empty.questions, items: [], totalCount: 0 };
    empty.answered = {
      ...empty.answered,
      items: [],
      totalCount: 0,
      totalPages: 1,
      hasPrevious: false,
      hasNext: false,
    };
    render(<AdminAffinityPageView data={empty} />);

    expect(screen.getByText(/暂无待启封题目/)).toBeInTheDocument();
    expect(screen.getByText(/两个人都完成同一道题后/)).toBeInTheDocument();
  });
});
