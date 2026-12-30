import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moment, momentsPage } from "@/test/fixtures";
import type {
  Bootstrap,
  MomentCard,
  MomentsPage as MomentsPageData,
  WeatherData,
} from "@/lib/api-types";
import { WeatherProvider } from "@/features/weather/weather-context";
import { MomentTile } from "./moment-tile";
import { MomentsPageView } from "./moments-page";

vi.mock("@/lib/client-api", () => ({
  apiGet: vi.fn().mockResolvedValue(undefined),
  apiSend: vi.fn(),
}));

const testBootstrap: Bootstrap = {
  ok: true,
  authenticated: false,
  user: null,
  site: {
    title: "CC",
    description: "",
    colorMode: "auto",
    membersOnly: false,
    personalMode: false,
  },
  today: "2026-12-30",
  csrfToken: "",
};

vi.mock("@/lib/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers")>();
  return { ...actual, useBootstrap: () => testBootstrap };
});

function rainyWeather(overrides: Partial<WeatherData> = {}): WeatherData {
  return {
    ok: true,
    locationLabel: "上海",
    temperatureC: 12,
    apparentTemperatureC: 11,
    humidityPercent: 80,
    windSpeedKph: 14,
    wmoCode: 61,
    condition: "rain",
    conditionText: "小雨",
    intensity: 2,
    isDay: true,
    observedAt: "2026-12-30T00:00:00+00:00",
    observedAtText: "08:00",
    fetchedAt: "2026-12-30T00:10:00+00:00",
    stale: false,
    ambientEnabled: true,
    animationIntensity: "subtle",
    nearbyEnabled: true,
    ...overrides,
  };
}

function withWeather(
  node: React.ReactElement,
  w: WeatherData = rainyWeather(),
) {
  return <WeatherProvider initialWeather={w}>{node}</WeatherProvider>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function expectCardRainInside(card: HTMLElement) {
  const shells = card.querySelectorAll<HTMLElement>(
    ":scope > .weather-card-rain-shell",
  );
  expect(shells).toHaveLength(1);
  const shell = shells[0]!;
  expect(shell.parentElement).toBe(card);
  expect(card.lastElementChild).toBe(shell);
  expect(shell).toHaveAttribute("aria-hidden", "true");
  expect(shell).toHaveAttribute("data-animated", "true");
  expect(shell).toHaveAttribute("data-weather-force", "2");
  expect(shell).toHaveAttribute("data-day", "true");

  const rains = shell.querySelectorAll(".weather-card-rain");
  expect(rains).toHaveLength(1);
  const rain = rains[0]!;
  expect(rain.parentElement).toBe(shell);
  expect(rain.getAttribute("aria-hidden")).toBe("true");
  expect(rain.textContent).toBe("");
  expect(rain.querySelectorAll(".weather-card-rain-wetness")).toHaveLength(1);
  expect(rain.querySelectorAll(".weather-card-rain-striker")).toHaveLength(6);
  expect(rain.querySelectorAll(".weather-card-rain-impact")).toHaveLength(6);
  expect(rain.querySelectorAll(".weather-card-rain-runoff")).toHaveLength(2);
  expect(rain.querySelectorAll("a, button")).toHaveLength(0);
}

function renderList(
  items: MomentCard[],
  overrides: Partial<MomentsPageData> = {},
  {
    authenticated = false,
    page,
  }: { authenticated?: boolean; page?: number } = {},
) {
  const data = momentsPage(items, overrides);
  const view = render(
    <MomentsPageView
      data={data}
      page={page ?? data.page}
      authenticated={authenticated}
    />,
  );
  return { ...view, data };
}

const older = (
  id: number,
  title: string,
  date: string,
  extra: Partial<MomentCard> = {},
) =>
  moment({
    id,
    title,
    slug: `m-${id}`,
    momentDate: date,
    url: `/moments/m-${id}`,
    ...extra,
  });

describe("MomentsPageView", () => {
  const items = [
    older(1, "海边的下午", "2026-12-22T00:00:00"),
    older(2, "周末的厨房实验", "2026-12-16T00:00:00"),
    older(3, "雪夜散步", "2025-12-25T00:00:00"),
    older(4, "第一次一起看海", "2024-12-25T00:00:00"),
  ];

  it("标题、统计：几个瞬间、相恋第几天", () => {
    renderList(items);

    expect(
      screen.getByRole("heading", { level: 1, name: "点点滴滴" }),
    ).toBeInTheDocument();
    expect(screen.getByText("4 个瞬间")).toBeInTheDocument();
    expect(screen.getByText("相恋第 2030 天")).toBeInTheDocument();
    expect(
      screen.getByText("日子没有大小，和你有关的每一刻都值得收藏。"),
    ).toBeInTheDocument();
  });

  it("按年份分组，每组有自己的标题", () => {
    renderList(items);

    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual(["2026", "2025", "2024"]);

    const groups = screen.getAllByRole("region");
    expect(
      groups.map((group) => group.getAttribute("aria-labelledby")),
    ).toEqual(["moments-year-0", "moments-year-1", "moments-year-2"]);
    expect(
      within(groups[0])
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["海边的下午", "周末的厨房实验"]);
    expect(
      within(groups[1]).getByRole("heading", { level: 3 }),
    ).toHaveTextContent("雪夜散步");
  });

  it("每张卡片是一个链接：日期、心情、地点、第几天、标题、摘要、谁记录的", () => {
    renderList(items);

    const card = screen.getByRole("link", { name: /海边的下午/ });
    expect(card).toHaveAttribute("href", "/moments/m-1");
    expect(card).toHaveTextContent("2026.12.22");
    // 宽屏左侧日期栏不在卡片里：只写日和月，年份交给它头顶上的年份标题；读屏仍从 datetime 拿到完整日期。
    const dateCard = screen.getByText("22").closest("time");
    expect(dateCard).toHaveTextContent("22DEC");
    expect(dateCard).toHaveAttribute(
      "datetime",
      expect.stringMatching(/^2026-12-22/),
    );
    expect(card).toHaveTextContent("开心");
    expect(card).toHaveTextContent("青岛");
    expect(card).toHaveTextContent("第 2030 天");
    expect(card).toHaveTextContent("风很大，照片里全是笑。");
    expect(card).toHaveTextContent("由 阿明 记录");
    expect(card).toHaveTextContent("查看这段回忆");

    // 机器可读的日期两边一致。
    expect(card.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-12-22T00:00:00",
    );
    expect(screen.getByText("22").closest("time")).toHaveAttribute(
      "datetime",
      "2026-12-22T00:00:00",
    );

    // 整张卡片只有一个链接，里面的标题不是另一个可点的目标。
    expect(card.querySelectorAll("a")).toHaveLength(0);
  });

  it("上锁的记录标出锁定状态，提示要输入密码", () => {
    renderList([
      moment({
        title: "写给未来的一封信",
        isProtected: true,
        isLocked: true,
        excerpt: "这段回忆已上锁，输入密码后才能查看",
      }),
    ]);

    const card = screen.getByRole("link", { name: /写给未来的一封信/ });
    expect(card).toHaveTextContent("已上锁");
    expect(card).toHaveTextContent("输入密码打开");
    expect(card).not.toHaveTextContent("查看这段回忆");
    // 这一页只有这一条。
    expect(screen.getByText("1 个瞬间")).toBeInTheDocument();
  });

  it("个人模式：接口给的「在一起天数」是 0，统计里就没有这一项", () => {
    renderList(
      items.map((item) => ({ ...item, loveDay: 0 })),
      { loveDays: 0 },
    );

    expect(screen.queryByText(/相恋第/)).not.toBeInTheDocument();
    expect(screen.queryByText(/第 \d+ 天/)).not.toBeInTheDocument();
    expect(screen.getByText("4 个瞬间")).toBeInTheDocument();
  });

  it("访客看不到「记录这一刻」；登录后能看到，指向后台编辑页", () => {
    const guest = renderList(items);
    expect(screen.queryByRole("link", { name: "记录这一刻" })).toBeNull();
    guest.unmount();

    renderList(items, {}, { authenticated: true });
    expect(screen.getByRole("link", { name: "记录这一刻" })).toHaveAttribute(
      "href",
      "/admin/moments/edit",
    );
  });

  it("一条记录都没有：空状态", () => {
    renderList([]);

    expect(
      screen.getByRole("heading", { level: 2, name: "第一段回忆，等你来写" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "翻页" })).toBeNull();
    expect(screen.queryByText(/个瞬间/)).toBeNull();
  });

  it("翻过了最后一页：说明这一页没有记录，并给出回第一页的链接", () => {
    renderList([], { page: 4, totalPages: 3, totalCount: 25 }, { page: 4 });

    expect(
      screen.getByRole("heading", { level: 2, name: "这一页还没有记录" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "回到第一页" })).toHaveAttribute(
      "href",
      "/moments",
    );
  });

  it("页数多了出现翻页器，当前页标出来", () => {
    renderList(items, { page: 2, totalPages: 3, totalCount: 25 }, { page: 2 });

    const nav = screen.getByRole("navigation", { name: "翻页" });
    expect(within(nav).getByText("2")).toHaveAttribute("aria-current", "page");
  });

  it("时间轴卡片无 Provider 与 SSR 均无卡片雨；雨天 Provider 客户端每张根链接含壳+装饰且原内容/链接/单链接不变", () => {
    // 无 Provider：不渲染壳也不渲染卡片雨。
    const bare = renderList(items);
    for (const item of items) {
      const card = screen.getByRole("link", { name: new RegExp(item.title) });
      expect(card.querySelector(".weather-card-rain-shell")).toBeNull();
      expect(card.querySelector(".weather-card-rain")).toBeNull();
    }
    bare.unmount();

    // SSR（即使包着雨天 Provider）不输出壳或卡片雨。
    const data = momentsPage(items);
    const ssrMarkup = renderToStaticMarkup(
      withWeather(
        <MomentsPageView data={data} page={1} authenticated={false} />,
      ),
    );
    expect(ssrMarkup).not.toContain("weather-card-rain");

    // 雨天 Provider + 客户端水合：每张时间轴卡片各自有壳。
    const view = render(
      withWeather(
        <MomentsPageView data={data} page={1} authenticated={false} />,
      ),
    );
    const cards = items.map((item) =>
      screen.getByRole("link", { name: new RegExp(item.title) }),
    );
    expect(cards).toHaveLength(4);

    for (const [index, card] of cards.entries()) {
      const item = items[index]!;
      expect(card.tagName).toBe("A");
      expect(card).toHaveClass("relative");
      expect(card).toHaveAttribute("href", item.url);
      expect(card).toHaveTextContent(item.title);
      expect(card).toHaveTextContent(item.excerpt!);
      expect(card).toHaveTextContent("由 阿明 记录");
      expect(card).toHaveTextContent("查看这段回忆");

      expectCardRainInside(card);
      expect(card.querySelectorAll("a")).toHaveLength(0);
    }

    view.unmount();
    // 空列表没有真实卡片，也就没有壳或装饰层。
    const empty = render(
      withWeather(
        <MomentsPageView
          data={momentsPage([])}
          page={1}
          authenticated={false}
        />,
      ),
    );
    expect(
      empty.container.querySelector(".weather-card-rain-shell"),
    ).toBeNull();
    expect(empty.container.querySelector(".weather-card-rain")).toBeNull();
  });
});

describe("MomentTile 顶缘雨点撞击接入", () => {
  it("无 Provider 只渲染卡片不出雨壳；雨天 Provider 下壳内含装饰，封面/标题/摘要/hover 与原链接不变", () => {
    const item = moment({
      title: "雨后的街道",
      url: "/moments/rainy-street",
      excerpt: "伞沿滴着水，我们走得很慢。",
      cover: "/media/cover/2026/rain.jpg",
    });

    const bare = render(<MomentTile moment={item} />);
    expect(bare.container.querySelector(".weather-card-rain-shell")).toBeNull();
    expect(bare.container.querySelector(".weather-card-rain")).toBeNull();
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/moments/rainy-street",
    );
    bare.unmount();

    const { container } = render(withWeather(<MomentTile moment={item} />));
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    const card = links[0]!;
    expect(card.tagName).toBe("A");
    expect(card).toHaveClass("relative");
    expect(card).toHaveClass(
      "group",
      "overflow-hidden",
      "hover:shadow-card-md",
    );
    expect(card).toHaveAttribute("href", "/moments/rainy-street");

    // 封面与原有文案保持原样。
    expect(
      card.querySelector('img[src="/media/cover/2026/rain.jpg"]'),
    ).not.toBeNull();
    expect(card).toHaveTextContent("雨后的街道");
    expect(card).toHaveTextContent("伞沿滴着水，我们走得很慢。");
    expect(card).toHaveTextContent("开心");
    expect(card).toHaveTextContent("青岛");
    expect(card).toHaveTextContent("第 2030 天");

    expectCardRainInside(card);
    expect(card.querySelectorAll("a")).toHaveLength(0);
    expect(container.querySelectorAll(".weather-card-rain-shell")).toHaveLength(
      1,
    );
  });

  it("无封面占位卡片 SSR（含雨天 Provider）无卡片雨且逐字节确定；客户端雨天挂载壳且无嵌套交互", () => {
    const item = moment({
      title: "上锁的雨夜",
      url: "/moments/locked-rain",
      cover: "",
      isProtected: true,
      isLocked: true,
    });
    const markupA = renderToStaticMarkup(
      withWeather(<MomentTile moment={item} />),
    );
    const markupB = renderToStaticMarkup(
      withWeather(<MomentTile moment={item} />),
    );
    expect(markupA).toBe(markupB);

    const doc = new DOMParser().parseFromString(markupA, "text/html");
    const anchors = doc.querySelectorAll("a");
    expect(anchors).toHaveLength(1);
    const card = anchors[0]!;
    expect(card.className.split(/\s+/)).toContain("relative");
    expect(card.getAttribute("href")).toBe("/moments/locked-rain");
    expect(card.textContent).toContain("上锁的雨夜");
    expect(card.querySelectorAll(".weather-card-rain-shell")).toHaveLength(0);
    expect(card.querySelectorAll(".weather-card-rain")).toHaveLength(0);
    expect(card.querySelectorAll("button, input")).toHaveLength(0);

    const client = render(withWeather(<MomentTile moment={item} />));
    const clientCard = client.container.querySelector("a")!;
    expectCardRainInside(clientCard);
  });
});
