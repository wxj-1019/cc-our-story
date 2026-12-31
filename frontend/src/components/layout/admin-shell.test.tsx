import { render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BootstrapUser, SitePublic } from "@/lib/api-types";
import { AdminShell } from "./admin-shell";

// 外壳里的退出按钮要用路由器，当前栏目要用路径。
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
  useRouter: vi.fn(),
}));

const site: SitePublic = {
  title: "CC",
  description: "",
  colorMode: "auto",
  membersOnly: false,
  personalMode: false,
};
const user: BootstrapUser = {
  id: 1,
  userName: "boy",
  role: "boy",
  displayName: "阿明",
};

/** 已经迁到新前台的栏目；其余的在外壳里只列名字、不给链接。 */
const ready = [
  ["总览", "/admin"],
  ["点点滴滴", "/admin/moments"],
  ["纪念日", "/admin/anniversaries"],
  ["心意商城", "/admin/shop"],
  ["留言", "/admin/comments"],
  ["氛围组", "/admin/atmosphere"],
  ["花信如期", "/admin/cycles"],
  ["塔罗占卜", "/admin/tarot"],
  ["图片", "/admin/media"],
  ["通知", "/admin/notifications"],
  ["导出备份", "/admin/backup"],
  ["站点设置", "/admin/settings"],
  ["账号", "/admin/account"],
] as const;

function shell(
  overrides: { personal?: boolean; user?: BootstrapUser } = {},
  children: React.ReactNode = <p>页面内容</p>,
) {
  return (
    <AdminShell
      site={{ ...site, personalMode: overrides.personal ?? false }}
      user={overrides.user ?? user}
    >
      {children}
    </AdminShell>
  );
}

function renderShell(
  pathname = "/admin",
  overrides: Parameters<typeof shell>[0] = {},
) {
  vi.mocked(usePathname).mockReturnValue(pathname);
  return render(shell(overrides));
}

const nav = () => screen.getByRole("navigation", { name: "后台导航" });

describe("AdminShell 导航", () => {
  it("已经迁过来的栏目是链接，各去各的地址", () => {
    renderShell();

    for (const [label, href] of ready) {
      expect(screen.getByRole("link", { name: label })).toHaveAttribute(
        "href",
        href,
      );
    }
  });

  it("全部栏目都已迁移，不再出现迁移中占位", () => {
    renderShell();

    expect(screen.queryByText("迁移中")).toBeNull();
  });

  it("个人模式的站点不留情侣栏目", () => {
    renderShell("/admin", { personal: true });

    for (const label of ["花信如期", "心意商城", "氛围组"]) {
      expect(screen.queryByText(label, { exact: true }), label).toBeNull();
    }
    expect(
      within(nav()).getAllByRole("link", { name: "塔罗占卜" }).length,
    ).toBeGreaterThan(0);
    expect(within(nav()).getAllByRole("listitem")).toHaveLength(10);
  });

  it("双人模式下 13 项都在", () => {
    renderShell();

    expect(within(nav()).getAllByRole("listitem")).toHaveLength(13);
  });

  it("当前栏目带 aria-current：路径在栏目之后继续细分也算", () => {
    renderShell("/admin/moments/edit/3");

    expect(screen.getByRole("link", { name: "点点滴滴" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "总览" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("总览只在后台根路径时才是当前栏目", () => {
    renderShell("/admin");

    expect(screen.getByRole("link", { name: "总览" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("没拿到路径时也不崩，只是没有当前栏目", () => {
    vi.mocked(usePathname).mockReturnValue(null as never);
    render(shell());

    expect(screen.queryAllByRole("link", { current: "page" })).toHaveLength(0);
  });
});

describe("AdminShell 其余部分", () => {
  it("说明是以谁的身份登录，用站点设置里的称呼而不是登录名", () => {
    renderShell();

    expect(screen.getByText(/的身份登录/)).toHaveTextContent(
      "以 阿明 的身份登录",
    );
  });

  it("个人模式下没有称呼时退回登录名", () => {
    renderShell("/admin", {
      personal: true,
      user: { ...user, displayName: "" },
    });

    expect(screen.getAllByText(/的身份登录/)[0]).toHaveTextContent(
      "以 boy 的身份登录",
    );
  });

  it("有查看站点和退出登录的入口", () => {
    renderShell();

    expect(screen.getByRole("link", { name: "查看站点" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(
      screen.getByRole("button", { name: "退出登录" }),
    ).toBeInTheDocument();
  });

  it("图标按钮都有可读名称", () => {
    renderShell();

    expect(
      screen.getByRole("button", { name: "打开后台导航" }),
    ).toBeInTheDocument();
    // 宽屏在侧栏里、窄屏在顶栏里各有一个，同一时刻只显示其中一个。
    for (const toggle of screen.getAllByRole("button", { name: /^配色：/ })) {
      expect(toggle).toBeInTheDocument();
    }
    expect(screen.getAllByRole("button", { name: /^配色：/ })).toHaveLength(2);
  });

  it("页面最前面是跳到正文的链接，正文有对应的锚点，内容在正文里", () => {
    renderShell();

    expect(screen.getByRole("link", { name: "跳到主要内容" })).toHaveAttribute(
      "href",
      "#content",
    );
    const main = document.getElementById("content");
    expect(main).toHaveAttribute("tabindex", "-1");
    expect(main).toHaveTextContent("页面内容");
  });

  it("最外层承载容器带天气外壳类且不铺不透明全屏底色", () => {
    const { container } = renderShell();
    const root = container.firstElementChild;

    expect(root).toHaveClass("admin-weather-shell");
    expect(root).not.toHaveClass("bg-background");
    expect(root).not.toHaveClass("bg-surface-soft");
  });

  it("窄屏页头避开顶部安全区", () => {
    const { container } = renderShell();

    expect(container.querySelector("header")).toHaveClass(
      "pt-[env(safe-area-inset-top)]",
    );
  });

  it("没有脚本时抽屉打不开：顶上另有一份只含已迁入栏目的清单", () => {
    const html = renderToStaticMarkup(shell());
    const noscript = html.slice(html.indexOf("<noscript>"));

    expect(noscript).toMatch(/<nav[^>]*aria-label="后台栏目"/);
    for (const [label] of ready) expect(noscript).toContain(label);
    expect(noscript).not.toContain("迁移中");
    expect(noscript).toContain("返回站点");
    expect(noscript).toContain("需要启用 JavaScript");
  });
});
