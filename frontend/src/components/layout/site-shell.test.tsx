import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { usePathname } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "@/lib/api-types";
import { Providers } from "@/lib/providers";
import { SiteShell } from "./site-shell";

// 抽屉里的退出按钮要用路由器，当前栏目要用路径。
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
  useRouter: vi.fn(),
}));

const coupleOnly = [
  ["花信如期", "/cycles"],
  ["心意商城", "/shop"],
] as const;
const shared = [
  ["首页", "/"],
  ["塔罗占卜", "/tarot"],
  ["点点滴滴", "/moments"],
  ["照片墙", "/album"],
  ["纪念日", "/anniversaries"],
  ["年度回顾", "/review"],
] as const;

function bootstrap(
  overrides: Partial<Bootstrap["site"]> & { authenticated?: boolean } = {},
): Bootstrap {
  return {
    ok: true,
    authenticated: overrides.authenticated ?? false,
    user: null,
    site: {
      title: "CC",
      description: "",
      colorMode: "auto",
      membersOnly: false,
      personalMode: false,
      ...overrides,
    },
    today: "2026-12-24",
    csrfToken: "",
  };
}

function renderShell(
  bootstrapValue: Bootstrap,
  pathname = "/",
  children: ReactNode = <p>页面内容</p>,
) {
  vi.mocked(usePathname).mockReturnValue(pathname);
  return render(
    <Providers bootstrap={bootstrapValue}>
      <SiteShell year="2026">{children}</SiteShell>
    </Providers>,
  );
}

function desktopNav() {
  return within(screen.getByRole("navigation", { name: "站内导航" }));
}

describe("SiteShell 导航", () => {
  it("双人模式下列出全部栏目，各去各的地址", () => {
    renderShell(bootstrap());
    expect(
      desktopNav()
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["首页", "/"],
      ["塔罗占卜", "/tarot"],
      ["点点滴滴", "/moments"],
      ["照片墙", "/album"],
      ["纪念日", "/anniversaries"],
      ["花信如期", "/cycles"],
      ["心意商城", "/shop"],
      ["年度回顾", "/review"],
    ]);
  });

  it("宽屏顶栏的栏目只放文字，图标留给抽屉和底栏", () => {
    renderShell(bootstrap());

    const links = desktopNav().getAllByRole("link");
    expect(links).toHaveLength(8);
    for (const link of links) {
      expect(link.querySelector("svg")).toBeNull();
      // 文字外面那层是导航进行时才会呼吸的 PendingText。
      expect(link.firstElementChild?.tagName).toBe("SPAN");
      expect(link).toHaveTextContent(link.textContent ?? "");
    }
  });

  it("个人模式下情侣栏目不渲染，而不是只在浏览器里藏起来", () => {
    renderShell(bootstrap({ personalMode: true }));
    for (const [label] of shared)
      expect(desktopNav().getByRole("link", { name: label })).toBeVisible();
    for (const [label] of coupleOnly)
      expect(
        screen.queryByRole("link", { name: label }),
      ).not.toBeInTheDocument();
  });

  it("路径只在栏目之后继续细分才算当前栏目，前缀相同的别的地址不算", () => {
    const inside = renderShell(bootstrap(), "/shop/warehouse");
    expect(
      desktopNav().getByRole("link", { name: "心意商城" }),
    ).toHaveAttribute("aria-current", "page");
    inside.unmount();

    renderShell(bootstrap(), "/shopkeeper");
    expect(
      desktopNav().getByRole("link", { name: "心意商城" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("当前栏目带 aria-current", () => {
    renderShell(bootstrap(), "/moments/first-meeting");
    expect(
      desktopNav().getByRole("link", { name: "点点滴滴" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      desktopNav().getByRole("link", { name: "首页" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("首页只在根路径时才算当前栏目", () => {
    renderShell(bootstrap(), "/search");
    expect(
      desktopNav().getByRole("link", { name: "首页" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("图标按钮都有可读名称；站点名链接的名称就是屏幕上看得见的文字", () => {
    renderShell(bootstrap());
    // 读出来的名称要和看得见的文字对得上（WCAG 2.5.3），所以站点链接不另起 aria-label，
    // 名称直接取自内容：印章上的「信珺」加站点名。
    const brand = screen.getByRole("link", { name: /^信珺\s*CC$/ });
    expect(brand).toHaveAttribute("href", "/");
    expect(brand).not.toHaveAttribute("aria-label");
    expect(screen.getByRole("link", { name: "搜索记录" })).toHaveAttribute(
      "href",
      "/search",
    );
    expect(screen.getByRole("button", { name: "打开导航菜单" })).toBeVisible();
  });

  it("长得像按钮的导航入口，语义仍然是链接", () => {
    renderShell(bootstrap());
    const login = screen.getByRole("link", { name: "登录" });
    expect(login).toHaveAttribute("href", "/login");
    expect(login).not.toHaveAttribute("role");
    expect(login).not.toHaveAttribute("tabindex");
    expect(login).toHaveClass("h-11");
  });

  it("没拿到路径（预渲染兜底）时也不崩，只是没有当前栏目", () => {
    // Next 的类型写的是返回 string，但脱离路由上下文时运行期会给出 null。
    vi.mocked(usePathname).mockReturnValue(null as unknown as string);
    renderShell(bootstrap(), "/ignored");
    expect(screen.getByText("页面内容")).toBeVisible();
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
  });

  it("未登录时入口是登录，已登录时是后台", () => {
    const anonymous = renderShell(bootstrap());
    expect(screen.getByRole("link", { name: "登录" })).toHaveAttribute(
      "href",
      "/login",
    );
    anonymous.unmount();

    renderShell(bootstrap({ authenticated: true }));
    expect(screen.getByRole("link", { name: "管理" })).toHaveAttribute(
      "href",
      "/admin",
    );
    expect(
      screen.queryByRole("link", { name: "登录" }),
    ).not.toBeInTheDocument();
  });

  it("登录后抽屉里多一个退出入口；没登录时没有", async () => {
    const anonymous = renderShell(bootstrap());
    await userEvent.click(screen.getByRole("button", { name: "打开导航菜单" }));
    expect(
      await screen.findByRole("link", { name: "登录" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /退出/ })).toBeNull();
    anonymous.unmount();

    renderShell(bootstrap({ authenticated: true }));
    await userEvent.click(screen.getByRole("button", { name: "打开导航菜单" }));

    // 「进入后台」和「退出」都在抽屉的页脚，和栏目清单并列。
    expect(
      await screen.findByRole("link", { name: "进入后台" }),
    ).toHaveAttribute("href", "/admin");
    expect(
      await screen.findByRole("button", { name: "退出" }),
    ).toBeInTheDocument();
  });

  it("禁用 JavaScript 时另有一份不靠脚本的栏目清单，个人模式下同样不含情侣栏目", () => {
    // React 在客户端会跳过 <noscript> 里的内容，所以要验证的是服务端实际输出的 HTML。
    const markup = renderToStaticMarkup(
      <Providers bootstrap={bootstrap({ personalMode: true })}>
        <SiteShell year="2026">{null}</SiteShell>
      </Providers>,
    );
    const doc = new DOMParser().parseFromString(markup, "text/html");
    const fallback = doc.querySelector<HTMLElement>(
      "noscript nav[aria-label='站点栏目']",
    );
    expect(fallback).not.toBeNull();

    // DOMParser 解析出来的文档没有 window，角色查询用不了，这里直接按元素取。
    const links = [...(fallback?.querySelectorAll("a") ?? [])];
    // 窄屏下登录入口原本在抽屉里，抽屉打不开，所以清单里也得有它。
    expect(
      links.map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([...shared, ["登录", "/login"]]);

    // 配色切换、抽屉按钮和移动核心导航都要收起来，并附上提示。
    expect(doc.querySelector("noscript style")?.textContent).toBe(
      "[data-js-only]{display:none!important}",
    );
    expect(doc.querySelectorAll("[data-js-only]")).toHaveLength(3);
    expect(doc.querySelector("noscript .noscript-note")?.textContent).toContain(
      "需要启用 JavaScript",
    );
  });

  it("已登录时无脚本清单末尾是后台入口", () => {
    const markup = renderToStaticMarkup(
      <Providers bootstrap={bootstrap({ authenticated: true })}>
        <SiteShell year="2026">{null}</SiteShell>
      </Providers>,
    );
    const links = [
      ...new DOMParser()
        .parseFromString(markup, "text/html")
        .querySelectorAll("noscript nav a"),
    ];

    expect(links.at(-1)?.textContent).toBe("管理");
    expect(links.at(-1)?.getAttribute("href")).toBe("/admin");
  });

  it("页面最前面是跳到正文的链接，正文有对应的锚点", () => {
    const { container } = renderShell(bootstrap());
    const skip = container.querySelector<HTMLElement>("a.skip-link");
    expect(skip).toHaveAttribute("href", "#content");
    expect(skip?.nextElementSibling?.tagName.toLowerCase()).toBe("header");
    expect(document.querySelector("main#content")).not.toBeNull();
  });

  it("最外层承载容器带天气外壳类且不铺不透明全屏底色", () => {
    const { container } = renderShell(bootstrap());
    const root = container.firstElementChild;

    expect(root).toHaveClass("site-weather-shell");
    expect(root).not.toHaveClass("bg-background");
    expect(root).not.toHaveClass("bg-surface-soft");
  });

  it("移动底栏和安全区有对应的页头及页面末端留白", () => {
    const { container } = renderShell(bootstrap());

    expect(container.firstElementChild).toHaveClass(
      "pb-[calc(5rem+env(safe-area-inset-bottom))]",
    );
    expect(container.firstElementChild).toHaveClass("xl:pb-0");
    expect(container.querySelector("header")).toHaveClass(
      "pt-[env(safe-area-inset-top)]",
    );
  });

  it("抽屉页头和底部操作区都避开设备安全区", async () => {
    renderShell(bootstrap());
    await userEvent.click(screen.getByRole("button", { name: "打开导航菜单" }));
    const dialog = await screen.findByRole("dialog");

    expect(dialog.querySelector('[data-slot="drawer-header"]')).toHaveClass(
      "pt-[max(1rem,env(safe-area-inset-top))]",
    );
    expect(dialog.querySelector('[data-slot="drawer-footer"]')).toHaveClass(
      "pb-[max(1rem,env(safe-area-inset-bottom))]",
    );
  });

  it("页面内容和页脚都在", () => {
    renderShell(bootstrap());
    expect(screen.getByText("页面内容")).toBeVisible();
    expect(screen.getByText("© 2026 CC")).toBeVisible();
  });

  it("软导航到新页面时给正文加 page-enter 落位；首次渲染、同一页面重渲染和减少动态下都不加", () => {
    const { container, rerender } = renderShell(bootstrap(), "/");
    const main = container.querySelector("main");
    expect(main).not.toHaveClass("page-enter");
    const go = (path: string) => {
      vi.mocked(usePathname).mockReturnValue(path);
      rerender(
        <Providers bootstrap={bootstrap()}>
          <SiteShell year="2026">
            <p>页面内容</p>
          </SiteShell>
        </Providers>,
      );
    };

    go("/moments");
    expect(main).toHaveClass("page-enter");
    go("/moments");
    expect(main).toHaveClass("page-enter");

    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query.includes("reduce"),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    go("/album");
    // 减少动态：不播落位，上一次留下的类也摘掉。
    expect(main).not.toHaveClass("page-enter");
  });

  it("滚过页顶后顶栏带上 data-scrolled（底边落影的开关），滚回去摘掉，卸载时收走哨兵", () => {
    const callbacks: Array<
      (entries: Array<{ isIntersecting: boolean }>) => void
    > = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(
          callback: (entries: Array<{ isIntersecting: boolean }>) => void,
        ) {
          callbacks.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );

    const { container, unmount } = renderShell(bootstrap());
    const header = container.querySelector("header");
    expect(header).toHaveClass("site-header");
    expect(header).not.toHaveAttribute("data-scrolled");
    const sentinels = () =>
      document.querySelectorAll('body > div[aria-hidden="true"]');
    expect(sentinels()).toHaveLength(1);

    act(() => callbacks[0]([{ isIntersecting: false }]));
    expect(header).toHaveAttribute("data-scrolled");
    act(() => callbacks[0]([{ isIntersecting: true }]));
    expect(header).not.toHaveAttribute("data-scrolled");

    unmount();
    expect(sentinels()).toHaveLength(0);
  });
});
