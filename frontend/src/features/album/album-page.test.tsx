import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { albumPage, albumPhoto } from "@/test/fixtures";
import type { AlbumPage as AlbumPageData } from "@/lib/api-types";
import { AlbumPageView } from "./album-page";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

function renderAlbum(
  data: Partial<AlbumPageData> = {},
  { authenticated = false } = {},
) {
  const full = albumPage([albumPhoto()], data);
  const view = render(
    <AlbumPageView data={full} authenticated={authenticated} />,
  );
  return { ...view, data: full };
}

const options = {
  years: [{ value: "2026", count: 3 }],
  moods: [{ value: "开心", count: 2 }],
  locations: [{ value: "青岛", count: 2 }],
};

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/album");
});

describe("AlbumPageView 的墙", () => {
  it("标题、总数；每张照片链到它所属的记录，并且归到查看器的分组里", () => {
    renderAlbum();

    expect(
      screen.getByRole("heading", { level: 1, name: "照片墙" }),
    ).toBeInTheDocument();
    expect(screen.getByText("一共 1 张")).toBeInTheDocument();

    const list = screen.getByRole("list", { name: "照片" });
    const link = within(list).getByRole("link");
    expect(link).toHaveAttribute(
      "href",
      `/moments/seaside?from=${encodeURIComponent("/album#album-photo-moment-1-0")}`,
    );
    expect(link).toHaveAttribute("id", "album-photo-moment-1-0");
    expect(link).toHaveAttribute("data-lightbox", "album");
    // 点开看的是等比的大图，不是原图
    expect(link).toHaveAttribute("data-full", "/media/preview/2026/sea.jpg");
    expect(link).toHaveAttribute(
      "data-caption",
      "海边的下午 · 2026.12.22 · 青岛",
    );
    // 链接的名字就是压在照片上的那几行字
    expect(link).toHaveAccessibleName("海边的下午 2026.12.22，青岛");

    // 图是装饰性的（替代文字为空，读屏把它当陈列用的图）：说明已经在链接的文字里
    const image = link.querySelector("img");
    expect(image).toHaveAttribute("src", "/media/thumb/2026/sea.jpg");
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image).toHaveAttribute("alt", "");
  });

  it("每张照片按自己的长宽比占行，不用脚本也排得成", () => {
    renderAlbum({
      items: [
        albumPhoto(),
        albumPhoto({ imageUrl: "/uploads/tall.jpg", width: 600, height: 1200 }),
        albumPhoto({
          imageUrl: "/uploads/elsewhere.jpg",
          width: null,
          height: null,
        }),
      ],
      totalCount: 3,
    });

    const items = screen.getAllByRole("listitem");
    const span = (index: number) =>
      (items[index] as HTMLElement).style.getPropertyValue("--album-span");

    // 横图 1600×1100：高是宽的 0.6875 倍，占 69 行，再加 4 行空隙
    expect(span(0)).toBe("73");
    // 竖图 600×1200 按夹过的最小长宽比 0.6 排：167 行，再加 4 行
    expect(span(1)).toBe("171");
    // 读不出尺寸的按 4:3：75 行，再加 4 行
    expect(span(2)).toBe("79");
    expect(items[2].querySelector("img")).not.toHaveAttribute("width");
  });

  it("同一张图出现在不同地方时键各不相同，重渲染不会互相顶掉", () => {
    // 键要是重复的，React 在更新时会报「Encountered two children with the same key」
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const same = "/uploads/same.jpg";
    const first = [
      albumPhoto({ imageUrl: same }),
      albumPhoto({ imageUrl: same, sourceId: 2, url: "/moments/other" }),
    ];
    const view = renderAlbum({ items: first, totalCount: 2 });

    view.rerender(
      <AlbumPageView
        data={albumPage(
          [
            ...first,
            albumPhoto({
              imageUrl: same,
              source: "anniversary",
              sourceId: 3,
              url: "/anniversaries/3",
              date: "2022-10-03",
              title: "第一次一起旅行",
            }),
          ],
          { totalCount: 3 },
        )}
        authenticated={false}
      />,
    );

    expect(error.mock.calls.flat().join("\n")).not.toContain("same key");
    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(screen.getByRole("link", { name: /2022/ })).toHaveAttribute(
      "href",
      `/anniversaries/3?from=${encodeURIComponent("/album#album-photo-anniversary-3-2")}`,
    );
  });

  it("筛过的时候总数换一种说法，翻页带着筛选条件", () => {
    renderAlbum({
      totalCount: 30,
      totalPages: 2,
      page: 1,
      hasNext: true,
      filters: { year: 2026, mood: "开心", location: null },
      options,
    });

    expect(screen.getByText("这个筛选下有 30 张")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "下一页" })).toHaveAttribute(
      "href",
      "/album?year=2026&mood=%E5%BC%80%E5%BF%83&page=2",
    );
  });

  it("照片来源保留筛选、页码和这张图的定位点，不带空参数", () => {
    renderAlbum({
      page: 2,
      filters: { year: 2026, mood: "开心", location: null },
    });

    const link = screen.getByRole("list", { name: "照片" }).querySelector("a");
    expect(link).not.toBeNull();
    const href = new URL(
      link?.getAttribute("href") ?? "",
      "https://story.test",
    );
    expect(href.pathname).toBe("/moments/seaside");
    expect(href.searchParams.get("from")).toBe(
      "/album?year=2026&mood=%E5%BC%80%E5%BF%83&page=2#album-photo-moment-1-0",
    );
    expect(href.searchParams.get("from")).not.toContain("location=");
  });

  it("地址带回照片定位点时，把焦点还给那张照片", async () => {
    window.history.replaceState(
      null,
      "",
      "/album?page=2#album-photo-moment-1-0",
    );
    renderAlbum({ page: 2 });
    const link = within(screen.getByRole("list", { name: "照片" })).getByRole(
      "link",
    );

    await waitFor(() => expect(link).toHaveFocus());
  });

  it("选了筛选却没有照片：说明并给清除筛选", () => {
    renderAlbum({
      items: [],
      totalCount: 0,
      filters: { year: null, mood: null, location: "上海" },
      options,
    });

    expect(
      screen.getByRole("heading", { level: 2, name: "这个筛选下没有照片" }),
    ).toBeInTheDocument();
    // 筛选表单里和空状态里各有一个，去的是同一个地方
    for (const link of screen.getAllByRole("link", { name: "清除筛选" })) {
      expect(link).toHaveAttribute("href", "/album");
    }
    expect(screen.queryByRole("list", { name: "照片" })).toBeNull();
  });

  it("一张照片都没有：登录成员可以去写一篇，访客只看到说明", () => {
    const guest = renderAlbum({
      items: [],
      totalCount: 0,
      options: { years: [], moods: [], locations: [] },
    });
    expect(
      screen.getByRole("heading", { level: 2, name: "墙上还没有照片" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "去写一篇" })).toBeNull();
    // 还没有照片时没有可选项，筛选表单也不出
    expect(screen.queryByRole("form", { name: "筛选照片" })).toBeNull();
    guest.unmount();

    renderAlbum(
      {
        items: [],
        totalCount: 0,
        options: { years: [], moods: [], locations: [] },
      },
      { authenticated: true },
    );
    expect(screen.getByRole("link", { name: "去写一篇" })).toHaveAttribute(
      "href",
      "/admin/moments/edit",
    );
  });
});

describe("AlbumPageView 的筛选表单", () => {
  function mockRouter() {
    const push = vi.fn();
    vi.mocked(useRouter).mockReturnValue({ push } as never);
    return push;
  }

  it("一张普通的 GET 表单：三个下拉各带着可选项和张数，没有脚本也能提交", () => {
    mockRouter();
    renderAlbum({ options });

    const form = screen.getByRole("form", { name: "筛选照片" });
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/album");

    const year = screen.getByLabelText("年份");
    expect(year).toHaveValue("");
    expect(
      within(year).getByRole("option", { name: "2026 年 · 3 张" }),
    ).toBeInTheDocument();
    expect(within(year).getAllByRole("option")).toHaveLength(2);
    expect(
      within(screen.getByLabelText("心情")).getByRole("option", {
        name: "开心 · 2 张",
      }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText("地点")).getByRole("option", {
        name: "全部地点",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "筛选" })).toHaveAttribute(
      "type",
      "submit",
    );
    // 没筛的时候不用给「清除」
    expect(screen.queryByRole("link", { name: "清除筛选" })).toBeNull();
  });

  it("接口认下来的筛选条件就是下拉选中的值；这时有清除筛选", () => {
    mockRouter();
    renderAlbum({
      filters: { year: 2026, mood: "开心", location: null },
      options,
    });

    expect(screen.getByLabelText("年份")).toHaveValue("2026");
    expect(screen.getByLabelText("心情")).toHaveValue("开心");
    expect(screen.getByLabelText("地点")).toHaveValue("");
    expect(screen.getByRole("link", { name: "清除筛选" })).toHaveAttribute(
      "href",
      "/album",
    );
  });

  it("有脚本时只带着有值的项跳转，页面不滚回顶部", async () => {
    const push = mockRouter();
    renderAlbum({ options });

    await userEvent.selectOptions(screen.getByLabelText("年份"), "2026");
    await userEvent.selectOptions(screen.getByLabelText("心情"), "开心");
    await userEvent.click(screen.getByRole("button", { name: "筛选" }));

    expect(push).toHaveBeenCalledWith(
      "/album?year=2026&mood=%E5%BC%80%E5%BF%83",
      { scroll: false },
    );
  });

  it("什么都不筛地提交就回到照片墙本身", async () => {
    const push = mockRouter();
    renderAlbum({
      filters: { year: 2026, mood: null, location: null },
      options,
    });

    await userEvent.selectOptions(screen.getByLabelText("年份"), "");
    await userEvent.click(screen.getByRole("button", { name: "筛选" }));

    expect(push).toHaveBeenCalledWith("/album", { scroll: false });
  });
});
