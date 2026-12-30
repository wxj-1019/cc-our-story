import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AdminCommentsPage } from "@/lib/api-types";
import { AdminCommentsPageView } from "./admin-comments-page";

vi.mock("./comment-actions", () => ({ CommentActions: () => null }));

const longUrl = `https://story.test/${"averylongsegment/".repeat(12)}`;
const data: AdminCommentsPage = {
  ok: true,
  items: [
    {
      id: 1,
      momentTitle: "海边的下午",
      momentUrl: "/moments/seaside",
      parentId: null,
      authorName: "路过的朋友",
      content: longUrl,
      isApproved: true,
      source: "guest",
      createdAt: "2026-12-28T10:00:00Z",
    },
  ],
  page: 1,
  pageSize: 20,
  totalCount: 1,
  totalPages: 1,
  hasPrevious: false,
  hasNext: false,
};

describe("AdminCommentsPageView", () => {
  it("长 URL 在卡片内断行，同时保留留言原来的换行", () => {
    render(<AdminCommentsPageView data={data} />);

    const content = screen.getByText(longUrl);
    expect(content.tagName).toBe("P");
    expect(content).toHaveClass("[overflow-wrap:anywhere]");
    expect(content).toHaveClass("whitespace-pre-wrap");
  });
});
