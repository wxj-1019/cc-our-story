"use client";

import {
  ArrowUp,
  Camera,
  CalendarDays,
  CalendarHeart,
  History,
  House,
  Image as ImageIcon,
  LogIn,
  Menu,
  Search,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Brand } from "@/components/layout/brand";
import { buttonVariants } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { LogoutButton } from "@/features/auth/logout-button";
import { NOSCRIPT_STYLES } from "@/lib/noscript-style";
import { useBootstrap } from "@/lib/providers";
import { PendingIcon, PendingText } from "./pending-icon";

// 页面落位要在浏览器绘制新内容之前加上类，所以用 layout effect；服务端渲染那一遍用普通的 effect 代替即可。
const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

export function SiteShell({
  children,
  year,
}: {
  children: ReactNode;
  year: string;
}) {
  const bootstrap = useBootstrap();
  // usePathname 在预渲染兜底等场景下返回 null，不能直接拿来比较。
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  // 记上一次渲染的路径：首次打开（服务端渲染 + 水合）不播落位，之后每次软导航到新页面才播。
  const lastPathname = useRef(pathname);
  useIsomorphicLayoutEffect(() => {
    const main = mainRef.current;
    if (!main || !pathname || lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    // 先摘掉：减少动态的人、或者上一次的落位还挂着，都不该留着这个类。
    main.classList.remove("page-enter");
    // 减少动态的人直接看新页面；样式那边同样只在 no-preference 下才有动画。
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    // 强制回流让连续两次导航也会重新播；在绘制前加回去，内容从第一帧起就在落位。
    void main.offsetWidth;
    main.classList.add("page-enter");
  }, [pathname]);

  useEffect(() => {
    const header = headerRef.current;
    if (!header || typeof IntersectionObserver === "undefined") return;
    // 一个贴着页顶的哨兵：滚过顶部后它离开视口，顶栏就带上 data-scrolled（底边落影的开关，样式见 globals.css）。
    const sentinel = document.createElement("div");
    sentinel.setAttribute("aria-hidden", "true");
    sentinel.style.cssText =
      "position:absolute;top:0;left:0;width:1px;height:1px;pointer-events:none;";
    document.body.prepend(sentinel);
    const observer = new IntersectionObserver(([entry]) => {
      header.toggleAttribute("data-scrolled", !entry.isIntersecting);
    });
    observer.observe(sentinel);
    return () => {
      observer.disconnect();
      sentinel.remove();
    };
  }, []);

  const couple = !bootstrap.site.personalMode;
  const items = [
    { href: "/", label: "首页", icon: House },
    // 塔罗占卜排在第二位（2027-01-02 站长指定）；手机底栏那四个固定入口不在这里，另见 coreItems。
    { href: "/tarot", label: "塔罗占卜", icon: Sparkles },
    { href: "/moments", label: "点点滴滴", icon: Camera },
    { href: "/album", label: "照片墙", icon: ImageIcon },
    { href: "/anniversaries", label: "纪念日", icon: CalendarHeart },
    ...(couple
      ? [{ href: "/cycles", label: "花信如期", icon: CalendarDays }]
      : []),
    ...(couple ? [{ href: "/shop", label: "心意商城", icon: Store }] : []),
    { href: "/review", label: "年度回顾", icon: History },
  ];
  const coreItems = items.filter(({ href }) =>
    ["/", "/moments", "/album", "/anniversaries"].includes(href),
  );
  const coreLabels: Record<string, string> = {
    "/": "首页",
    "/moments": "点滴",
    "/album": "照片",
    "/anniversaries": "纪念日",
  };

  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);
  const entry = bootstrap.authenticated
    ? { href: "/admin", label: "管理", drawerLabel: "进入后台" }
    : { href: "/login", label: "登录", drawerLabel: "登录" };

  return (
    <div className="site-weather-shell flex min-h-dvh flex-col pb-[calc(5rem+env(safe-area-inset-bottom))] xl:pb-0">
      <a href="#content" className="skip-link">
        跳到主要内容
      </a>
      {/* 打印（比如年度回顾存成 PDF）时页头不要：导航、主题、登录入口印在纸上没有意义。 */}
      <header
        ref={headerRef}
        className="site-header sticky top-0 z-40 border-b border-border/70 bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl print:hidden"
      >
        {/* 左中右三栏：导航在窄屏下隐藏，这时只剩两栏；宽屏下中间一栏自动居中，不随两侧宽度差偏移。 */}
        <div className="mx-auto grid h-18 max-w-7xl grid-cols-[1fr_auto] items-center gap-3 px-4 sm:px-6 xl:grid-cols-[1fr_auto_1fr]">
          <Brand title={bootstrap.site.title} />

          <nav
            className="hidden items-center gap-1 rounded-full border border-border bg-background/70 p-1 xl:flex"
            aria-label="站内导航"
          >
            {/* 宽屏顶栏只放文字：八个栏目都留在明处（不收进「更多」），去掉图标后胶囊从 770px 窄到 650px 左右，
                1280 宽也不再顶着极限；图标留给抽屉和底栏，那里靠它认得快、点得准。 */}
            {items.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                prefetch={false}
                aria-current={isActive(href) ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full px-3.5 py-2 text-[0.8125rem] transition-[background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.22,0.61,0.36,1)] hover:bg-accent hover:text-accent-foreground ${isActive(href) ? "bg-accent text-accent-foreground" : "text-muted-foreground"}`}
              >
                <PendingText>{label}</PendingText>
              </Link>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1 justify-self-end">
            <ButtonLink
              href="/search"
              variant="ghost"
              size="icon"
              className="rounded-full"
              aria-label="搜索记录"
              title="搜索记录"
            >
              <Search className="size-5" aria-hidden="true" />
            </ButtonLink>
            <span data-js-only="">
              <ThemeToggle />
            </span>
            <ButtonLink
              href={entry.href}
              variant="ghost"
              className="hidden rounded-full px-4 sm:inline-flex"
            >
              {entry.label}
            </ButtonLink>
            <Drawer open={open} onOpenChange={setOpen} swipeDirection="left">
              <DrawerTrigger
                data-js-only=""
                className={`${buttonVariants({ variant: "ghost", size: "icon", className: "rounded-full xl:hidden" })}`}
                aria-label="打开导航菜单"
              >
                <Menu className="size-5" aria-hidden="true" />
              </DrawerTrigger>
              <DrawerPortal>
                <DrawerContent className="data-[swipe-axis=x]:[--drawer-content-width:min(85vw,20rem)] data-[swipe-axis=x]:sm:[--drawer-content-width:20rem]">
                  <DrawerHeader className="relative">
                    <DrawerTitle>{bootstrap.site.title}</DrawerTitle>
                    <DrawerDescription>站内导航</DrawerDescription>
                    <DrawerClose
                      className={buttonVariants({
                        variant: "ghost",
                        size: "icon",
                        className: "absolute top-2 right-2 rounded-full",
                      })}
                      aria-label="关闭导航菜单"
                    >
                      <X className="size-5" aria-hidden="true" />
                    </DrawerClose>
                  </DrawerHeader>
                  <nav
                    className="flex flex-col gap-1 overflow-y-auto p-4"
                    aria-label="移动站内导航"
                  >
                    {items.map(({ href, label, icon: Icon }) => (
                      <Link
                        key={href}
                        href={href}
                        prefetch={false}
                        onClick={() => setOpen(false)}
                        aria-current={isActive(href) ? "page" : undefined}
                        className={`flex min-h-12 items-center gap-3 rounded-xl px-4 py-3 text-sm ${isActive(href) ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted"}`}
                      >
                        <PendingIcon icon={Icon} className="size-5" />
                        {label}
                      </Link>
                    ))}
                  </nav>
                  <DrawerFooter className="grid grid-cols-2">
                    <ButtonLink
                      href="/search"
                      variant="outline"
                      className="flex-1"
                      onClick={() => setOpen(false)}
                    >
                      <Search className="size-4" aria-hidden="true" />
                      搜索
                    </ButtonLink>
                    <ButtonLink
                      href={entry.href}
                      className="flex-1"
                      onClick={() => setOpen(false)}
                    >
                      <LogIn className="size-4" aria-hidden="true" />
                      {entry.drawerLabel}
                    </ButtonLink>
                    {/* 窄屏的退出入口在后台里；窄屏的人未必会进后台，所以抽屉里也给一个。 */}
                    {bootstrap.authenticated && (
                      <LogoutButton variant="outline" className="col-span-2">
                        退出
                      </LogoutButton>
                    )}
                  </DrawerFooter>
                </DrawerContent>
              </DrawerPortal>
            </Drawer>
          </div>
        </div>

        {/* 没有脚本时抽屉打不开：把靠脚本工作的控件收起来，顶上这份朴素的链接清单。
            登录入口在窄屏原本放在抽屉里，所以这里也要带上，否则手机上没处可去。 */}
        <noscript>
          <style>{NOSCRIPT_STYLES}</style>
          <nav className="noscript-nav xl:hidden" aria-label="站点栏目">
            {items.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={isActive(href) ? "page" : undefined}
              >
                {label}
              </Link>
            ))}
            <Link href={entry.href}>{entry.label}</Link>
          </nav>
          <p className="noscript-note">
            现在可以正常阅读内容和照片；登录、退出、留言和保存操作需要启用
            JavaScript。
          </p>
        </noscript>

        {/* 天气落到页头下沿：雨 / 雷暴且允许动效时，这里挂出两层往下坠的水珠（纯装饰，样式与门控见 globals.css 的 .weather-ledge）。 */}
        <span className="weather-ledge weather-ledge-header" aria-hidden="true">
          <span className="weather-ledge-flow weather-ledge-drip" />
          <span className="weather-ledge-flow weather-ledge-sheet" />
        </span>
      </header>

      {/* tabIndex=-1 让「跳到主要内容」落地后能把焦点交给正文，键盘用户不必再从页头开始 Tab。
          page-enter 只在软导航时由脚本加上（见上方 effect），给内容一个 6px 的落位。 */}
      <main
        ref={mainRef}
        id="content"
        tabIndex={-1}
        className="flex-1 pb-20 xl:pb-0"
      >
        {children}
      </main>

      <footer className="border-t border-border bg-surface-soft">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-8 text-center text-xs text-muted-foreground sm:px-6">
          {/* 页脚这句不再重复首页的那句：首页说的是「日子慢慢过」，这里收个尾就好。 */}
          <p className="font-serif italic">
            {couple
              ? "这里的每一页，都是我们一起写的。"
              : "记下来的日子，都不会丢。"}
          </p>
          <p>
            © {year} {bootstrap.site.title}
          </p>
          {/* 手机上底栏没有回顶，长页面（列表、照片墙）滚到底只能一路滑回去。
              #top 是 HTML 规定的特殊锚点，没有脚本也能用。 */}
          <a
            href="#top"
            className="mx-auto inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-pink-dark transition-[background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.22,0.61,0.36,1)] hover:bg-accent hover:text-accent-foreground"
          >
            <ArrowUp className="size-4" aria-hidden="true" />
            回到顶部
          </a>
        </div>
      </footer>

      <nav
        aria-label="核心导航"
        data-js-only=""
        className="mobile-core-nav print:hidden"
      >
        {/* 天气落到上沿：雨 / 雷暴且允许动效时，顶边内侧有一层往下淌的水（纯装饰，不拦截点击）。 */}
        <span className="weather-ledge weather-ledge-nav" aria-hidden="true">
          <span className="weather-ledge-flow weather-ledge-runoff" />
        </span>
        {coreItems.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            aria-current={isActive(href) ? "page" : undefined}
            aria-label={coreLabels[href] ?? label}
            onClick={() => setOpen(false)}
          >
            <Icon aria-hidden="true" />
            <span>{coreLabels[href] ?? label}</span>
          </Link>
        ))}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="更多栏目"
        >
          <Menu aria-hidden="true" />
          <span>更多</span>
        </button>
      </nav>
    </div>
  );
}
