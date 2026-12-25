"use client";

import {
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
import { useState, type ReactNode } from "react";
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
  DrawerOverlay,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { LogoutButton } from "@/features/auth/logout-button";
import { NOSCRIPT_STYLES } from "@/lib/noscript-style";
import { useBootstrap } from "@/lib/providers";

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

  const couple = !bootstrap.site.personalMode;
  const items = [
    { href: "/", label: "首页", icon: House },
    { href: "/moments", label: "点点滴滴", icon: Camera },
    { href: "/album", label: "照片墙", icon: ImageIcon },
    ...(couple
      ? [{ href: "/affinity", label: "心有灵犀", icon: Sparkles }]
      : []),
    { href: "/anniversaries", label: "纪念日", icon: CalendarHeart },
    ...(couple
      ? [{ href: "/cycles", label: "花信如期", icon: CalendarDays }]
      : []),
    ...(couple ? [{ href: "/shop", label: "心意商城", icon: Store }] : []),
    { href: "/review", label: "年度回顾", icon: History },
  ];

  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);
  const entry = bootstrap.authenticated
    ? { href: "/admin", label: "管理", drawerLabel: "进入后台" }
    : { href: "/login", label: "登录", drawerLabel: "登录" };

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#content" className="skip-link">
        跳到主要内容
      </a>
      {/* 打印（比如年度回顾存成 PDF）时页头不要：导航、主题、登录入口印在纸上没有意义。 */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 backdrop-blur-xl print:hidden">
        {/* 左中右三栏：导航在窄屏下隐藏，这时只剩两栏；宽屏下中间一栏自动居中，不随两侧宽度差偏移。 */}
        <div className="mx-auto grid h-18 max-w-7xl grid-cols-[1fr_auto] items-center gap-3 px-4 sm:px-6 xl:grid-cols-[1fr_auto_1fr]">
          <Brand title={bootstrap.site.title} />

          <nav
            className="hidden items-center gap-1 rounded-full border border-border bg-background/70 p-1 xl:flex"
            aria-label="站内导航"
          >
            {items.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                prefetch={false}
                aria-current={isActive(href) ? "page" : undefined}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-2 text-xs transition-colors hover:bg-accent hover:text-accent-foreground ${isActive(href) ? "bg-accent text-accent-foreground" : "text-muted-foreground"}`}
              >
                <Icon className="size-4" aria-hidden="true" />
                <span>{label}</span>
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
                <DrawerOverlay className="bg-black/40" />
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
                        <Icon className="size-5" aria-hidden="true" />
                        {label}
                      </Link>
                    ))}
                  </nav>
                  <DrawerFooter className="flex-row">
                    <ButtonLink
                      href="/search"
                      variant="outline"
                      className="flex-1"
                    >
                      <Search className="size-4" aria-hidden="true" />
                      搜索
                    </ButtonLink>
                    <ButtonLink href={entry.href} className="flex-1">
                      <LogIn className="size-4" aria-hidden="true" />
                      {entry.drawerLabel}
                    </ButtonLink>
                    {/* 宽屏的退出入口在后台里；窄屏的人未必会进后台，所以抽屉里也给一个。 */}
                    {bootstrap.authenticated && (
                      <LogoutButton variant="outline" className="flex-1">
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
      </header>

      {/* tabIndex=-1 让「跳到主要内容」落地后能把焦点交给正文，键盘用户不必再从页头开始 Tab。 */}
      <main id="content" tabIndex={-1} className="flex-1">
        {children}
      </main>

      <footer className="border-t border-border bg-surface-soft">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-8 text-center text-xs text-muted-foreground sm:px-6">
          <p className="font-serif italic">
            {couple
              ? "把日子慢慢过，把故事慢慢写。"
              : "把日常留在照片里，也留在时间里。"}
          </p>
          <p>
            © {year} {bootstrap.site.title}
          </p>
        </div>
      </footer>
    </div>
  );
}
