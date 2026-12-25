import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { leavingHref, UnsavedGuard } from "./unsaved-guard";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

const push = vi.fn();
const HERE = {
  href: "http://localhost:3000/admin/moments/edit/7",
  origin: "http://localhost:3000",
  pathname: "/admin/moments/edit/7",
  search: "",
};

beforeEach(() => {
  push.mockReset();
  vi.mocked(useRouter).mockReturnValue({ push } as never);
});

/** 造一个点了某个元素之后的点击事件（还没派发）。 */
function clickOn(
  html: string,
  init: MouseEventInit = {},
): { event: MouseEvent; prevented: boolean } {
  document.body.innerHTML = html;
  const element = document.querySelector("[data-target]")!;
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...init,
  });
  element.dispatchEvent(event);
  return { event, prevented: event.defaultPrevented };
}

describe("leavingHref", () => {
  it("点别的页面的链接算离开，返回完整地址", () => {
    const { event } = clickOn(
      '<a href="/admin/moments" data-target>全部记录</a>',
    );

    expect(leavingHref(event, HERE)).toBe(
      "http://localhost:3000/admin/moments",
    );
  });

  it("点在链接里面的文字或图标上也算", () => {
    const { event } = clickOn(
      '<a href="/admin/moments"><span data-target>全</span>部记录</a>',
    );

    expect(leavingHref(event, HERE)).toBe(
      "http://localhost:3000/admin/moments",
    );
  });

  it("点在链接外面的东西上不算", () => {
    const { event } = clickOn("<p data-target>一段说明</p>");

    expect(leavingHref(event, HERE)).toBeNull();
  });

  it("同一页的锚点不算离开", () => {
    const { event } = clickOn('<a href="#top" data-target>回到顶部</a>');

    // 页内锚点解析出来跟着文档当前的地址走，所以拿 jsdom 自己的地址当「这一页」。
    expect(leavingHref(event, window.location)).toBeNull();
  });

  it("同一页、只是查询参数不同，算离开", () => {
    const { event } = clickOn('<a href="?page=2" data-target>下一页</a>');

    expect(leavingHref(event, window.location)).toBe(
      "http://localhost:3000/?page=2",
    );
  });

  it("新标签页打开不算：这一页还留着", () => {
    const blank = clickOn(
      '<a href="/moments/sea" target="_blank" rel="noreferrer" data-target>查看</a>',
    );
    const named = clickOn(
      '<a href="/moments/sea" target="article" data-target>查看</a>',
    );
    const self = clickOn(
      '<a href="/moments/sea" target="_self" data-target>查看</a>',
    );

    expect(leavingHref(blank.event, HERE)).toBeNull();
    expect(leavingHref(named.event, HERE)).toBeNull();
    expect(leavingHref(self.event, HERE)).toBe(
      "http://localhost:3000/moments/sea",
    );
  });

  it("下载链接不算", () => {
    const { event } = clickOn(
      '<a href="/backup.zip" download data-target>备份</a>',
    );

    expect(leavingHref(event, HERE)).toBeNull();
  });

  it("邮件、电话、脚本地址不算", () => {
    for (const href of ["mailto:a@b.c", "tel:123", "javascript:void(0)"]) {
      const { event } = clickOn(`<a href="${href}" data-target>x</a>`);
      expect(leavingHref(event, HERE)).toBeNull();
    }
  });

  it("按着 Ctrl、Shift、Alt 或者用鼠标中键点：这是「在新标签里打开」的意思，不算", () => {
    for (const init of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      const { event } = clickOn(
        '<a href="/admin/moments" data-target>x</a>',
        init,
      );
      expect(leavingHref(event, HERE)).toBeNull();
    }
  });

  it("别的站点也在这个标签页打开：一样会离开", () => {
    const { event } = clickOn(
      '<a href="https://example.com/help" data-target>帮助</a>',
    );

    expect(leavingHref(event, HERE)).toBe("https://example.com/help");
  });

  it("不是 http(s) 的地址不拦", () => {
    const { event } = clickOn(
      '<a href="ftp://example.com/a" data-target>x</a>',
    );

    expect(leavingHref(event, HERE)).toBeNull();
  });
});

function Harness({
  dirty,
  onBeforeLeave,
}: {
  dirty: boolean;
  onBeforeLeave?: () => void;
}) {
  return (
    <UnsavedGuard dirty={dirty} onBeforeLeave={onBeforeLeave}>
      <h1>编辑记录</h1>
      <Link href="/admin/moments" prefetch={false}>
        全部记录
      </Link>
      <a href="/moments/sea" target="_blank" rel="noreferrer">
        新标签查看
      </a>
      <a href="#footnote">脚注</a>
      <a href="/help" data-outer>
        帮助
      </a>
      <button type="button">保存</button>
      <p id="footnote">脚注内容</p>
    </UnsavedGuard>
  );
}

const dialog = () => screen.queryByRole("dialog");

describe("UnsavedGuard", () => {
  it("没有改动时点链接不打扰", async () => {
    // jsdom 不会真的跳转，会把「没实现导航」记成一条错误；这里只关心有没有被拦。
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Harness dirty={false} />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));

    expect(dialog()).toBeNull();
  });

  it("有改动时点链接先问一句，说清楚会发生什么", async () => {
    render(<Harness dirty />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));

    expect(dialog()).toHaveAccessibleName("更改尚未保存");
    expect(dialog()).toHaveTextContent(
      "现在离开后，本页刚刚做的修改不会存成记录。",
    );
    // 还没跳走。
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "编辑记录", hidden: true }),
    ).toBeInTheDocument();
  });

  it("选「继续编辑」：留在这一页", async () => {
    render(<Harness dirty />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    await userEvent.click(screen.getByRole("button", { name: "继续编辑" }));

    await waitFor(() => expect(dialog()).toBeNull());
    expect(push).not.toHaveBeenCalled();
  });

  it("选「不保存并离开」：才真的去那个地址", async () => {
    render(<Harness dirty />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    await userEvent.click(screen.getByRole("button", { name: "不保存并离开" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));
    expect(dialog()).toBeNull();
  });

  it("点「全部记录」，去的也是全部记录，不是别的链接", async () => {
    render(<Harness dirty />);

    await userEvent.click(screen.getByRole("link", { name: "帮助" }));
    await userEvent.click(screen.getByRole("button", { name: "不保存并离开" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/help"));
  });

  it("新标签页打开的链接不问", async () => {
    render(<Harness dirty />);

    await userEvent.click(screen.getByRole("link", { name: "新标签查看" }));

    expect(dialog()).toBeNull();
  });

  it("页内锚点不问", async () => {
    render(<Harness dirty />);

    await userEvent.click(screen.getByRole("link", { name: "脚注" }));

    expect(dialog()).toBeNull();
  });

  it("点按钮、点别的东西不问", async () => {
    render(<Harness dirty />);

    await userEvent.click(screen.getByRole("button", { name: "保存" }));
    await userEvent.click(screen.getByRole("heading", { name: "编辑记录" }));

    expect(dialog()).toBeNull();
  });

  it("关闭标签页或刷新：有改动时让浏览器也问一句", () => {
    const { unmount } = render(<Harness dirty={false} />);
    expect(fireEventBeforeUnload().defaultPrevented).toBe(false);

    unmount();
    render(<Harness dirty />);
    expect(fireEventBeforeUnload().defaultPrevented).toBe(true);
  });

  it("选了「离开」以后不再拦第二次：跳转途中点别的链接不该又弹出来", async () => {
    render(<Harness dirty />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    await userEvent.click(screen.getByRole("button", { name: "不保存并离开" }));
    await waitFor(() => expect(dialog()).toBeNull());

    // 路由是假的，页面还在这儿；这时候再点链接也不该再问。
    await userEvent.click(screen.getByRole("link", { name: "帮助" }));

    expect(dialog()).toBeNull();
  });

  it("改动没了（比如保存成功）就不再拦", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(<Harness dirty />);
    rerender(<Harness dirty={false} />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));

    expect(dialog()).toBeNull();
  });
});

describe("UnsavedGuard 离开的那一刻把内容留下", () => {
  it("关标签页或刷新：浏览器开口问之前，先让编辑器把最新的内容存下来", () => {
    const keep = vi.fn();
    render(<Harness dirty onBeforeLeave={keep} />);

    expect(fireEventBeforeUnload().defaultPrevented).toBe(true);

    expect(keep).toHaveBeenCalledTimes(1);
  });

  it("没改动就不会叫它：没什么可留的", () => {
    const keep = vi.fn();
    render(<Harness dirty={false} onBeforeLeave={keep} />);

    fireEventBeforeUnload();

    expect(keep).not.toHaveBeenCalled();
  });

  it("页面被收走（手机上切走、关掉）：一样把内容留下", () => {
    const keep = vi.fn();
    render(<Harness dirty onBeforeLeave={keep} />);

    fireEvent(window, new Event("pagehide"));

    expect(keep).toHaveBeenCalledTimes(1);
  });

  it("选「继续编辑」不算离开：不存，人还在写", async () => {
    const keep = vi.fn();
    render(<Harness dirty onBeforeLeave={keep} />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    await userEvent.click(screen.getByRole("button", { name: "继续编辑" }));

    expect(dialog()).toBeNull();
    expect(keep).not.toHaveBeenCalled();
  });

  it("选「不保存并离开」：先把最新的内容留下，再走", async () => {
    const keep = vi.fn();
    render(<Harness dirty onBeforeLeave={keep} />);

    await userEvent.click(screen.getByRole("link", { name: "全部记录" }));
    expect(keep).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "不保存并离开" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/moments"));
    expect(keep).toHaveBeenCalledTimes(1);
  });

  it("改动没了（比如保存成功）就不再叫它", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const keep = vi.fn();
    const { rerender } = render(<Harness dirty onBeforeLeave={keep} />);
    rerender(<Harness dirty={false} onBeforeLeave={keep} />);

    fireEventBeforeUnload();
    fireEvent(window, new Event("pagehide"));

    expect(keep).not.toHaveBeenCalled();
  });
});

function fireEventBeforeUnload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event;
}
