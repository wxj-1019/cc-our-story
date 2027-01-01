import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { anniversary, home, moment } from "@/test/fixtures";
import type { Home } from "@/lib/api-types";
import { HomePage } from "./home-page";

function renderPage(value: Home = home()) {
  return render(<HomePage home={value} />);
}

/** 页面上全部可见文字（不含标签和类名），用来做「出现 / 不出现」的整页比对。 */
function pageText(value: Home = home()) {
  return renderPage(value).container.textContent ?? "";
}

// 个人模式下，接口即使把双人信息原样送过来，页面也不能把它们画出来。
const personalPayload: Home = {
  ...home(),
  site: { ...home().site, personalMode: true, title: "拾光小站" },
};

const coupleTexts = [
  "两个人的小宇宙",
  "BOY",
  "GIRL",
  "阿明",
  "小予",
  "温柔又坚定地爱着你",
  "我的例外，也是我的偏爱",
  "想你",
  "祝福",
  "今晚的月亮很圆。",
  "心动珍藏",
  "在一起",
  "始于",
  "花信如期",
  "心意商城",
  "今日恋爱小记",
];

describe("HomePage 双人模式", () => {
  it("主视觉：标题、两个人的名字与句子、各自的心动和访客的祝福", () => {
    renderPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "两个人的小宇宙" }),
    ).toBeInTheDocument();
    expect(screen.getByText("日子慢慢过，故事慢慢写。")).toBeInTheDocument();

    const hero = screen.getByRole("heading", { level: 1 }).closest("section");
    if (!hero) throw new Error("主视觉区块不存在");
    expect(within(hero).getByText("BOY")).toBeInTheDocument();
    expect(within(hero).getByText("阿明")).toBeInTheDocument();
    expect(within(hero).getByText("小予")).toBeInTheDocument();
    expect(
      within(hero)
        .getAllByText("想你")
        .map((pill) => pill.textContent),
    ).toEqual(["想你120", "想你98"]);
    expect(within(hero).getByText("祝福").textContent).toBe("祝福6");
  });

  it("天气位于主视觉中，没有心动令牌时也不会丢失", () => {
    render(
      <HomePage
        home={home({ heartbeatToken: "" })}
        weather={<span>测试天气卡片</span>}
      />,
    );

    const hero = screen.getByRole("heading", { level: 1 }).closest("section");
    expect(hero).not.toBeNull();
    expect(within(hero!).getByText("测试天气卡片")).toBeInTheDocument();
    expect(hero).toHaveClass(
      "home-weather-hero",
      "relative",
      "isolate",
      "overflow-hidden",
    );
    expect(hero).not.toHaveClass("bg-linear-to-b");
  });

  it("双人模式该有的内容都在（下一组用例拿这张清单去验证个人模式一个都不出现）", () => {
    const text = pageText();
    for (const expected of coupleTexts) {
      expect(text).toContain(expected);
    }
  });

  it("相伴：情话、按服务端时间算出的计时、起始时间按站点时区原样显示", () => {
    renderPage();

    const together = screen.getByRole("region", { name: "相伴" });
    expect(within(together).getByText("今晚的月亮很圆。")).toBeInTheDocument();
    expect(within(together).getByText(/在一起 2030 天/)).toBeInTheDocument();
    // 2020-04-20 20:00:00 是站点时区下的墙钟时间，不能被换算成别的时刻或日期。
    expect(
      within(together).getByText("始于 2020.04.20 20:00 · 至今"),
    ).toBeInTheDocument();
  });

  it("访客看到的是祝福口径的统计", () => {
    renderPage();

    const board = screen.getByRole("region", { name: "心动珍藏" });
    expect(within(board).getByText(/的身份/).textContent).toBe(
      "以 路过的朋友 的身份，点亮爱心送上祝福",
    );
    expect(
      [...board.querySelectorAll("dt")].map((term) => term.textContent),
    ).toEqual(["今天", "祝福人数", "单日最高", "累计"]);
    expect(
      [...board.querySelectorAll("dd")].map((value) => value.textContent),
    ).toEqual(["5", "12", "30", "224"]);
  });

  it("成员看到的是自己坚持了多久的口径", () => {
    renderPage(
      home({
        isGuest: false,
        roleName: "阿明",
        heartbeat: { ...home().heartbeat, role: "boy" },
      }),
    );

    const board = screen.getByRole("region", { name: "心动珍藏" });
    expect(within(board).getByText(/的身份/).textContent).toBe(
      "以 阿明 的身份，把此刻的想念留在这里",
    );
    expect(
      [...board.querySelectorAll("dt")].map((term) => term.textContent),
    ).toEqual(["今天", "连续天数", "心动天数", "累计"]);
  });

  it("栏目入口都去各的地址，提示里带着实时状态；留言信箱这个没做完的入口不带进来", () => {
    renderPage();

    const space = screen.getByRole("region", { name: "我们的专属空间" });
    const targets: [RegExp, string][] = [
      [/^点点滴滴/, "/moments"],
      [/^花信如期/, "/cycles"],
      [/^纪念日/, "/anniversaries"],
      [/^心意商城/, "/shop"],
      [/^塔罗占卜/, "/tarot"],
    ];
    for (const [name, href] of targets) {
      expect(within(space).getByRole("link", { name })).toHaveAttribute(
        "href",
        href,
      );
    }
    expect(within(space).getAllByRole("link")).toHaveLength(targets.length);
    expect(within(space).getByText("已经收藏 12 个瞬间")).toBeInTheDocument();
    expect(
      within(space).getByText("登录后查看 · 仅限情侣"),
    ).toBeInTheDocument();
    expect(within(space).getByText("已记录 4 个重要日子")).toBeInTheDocument();
    expect(within(space).getByText("2 件心愿在架上")).toBeInTheDocument();
    expect(within(space).getByText("登录后抽一张")).toBeInTheDocument();
    // 五张入口卡多出一张单数：最后一张（塔罗）宽屏居中占四列，两边留白一样；平板通栏。
    const items = within(space).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(items.at(-1)).toHaveClass(
      "sm:col-span-2",
      "lg:col-span-4",
      "lg:col-start-2",
    );
    expect(items[0]).not.toHaveClass("lg:col-span-4");
    expect(screen.queryByText("留言信箱")).not.toBeInTheDocument();
  });

  it("最近的点点滴滴：卡片整张是链接，另有去列表的入口", () => {
    renderPage();

    const latest = screen.getByRole("link", { name: /阅读最近记录/ });
    expect(latest).toHaveAttribute("href", "#recent-moments");
    expect(latest).toHaveTextContent("「海边的下午」");
    const recent = screen.getByRole("region", {
      name: "最近的点点滴滴",
    });
    expect(recent).toHaveAttribute("tabindex", "-1");
    const card = within(recent).getByRole("link", { name: /海边的下午/ });
    expect(card).toHaveAttribute("href", "/moments/seaside");
    expect(card).toHaveTextContent("2026.12.04");
    expect(card).toHaveTextContent("第 2030 天");
    expect(card).toHaveTextContent("风很大，照片里全是笑。");
    expect(
      within(recent).getByRole("link", { name: "全部记录" }),
    ).toHaveAttribute("href", "/moments");
  });

  it("那年今日标出几年前", () => {
    renderPage();

    const section = screen.getByRole("region", { name: "那年今日" });
    const item = within(section).getByRole("link", { name: /第一次一起看海/ });
    expect(item).toHaveAttribute("href", "/moments/first-sea");
    expect(item).toHaveTextContent("2024.12.25");
    expect(item).toHaveTextContent("2 年前");
  });

  it("最近的心愿带着价格、发布人和可见范围，跳到商城后定位到这一条", () => {
    renderPage();

    const section = screen.getByRole("region", { name: "最近发布的心愿" });
    const wish = within(section).getByRole("link", { name: /一起看一次日出/ });
    expect(wish).toHaveAttribute("href", "/shop?focus=7");
    expect(wish).toHaveTextContent("20 心意");
    expect(wish).toHaveTextContent("阿明 发布");
    expect(wish).toHaveTextContent("仅双方可见");
    expect(wish).toHaveTextContent("这份心愿没有附加说明。");
  });

  it("没有内容的区块整段不出现，不留空壳", () => {
    renderPage(
      home({
        latestMoments: [],
        onThisDay: [],
        latestShopItems: [],
        site: { ...home().site, dailyNote: "", loveLetters: [] },
        loveLetter: "",
        loveStartedAtUnixMs: 0,
        loveStartedAt: "",
      }),
    );

    expect(
      screen.queryByRole("region", { name: "最近的点点滴滴" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /阅读最近记录/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "那年今日" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "最近发布的心愿" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "相伴" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/今日恋爱小记/)).not.toBeInTheDocument();
  });

  it("记录摘要为空时卡片只剩标题和日期，不留空白行", () => {
    renderPage(
      home({
        latestMoments: [moment({ excerpt: "", mood: "", location: "" })],
      }),
    );
    const recent = screen.getByRole("region", { name: "最近的点点滴滴" });
    const card = within(recent).getByRole("link", { name: /海边的下午/ });
    expect(card).toHaveTextContent("2026.12.04");
    expect(card.querySelectorAll(".line-clamp-3")).toHaveLength(0);
  });

  it("「下一个日子」：整条是去那个日子的链接，带着日期、倒计时和几周年", () => {
    renderPage(home({ nextAnniversary: anniversary() }));

    const banner = screen.getByRole("region", { name: "下一个日子" });
    const link = within(banner).getByRole("link");
    expect(link).toHaveAttribute("href", "/anniversaries/3");
    expect(link).toHaveTextContent("第一次一起旅行");
    expect(link).toHaveTextContent("2027.10.03，还有 282 天，5 周年");
    expect(link).toHaveTextContent("282天");
  });

  it("下一个日子就是今天时倒计时写「今天」，不再写 0 天", () => {
    renderPage(
      home({
        nextAnniversary: anniversary({
          isToday: true,
          daysUntil: 0,
          years: 0,
          nextDate: "2027-01-01",
        }),
      }),
    );

    const link = within(
      screen.getByRole("region", { name: "下一个日子" }),
    ).getByRole("link");
    expect(link).toHaveTextContent("2027.01.01，就是今天");
    expect(within(link).getByText("今天").tagName).toBe("STRONG");
    // 数字后面那个「天」的单位不出现
    expect(within(link).queryByText("天")).not.toBeInTheDocument();
  });

  it("接口没有下一个日子时没有预告条", () => {
    renderPage();
    expect(
      screen.queryByRole("region", { name: "下一个日子" }),
    ).not.toBeInTheDocument();
  });

  it("还没有记录时，登录成员看到写第一篇的引导；访客那边这一块不出现", () => {
    const empty = home({ latestMoments: [] });

    const { unmount } = render(
      <HomePage home={empty} member={{ today: "2027-01-01", userId: 1 }} />,
    );
    const guide = screen.getByRole("region", { name: "最近的点点滴滴" });
    expect(
      within(guide).getByRole("link", { name: "写下第一个瞬间" }),
    ).toHaveAttribute("href", "/admin/moments/edit");
    expect(
      within(guide).queryByRole("link", { name: /全部记录/ }),
    ).not.toBeInTheDocument();
    unmount();

    renderPage(empty);
    expect(
      screen.queryByRole("region", { name: "最近的点点滴滴" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/第一篇记录/)).not.toBeInTheDocument();
  });
});

describe("HomePage 个人模式", () => {
  it("标题就是站点名，只给出瞬间和重要日子两个数字入口", () => {
    renderPage(personalPayload);

    expect(
      screen.getByRole("heading", { level: 1, name: "拾光小站" }),
    ).toBeInTheDocument();
    expect(screen.getByText("日子慢慢过，故事慢慢写。")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /阅读最近记录.*海边的下午/ }),
    ).toHaveAttribute("href", "#recent-moments");
    expect(screen.getByRole("link", { name: "12个瞬间" })).toHaveAttribute(
      "href",
      "/moments",
    );
    expect(screen.getByRole("link", { name: "4个重要日子" })).toHaveAttribute(
      "href",
      "/anniversaries",
    );
  });

  it("个人模式也复用同一片天气，不依赖情侣心动 Provider", () => {
    render(
      <HomePage home={personalPayload} weather={<span>个人模式天气</span>} />,
    );

    const hero = screen.getByRole("heading", { level: 1 }).closest("section");
    expect(hero).not.toBeNull();
    expect(within(hero!).getByText("个人模式天气")).toBeInTheDocument();
    expect(hero).toHaveClass(
      "home-weather-hero",
      "relative",
      "isolate",
      "overflow-hidden",
    );
    expect(hero).not.toHaveClass("bg-linear-to-b");
  });

  it("双人信息一个字都不出现：名字、情话、计时、心动统计、商城、情侣栏目", () => {
    const { container } = renderPage(personalPayload);

    const text = container.textContent ?? "";
    for (const forbidden of coupleTexts) {
      expect(text).not.toContain(forbidden);
    }
    for (const href of ["/cycles", "/shop"]) {
      expect(container.querySelector(`a[href^='${href}']`)).toBeNull();
    }

    // 情话是随机抽的，接口里还有一整组；连同两个人的名字一样都不能进页面。
    expect(text).not.toContain("我的例外");
    expect(text).not.toContain("小予");
  });

  it("栏目只剩点点滴滴、纪念日和塔罗占卜（个人模式下也保留），今日小记换了说法", () => {
    renderPage(personalPayload);

    const space = screen.getByRole("region", { name: "专属空间" });
    expect(
      within(space)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/moments", "/anniversaries", "/tarot"]);
    expect(screen.getByText(/今日小记/).textContent).toBe("— 今日小记");
    expect(
      screen.getByText("想和你一起，把柴米油盐过成诗。"),
    ).toBeInTheDocument();
  });
});
