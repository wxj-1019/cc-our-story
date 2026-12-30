import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAnniversariesPage } from "@/lib/api-types";
import { AdminAnniversariesPageView } from "./admin-anniversaries-page";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const refresh = vi.fn();

function data(
  overrides: Partial<AdminAnniversariesPage> = {},
): AdminAnniversariesPage {
  return {
    items: [
      {
        id: 1,
        title: "在一起纪念日",
        url: "/anniversaries/1",
        kind: "love",
        kindName: "恋爱纪念",
        calendarType: "solar",
        calendarName: "公历",
        originalDate: "2020-04-20",
        nextDate: "2027-04-20",
        daysUntil: 116,
        repeatYearly: true,
        isPrivate: false,
        isArchived: false,
        isToday: false,
        authorName: "阿明",
        coverUrl: null,
      },
      {
        id: 2,
        title: "小予的生日",
        url: "/anniversaries/2",
        kind: "birthday",
        kindName: "生日",
        calendarType: "solar",
        calendarName: "公历",
        originalDate: "1999-06-15",
        nextDate: "2027-06-15",
        daysUntil: 172,
        repeatYearly: true,
        isPrivate: true,
        isArchived: false,
        isToday: false,
        authorName: "小予",
        coverUrl: null,
      },
    ],
    page: 1,
    pageSize: 20,
    totalCount: 2,
    totalPages: 1,
    hasPrevious: false,
    hasNext: false,
    ok: true,
    ...overrides,
  };
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("AdminAnniversariesPageView", () => {
  it("全部日子都在：分类、日期、私密和编辑查看的链接", () => {
    render(<AdminAnniversariesPageView data={data()} />);

    expect(screen.getByRole("link", { name: "在一起纪念日" })).toHaveAttribute(
      "href",
      "/admin/anniversaries/edit?id=1",
    );
    expect(screen.getByText("恋爱纪念")).toBeInTheDocument();
    expect(screen.getByText("2020.04.20")).toBeInTheDocument();
    expect(screen.getByText("私密")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "查看" })[0]).toHaveAttribute(
      "href",
      "/anniversaries/1",
    );
    expect(screen.getByRole("link", { name: "写一个日子" })).toHaveAttribute(
      "href",
      "/admin/anniversaries/edit",
    );
  });

  it("删除要先问一句，确认后这一页重新取", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        const answer =
          path === "/api/v1/me"
            ? { status: 200, body: { ok: true, csrfToken: "token-1" } }
            : { status: 200, body: { ok: true } };
        return new Response(JSON.stringify(answer.body), {
          status: answer.status,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    render(<AdminAnniversariesPageView data={data()} />);

    await userEvent.click(screen.getAllByRole("button", { name: "删除" })[0]);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("在一起纪念日");
    await userEvent.click(within(dialog).getByRole("button", { name: "删除" }));
    expect(refresh).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("这个纪念日已经删掉了。");
  });

  it("还没有日子时给一句空状态", () => {
    render(
      <AdminAnniversariesPageView data={data({ items: [], totalCount: 0 })} />,
    );
    expect(screen.getByText("还没有纪念日，去写一个吧。")).toBeInTheDocument();
  });
});
