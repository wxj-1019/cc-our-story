import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  anniversary,
  anniversaries,
  calendarCell,
  calendarMonth,
} from "@/test/fixtures";
import type { Anniversaries, CalendarCell } from "@/lib/api-types";
import { AnniversariesPageView } from "./anniversaries-page";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function renderPage(
  overrides: Partial<Anniversaries> = {},
  authenticated = false,
) {
  const data = anniversaries(overrides);
  const view = render(
    <AnniversariesPageView data={data} authenticated={authenticated} />,
  );
  return { ...view, data };
}

const many = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    anniversary({
      id: index + 1,
      title: `第 ${index + 1} 个日子`,
      url: `/anniversaries/${index + 1}`,
      // 各不相同、从近到远的年份，方便按名字找
      originalDate: `${2030 - index}-01-01`,
    }),
  );

const cells = (...special: [number, Partial<CalendarCell>][]) =>
  Array.from({ length: 35 }, (_, index) => {
    const override = special.find(([at]) => at === index);
    return calendarCell({
      solarDate: `2026-12-${String(index + 1).padStart(2, "0")}`,
      ...(override?.[1] ?? {}),
    });
  });

/** 总览那几卡片：按「标签 → 整张卡的文字」读。 */
function overview() {
  const list = screen.getByText("全部回忆").closest("dl") as HTMLElement;
  const text = (label: string) => {
    const term = [...list.querySelectorAll("dt")].find(
      (node) => node.textContent === label,
    );
    return term?.parentElement?.textContent ?? "";
  };
  return {
    labels: [...list.querySelectorAll("dt")].map((node) => node.textContent),
    /** 某张卡外层 div 的 class，用来看它占几列。 */
    classOf: (label: string) =>
      [...list.querySelectorAll("dt")].find(
        (node) => node.textContent === label,
      )?.parentElement?.className ?? "",
    text,
  };
}

const monthForm = () => screen.getByRole("form", { name: "选择月份" });

afterEach(() => cleanup());

describe("AnniversariesPageView 的总览", () => {
  it("标题；下一个日子排第一，然后是全部回忆、年度提醒。没有私密的日子就不列「私密收藏」", () => {
    renderPage({ totalCount: 3, upcoming: [anniversary()] });

    expect(
      screen.getByRole("heading", { level: 1, name: "纪念日" }),
    ).toBeInTheDocument();
    expect(overview().labels).toEqual(["下一个日子", "全部回忆", "年度提醒"]);
    expect(overview().text("下一个日子")).toBe(
      "下一个日子第一次一起旅行还有 282 天",
    );
    expect(overview().text("年度提醒")).toBe("年度提醒1个每年都会重逢的日期");
    // 两列的窄屏：「下一个日子」占满整行，后面两张正好一排，不留半行空着；宽屏都回到一列宽。
    expect(overview().classOf("下一个日子")).toContain("col-span-2");
    expect(overview().classOf("下一个日子")).toContain("lg:col-span-1");
    expect(overview().classOf("年度提醒")).not.toContain("col-span-2");
  });

  it("有私密的日子时多一张卡；剩下三张是单数，最后一张也占满整行", () => {
    renderPage({ privateCount: 2 });

    expect(overview().labels).toEqual([
      "下一个日子",
      "全部回忆",
      "私密收藏",
      "年度提醒",
    ]);
    expect(overview().text("私密收藏")).toContain("2");
    expect(overview().classOf("年度提醒")).toContain("col-span-2");
    expect(overview().classOf("全部回忆")).not.toContain("col-span-2");
  });

  it("没有会再来的日子：下一个日子写着暂时没有", () => {
    // 只发生一次、已经过去的日子不会再来了（它也不在每年提醒里）
    renderPage({
      timeline: [
        anniversary({ daysUntil: null, nextDate: null, isArchived: true }),
      ],
      upcoming: [],
    });

    expect(overview().text("下一个日子")).toBe(
      "下一个日子暂时没有即将到来的日期",
    );
  });

  it("只发生一次、还没到的日子也算「下一个日子」，挑最近的那个", () => {
    // 每年提醒里只有每年重复的；婚期只过一次，不在里面，但它是最近要来的日子
    const wedding = anniversary({
      id: 7,
      title: "婚礼",
      url: "/anniversaries/7",
      repeatYearly: false,
      daysUntil: 5,
      isArchived: false,
    });
    renderPage({
      timeline: [anniversary(), wedding],
      upcoming: [anniversary()],
    });

    expect(overview().text("下一个日子")).toBe("下一个日子婚礼还有 5 天");
    // 年度提醒还是只数每年重复的那一个
    expect(overview().text("年度提醒")).toBe("年度提醒1个每年都会重逢的日期");
  });
});

describe("AnniversariesPageView 的今天", () => {
  it("今天有日子：顶部点出来，链到详情", () => {
    const today = anniversary({ isToday: true, daysUntil: 0 });
    renderPage({ timeline: [today], upcoming: [today] });

    const banner = screen.getByRole("region", { name: "今天就是" });
    expect(
      within(banner).getByRole("link", { name: "第一次一起旅行" }),
    ).toHaveAttribute("href", "/anniversaries/3");
    expect(within(banner).getByText("5 周年")).toBeInTheDocument();
  });

  it("今天没有日子：不出那一条", () => {
    renderPage();

    expect(screen.queryByText("今天就是")).toBeNull();
  });
});

describe("AnniversariesPageView 的名单", () => {
  it("时间轴按接口给的顺序列出，每一条带着分类、那一行说明和私密标记", () => {
    renderPage({
      timeline: [
        anniversary(),
        anniversary({
          id: 9,
          title: "在一起纪念日",
          url: "/anniversaries/9",
          isPrivate: true,
        }),
      ],
      totalCount: 2,
    });

    const timeline = screen.getByRole("region", { name: "时间轴" });
    const links = within(timeline).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/anniversaries/3",
      "/anniversaries/9",
    ]);
    expect(within(links[0]).getByText("共同旅行")).toBeInTheDocument();
    expect(
      within(links[0]).getByText("还有 282 天 · 5 周年"),
    ).toBeInTheDocument();
    // 「第几天」只在详情页，时间轴一行里不再并排三个时间口径
    expect(links[0]).not.toHaveTextContent(/第 \d+ 天/);
    expect(within(links[1]).getByText("私密")).toBeInTheDocument();
  });

  it("时间轴超过十条：先给十条，其余的收在一起，点一次全出来（不靠脚本）", () => {
    renderPage({ timeline: many(23), totalCount: 23 });

    const timeline = screen.getByRole("region", { name: "时间轴" });
    // 折叠起来的那几条也在页面里，只是没点开之前不显示，所以直接按元素找
    const links = [...timeline.querySelectorAll("a")];
    expect(links).toHaveLength(23);
    const link = (title: string) =>
      links.find((node) => node.textContent?.includes(title));
    // 没折起来的正好十条
    expect(
      links.filter((node) => node.closest("details") === null),
    ).toHaveLength(10);
    expect(link("第 10 个日子")?.closest("details")).toBeNull();
    // 第 11 个起都收在同一个折叠里，只套这一层（一层套一层会把卡片越挤越窄）
    const folded = timeline.querySelectorAll("details");
    expect(folded).toHaveLength(1);
    expect(folded[0].querySelectorAll("details")).toHaveLength(0);
    expect(folded[0].querySelectorAll("a")).toHaveLength(13);
    expect(link("第 23 个日子")?.closest("details")).toBe(folded[0]);
    expect(within(timeline).getByText("再看 13 个日子")).toBeInTheDocument();
  });

  it("每年提醒按剩余天数列，标出几天后和几周年", () => {
    renderPage({
      upcoming: [
        anniversary({
          id: 1,
          title: "在一起纪念日",
          url: "/anniversaries/1",
          daysUntil: 116,
          years: 6,
        }),
        anniversary({
          id: 2,
          title: "明天的事",
          url: "/anniversaries/2",
          daysUntil: 1,
          years: 0,
        }),
      ],
    });

    const upcoming = screen.getByRole("region", { name: "每年提醒" });
    const links = within(upcoming).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/anniversaries/1",
      "/anniversaries/2",
    ]);
    // 周年数就是接口给的那个（它本来就是按下一次发生的日期算的）
    expect(links[0].textContent).toMatch(/116天后/);
    expect(links[0].textContent).toMatch(/6 周年/);
    expect(links[1].textContent).toMatch(/1天后/);
    expect(links[1].textContent).not.toMatch(/周年/);
  });

  it("没有年度提醒：说明怎么才会有", () => {
    renderPage({ upcoming: [] });

    expect(
      within(screen.getByRole("region", { name: "每年提醒" })).getByRole(
        "heading",
        {
          level: 3,
          name: "没有年度提醒",
        },
      ),
    ).toBeInTheDocument();
  });

  it("时间轴还是空的：登录成员可以去添加，访客只看到说明", () => {
    const guest = renderPage({ timeline: [], totalCount: 0 }, false);
    expect(
      screen.getByRole("heading", { level: 3, name: "时间轴还是空的" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "去添加一个" })).toBeNull();
    guest.unmount();

    renderPage({ timeline: [], totalCount: 0 }, true);
    expect(screen.getByRole("link", { name: "去添加一个" })).toHaveAttribute(
      "href",
      "/admin/anniversaries",
    );
  });
});

describe("AnniversariesPageView 的月历", () => {
  it("公历月历：标题、星期表头带全称、格子数对得上", () => {
    renderPage({ calendar: calendarMonth({ cells: cells() }) });

    const table = screen.getByRole("table", { name: "2026 年 12 月，公历" });
    const headers = within(table).getAllByRole("columnheader");
    // 表头上只写一个字，全称是写给读屏的文字
    expect(headers.map((header) => header.textContent)).toEqual([
      "一星期一",
      "二星期二",
      "三星期三",
      "四星期四",
      "五星期五",
      "六星期六",
      "日星期日",
    ]);
    for (const header of headers) {
      expect(header).toHaveAccessibleName(header.textContent?.slice(1) ?? "");
    }
    expect(within(table).getAllByRole("cell")).toHaveLength(35);
  });

  it("不属于这个月的日子：数字用次要色，不整体调淡", () => {
    renderPage({
      calendar: calendarMonth({ cells: cells([0, { outside: true }]) }),
    });

    const first = within(screen.getByRole("table")).getAllByRole("cell")[0];
    const number = first.querySelector('[aria-hidden="true"] > span');
    expect(number).toHaveClass("text-muted-foreground");
    expect(number).not.toHaveClass("font-medium");
    // 本月的日子的数字才是正常的字重和前景色
    const inside = within(screen.getByRole("table"))
      .getAllByRole("cell")[1]
      .firstElementChild?.querySelector('[aria-hidden="true"] > span');
    expect(inside).toHaveClass("font-medium");
    expect(inside).not.toHaveClass("text-muted-foreground");
  });

  it("今天的格子标出来；有纪念日的格子里是链到详情的链接", () => {
    renderPage({
      calendar: calendarMonth({
        cells: cells(
          [0, { isToday: true }],
          [
            3,
            {
              records: [
                {
                  id: 7,
                  title: "在一起纪念日",
                  url: "/anniversaries/7",
                  kind: "love",
                  kindName: "恋爱纪念",
                },
              ],
            },
          ],
        ),
      }),
    });

    const table = screen.getByRole("table");
    expect(
      within(table).getByRole("cell", {
        name: /^2026 年 12 月 25 日，星期五，.*，今天$/,
      }),
    ).toBeInTheDocument();
    const link = within(table).getByRole("link", { name: "在一起纪念日" });
    expect(link).toHaveAttribute("href", "/anniversaries/7");
  });

  it("手机 agenda 按日期列出同一天的全部记录和详情链接", () => {
    renderPage({
      calendar: calendarMonth({
        cells: cells([
          3,
          {
            records: [
              {
                id: 7,
                title: "在一起纪念日",
                url: "/anniversaries/7",
                kind: "love",
                kindName: "恋爱纪念",
              },
              {
                id: 8,
                title: "第一次一起旅行",
                url: "/anniversaries/8",
                kind: "travel",
                kindName: "旅行",
              },
            ],
          },
        ]),
      }),
    });

    const agenda = document.querySelector(".anniversary-agenda");
    expect(agenda).not.toBeNull();
    expect(
      within(agenda as HTMLElement).getByRole("link", { name: "在一起纪念日" }),
    ).toHaveAttribute("href", "/anniversaries/7");
    expect(
      within(agenda as HTMLElement).getByRole("link", {
        name: "第一次一起旅行",
      }),
    ).toHaveAttribute("href", "/anniversaries/8");
    expect(document.querySelector("table")).toHaveClass(
      "anniversary-calendar-desktop",
    );
  });

  it("上一个月、下一个月、回到今天、换历法都是链接，没有脚本也能用", () => {
    renderPage();

    expect(screen.getByRole("link", { name: "上一个月" })).toHaveAttribute(
      "href",
      "/anniversaries?year=2026&month=11",
    );
    expect(screen.getByRole("link", { name: "下一个月" })).toHaveAttribute(
      "href",
      "/anniversaries?year=2027&month=1",
    );
    expect(screen.getByRole("link", { name: "回到今天" })).toHaveAttribute(
      "href",
      "/anniversaries",
    );
    const modes = screen.getByRole("group", { name: "按哪种历法看" });
    expect(within(modes).getByText("公历")).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(within(modes).getByRole("link", { name: "农历" })).toHaveAttribute(
      "href",
      "/anniversaries?calendar=lunar",
    );
  });

  it("选年份和月份：年份从最早的记录到十年后，没有脚本也是一张能提交的表单", () => {
    renderPage();

    const form = monthForm();
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/anniversaries");
    const year = within(form).getByLabelText("年份");
    expect(year).toHaveValue("2026");
    expect(within(year).getAllByRole("option")).toHaveLength(15);
    const month = within(form).getByLabelText("月份");
    expect(month).toHaveValue("12");
    expect(within(month).getAllByRole("option")).toHaveLength(12);
    // 公历不用带历法参数
    expect(form.querySelector('input[name="calendar"]')).toBeNull();
  });

  it("农历月历：标题用月份名，表单里带着历法，闰月也在选项里", () => {
    renderPage({
      calendar: calendarMonth({
        lunar: true,
        month: 11,
        monthKey: "11",
        months: [
          ...["1 月", "2 月", "3 月", "4 月", "5 月", "6 月"].map(
            (label, index) => ({
              value: String(index + 1),
              label,
            }),
          ),
          { value: "6-leap", label: "闰六月" },
          ...["7 月", "8 月", "9 月", "10 月", "冬月", "腊月"].map(
            (label, index) => ({
              value: String(index + 7),
              label,
            }),
          ),
        ],
        cells: cells([0, { primary: "十七", secondary: "12/25" }]),
      }),
    });

    const table = screen.getByRole("table", { name: "2026 年 冬月，农历" });
    // 格子里主文字是农历日名，下面是公历的「月/日」
    const first = within(table).getAllByRole("cell")[0];
    expect(within(first).getByText("十七")).toHaveClass("font-medium");
    expect(within(first).getByText("12/25")).toBeInTheDocument();
    const form = monthForm();
    expect(form.querySelector('input[name="calendar"]')).toHaveValue("lunar");
    expect(within(form).getByLabelText("月份")).toHaveValue("11");
    expect(
      within(within(form).getByLabelText("月份")).getByRole("option", {
        name: "闰六月",
      }),
    ).toHaveValue("6-leap");
  });

  it("有脚本时提交只带着有值的项，页面不滚回顶部", async () => {
    const push = vi.fn();
    vi.mocked(useRouter).mockReturnValue({ push } as never);
    renderPage({ calendar: calendarMonth({ month: 11, monthKey: "11" }) });

    await userEvent.selectOptions(
      within(monthForm()).getByLabelText("年份"),
      "2030",
    );
    await userEvent.click(
      within(monthForm()).getByRole("button", { name: "查看" }),
    );

    expect(push).toHaveBeenCalledWith("/anniversaries?year=2030&month=11", {
      scroll: false,
    });
  });
});
