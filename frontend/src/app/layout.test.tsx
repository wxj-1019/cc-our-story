import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Bootstrap } from "@/lib/api-types";
import { getBootstrap, getDefaultWeather } from "@/lib/api";
import RootLayout, { viewport as rootViewport } from "./layout";

const themeProps: {
  defaultTheme?: string;
  storageKey?: string;
  attribute?: string;
}[] = [];

vi.mock("next-themes", () => ({
  useTheme: () => ({
    theme: undefined,
    resolvedTheme: undefined,
    setTheme: vi.fn(),
  }),
  ThemeProvider: ({
    children,
    ...props
  }: {
    children: ReactNode;
    defaultTheme?: string;
    storageKey?: string;
    attribute?: string;
  }) => {
    themeProps.push(props);
    return children;
  },
}));

vi.mock("@/lib/api", () => ({
  getBootstrap: vi.fn(),
  getDefaultWeather: vi.fn(),
}));

function bootstrapWith(colorMode: string): Bootstrap {
  return {
    ok: true,
    authenticated: false,
    user: null,
    site: {
      title: "CC",
      description: "把日子慢慢过",
      colorMode,
      membersOnly: false,
      personalMode: false,
    },
    today: "2026-12-24",
    csrfToken: "",
  };
}

async function renderLayout(colorMode: string) {
  themeProps.length = 0;
  vi.mocked(getBootstrap).mockResolvedValue(bootstrapWith(colorMode));
  vi.mocked(getDefaultWeather).mockResolvedValue(null);
  return renderToStaticMarkup(await RootLayout({ children: <p>页面内容</p> }));
}

function htmlTag(markup: string) {
  const tag = markup.match(/<html[^>]*>/)?.[0];
  expect(tag).toBeDefined();
  return tag ?? "";
}

describe("RootLayout 的配色", () => {
  it.each([
    ["auto", "system"],
    ["light", "light"],
    ["dark", "dark"],
    ["认不出的旧值", "system"],
  ])("站点配色 %s → next-themes 默认值 %s", async (colorMode, expected) => {
    await renderLayout(colorMode);
    expect(themeProps.at(-1)?.defaultTheme).toBe(expected);
  });

  it("沿用旧前台留下的本地存储键，访客之前选的配色不丢", async () => {
    await renderLayout("auto");
    expect(themeProps.at(-1)?.storageKey).toBe("cc-color-mode");
    expect(themeProps.at(-1)?.attribute).toBe("data-theme");
  });

  it("站点明确选了配色时，服务端就把它写进 html，禁用 JavaScript 也是这个配色", async () => {
    expect(htmlTag(await renderLayout("dark"))).toContain('data-theme="dark"');
    expect(htmlTag(await renderLayout("light"))).toContain(
      'data-theme="light"',
    );
  });

  it("站点「跟随系统」时服务端不预置：留给 head 里的脚本和样式里的兜底", async () => {
    expect(htmlTag(await renderLayout("auto"))).not.toContain("data-theme");
  });

  it("配色声明和配色脚本在 head 的最前面：要赶在页面画出任何东西之前", async () => {
    const markup = await renderLayout("auto");

    // head 一开头就是这两样，前面没有任何样式表或别的脚本。
    expect(markup).toMatch(
      /^<html[^>]*><head><meta name="color-scheme" content="light dark"\/><script>\(function\(\)\{try\{/,
    );
    // 默认值和传给 next-themes 的一致。
    expect(markup).toContain('"cc-color-mode")||"system"');
  });

  it("样式表下完之前的底色：站点选了什么就是什么，跟随系统就交给浏览器", async () => {
    expect(await renderLayout("dark")).toContain(
      '<meta name="color-scheme" content="dark"/>',
    );
    expect(await renderLayout("light")).toContain(
      '<meta name="color-scheme" content="light"/>',
    );
    expect(await renderLayout("auto")).toContain(
      '<meta name="color-scheme" content="light dark"/>',
    );
  });

  it("语言标记为简体中文", async () => {
    expect(htmlTag(await renderLayout("auto"))).toContain('lang="zh-CN"');
  });
});

describe("RootLayout 的全站天气", () => {
  it("公开站点只在根布局取一次天气，并把内容放进统一天气层", async () => {
    vi.mocked(getDefaultWeather).mockClear();
    const markup = await renderLayout("light");

    expect(getDefaultWeather).toHaveBeenCalledOnce();
    expect(markup).toContain('class="site-weather-content"');
    expect(markup).toContain("<p>页面内容</p>");
  });

  it("天气接口失败时仍渲染主题、导航承载层和页面内容", async () => {
    vi.mocked(getBootstrap).mockResolvedValue(bootstrapWith("dark"));
    vi.mocked(getDefaultWeather).mockRejectedValue(new Error("天气不可用"));

    const markup = renderToStaticMarkup(
      await RootLayout({ children: <p>记录仍然可读</p> }),
    );

    expect(markup).toContain('data-theme="dark"');
    expect(markup).toContain('class="site-weather-content"');
    expect(markup).toContain("<p>记录仍然可读</p>");
  });

  it("整站私密时匿名登录页不请求天气", async () => {
    const bootstrap = bootstrapWith("auto");
    bootstrap.site.membersOnly = true;
    vi.mocked(getBootstrap).mockResolvedValue(bootstrap);
    vi.mocked(getDefaultWeather).mockClear();

    const markup = renderToStaticMarkup(
      await RootLayout({ children: <p>登录表单</p> }),
    );

    expect(getDefaultWeather).not.toHaveBeenCalled();
    expect(markup).toContain("<p>登录表单</p>");
  });
});

describe("RootLayout 的移动视口", () => {
  it("启用安全区和键盘内容缩放，同时保留用户缩放能力", () => {
    expect(rootViewport).toMatchObject({
      width: "device-width",
      initialScale: 1,
      viewportFit: "cover",
      interactiveWidget: "resizes-content",
    });
    expect(rootViewport.maximumScale).toBeUndefined();
    expect(rootViewport.userScalable).toBeUndefined();
  });
});
