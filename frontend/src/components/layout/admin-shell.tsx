"use client";

import { ExternalLink, Menu, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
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
import { LogoutButton } from "@/features/auth/logout-button";
import {
  adminSections,
  isAdminActive,
  type AdminSection,
} from "@/lib/admin-nav";
import type { BootstrapUser, SitePublic } from "@/lib/api-types";
import { NOSCRIPT_STYLES } from "@/lib/noscript-style";
import { PendingIcon } from "./pending-icon";

const row = (active: boolean) =>
  `flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors ${
    active
      ? "bg-accent font-medium text-accent-foreground"
      : "text-muted-foreground hover:bg-muted hover:text-foreground"
  }`;

/** 一行栏目。还没迁到新前端的只标出来，不给链接。 */
function SectionRow({
  section,
  pathname,
  onNavigate,
}: {
  section: AdminSection;
  pathname: string;
  onNavigate?: () => void;
}) {
  const { href, label, icon: Icon, ready } = section;
  const active = isAdminActive(pathname, href);
  const content = (
    <>
      <PendingIcon icon={Icon} className="size-4.5 shrink-0" />
      <span className="flex-1 truncate">{label}</span>
      {!ready && (
        <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[0.68rem] text-muted-foreground">
          迁移中
        </span>
      )}
    </>
  );

  if (ready) {
    return (
      <Link
        href={href}
        prefetch={false}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={row(active)}
      >
        {content}
      </Link>
    );
  }

  return (
    // 还没迁过来的栏目点开就是 404，所以不给链接；名字照常让读屏读得到。
    <span
      aria-disabled="true"
      title="这一块还在往新前台迁，暂时请回旧后台操作"
      className={`${row(false)} cursor-default`}
    >
      {content}
    </span>
  );
}

function SectionList({
  sections,
  pathname,
  onNavigate,
}: {
  sections: AdminSection[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <ul className="flex flex-col gap-0.5">
      {sections.map((section) => (
        <li key={section.href}>
          <SectionRow
            section={section}
            pathname={pathname}
            onNavigate={onNavigate}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * 后台的外壳：宽屏是左侧一栏导航，窄屏是顶栏加一个从侧面拉出来的抽屉。
 * 能不能进后台由路由布局（app/admin/layout.tsx）在取数之前就定好，这里只管长什么样。
 */
export function AdminShell({
  site,
  user,
  children,
}: {
  site: SitePublic;
  user: BootstrapUser;
  children: ReactNode;
}) {
  // usePathname 在预渲染兜底等场景下返回 null，不能直接拿来比较。
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const sections = adminSections(site.personalMode);
  // 个人模式下接口不给双人称呼，那就退回登录名。
  const name = user.displayName || user.userName;

  return (
    <div className="admin-weather-shell flex min-h-dvh">
      <a href="#content" className="skip-link">
        跳到主要内容
      </a>

      {/* 宽屏：左侧一栏，自己在原地不动。 */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-border bg-surface-soft lg:flex">
        <div className="flex items-center gap-2 px-4 pt-4">
          <Brand title={site.title} />
          <span className="rounded-full bg-pink-softer px-2 py-0.5 text-[0.68rem] font-semibold text-accent-foreground">
            后台
          </span>
        </div>
        <nav aria-label="后台导航" className="flex-1 overflow-y-auto p-3">
          <SectionList sections={sections} pathname={pathname} />
        </nav>
        <div className="flex flex-col gap-2 border-t border-border p-3">
          <p className="flex items-center gap-2 px-3 py-1 text-xs text-muted-foreground">
            <UserRound className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">
              以 <strong className="font-medium text-foreground">{name}</strong>{" "}
              的身份登录
            </span>
          </p>
          <div className="flex items-center gap-1">
            <ButtonLink
              href="/"
              variant="ghost"
              className="flex-1 justify-start rounded-full px-3"
            >
              <ExternalLink className="size-4" aria-hidden="true" />
              查看站点
            </ButtonLink>
            <span data-js-only="">
              <ThemeToggle />
            </span>
          </div>
          <span data-js-only="">
            <LogoutButton variant="outline" className="w-full rounded-full" />
          </span>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* 窄屏：顶栏 + 抽屉。 */}
        <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl lg:hidden">
          <div className="flex h-18 items-center gap-2 px-4">
            <Brand title={site.title} />
            <span className="ml-auto flex items-center gap-1">
              <span data-js-only="">
                <ThemeToggle />
              </span>
              <Drawer open={open} onOpenChange={setOpen} swipeDirection="left">
                <DrawerTrigger
                  data-js-only=""
                  className={buttonVariants({
                    variant: "ghost",
                    size: "icon",
                    className: "rounded-full",
                  })}
                  aria-label="打开后台导航"
                >
                  <Menu className="size-5" aria-hidden="true" />
                </DrawerTrigger>
                <DrawerPortal>
                  <DrawerContent className="data-[swipe-axis=x]:[--drawer-content-width:min(85vw,20rem)] data-[swipe-axis=x]:sm:[--drawer-content-width:20rem]">
                    <DrawerHeader className="relative">
                      <DrawerTitle>后台</DrawerTitle>
                      <DrawerDescription>
                        以 {name} 的身份登录
                      </DrawerDescription>
                      <DrawerClose
                        className={buttonVariants({
                          variant: "ghost",
                          size: "icon",
                          className: "absolute top-2 right-2 rounded-full",
                        })}
                        aria-label="关闭后台导航"
                      >
                        <X className="size-5" aria-hidden="true" />
                      </DrawerClose>
                    </DrawerHeader>
                    <nav
                      aria-label="后台导航"
                      className="flex-1 overflow-y-auto p-3"
                    >
                      <SectionList
                        sections={sections}
                        pathname={pathname}
                        onNavigate={() => setOpen(false)}
                      />
                    </nav>
                    <DrawerFooter className="flex-row">
                      <ButtonLink
                        href="/"
                        variant="outline"
                        className="flex-1"
                        onClick={() => setOpen(false)}
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                        查看站点
                      </ButtonLink>
                      <LogoutButton variant="outline" className="flex-1" />
                    </DrawerFooter>
                  </DrawerContent>
                </DrawerPortal>
              </Drawer>
            </span>
          </div>

          {/* 没有脚本时抽屉打不开：把靠脚本工作的控件收起来，顶上给一份朴素的栏目清单。 */}
          <noscript>
            <style>{NOSCRIPT_STYLES}</style>
            <nav className="noscript-nav" aria-label="后台栏目">
              {sections
                .filter((section) => section.ready)
                .map((section) => (
                  <Link
                    key={section.href}
                    href={section.href}
                    aria-current={
                      isAdminActive(pathname, section.href) ? "page" : undefined
                    }
                  >
                    {section.label}
                  </Link>
                ))}
              <Link href="/">返回站点</Link>
            </nav>
            <p className="noscript-note">
              现在可以查看后台；保存、上传和退出登录需要启用 JavaScript。
            </p>
          </noscript>
        </header>

        {/* tabIndex=-1 让「跳到主要内容」落地后能把焦点交给正文。 */}
        <main id="content" tabIndex={-1} className="flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
