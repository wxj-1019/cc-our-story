"use client";

import type { ReactNode } from "react";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useBootstrap } from "@/lib/providers";

/**
 * 登录这类只做一件事的页面用的简洁外壳：只有站名和配色切换，没有导航和页脚。
 */
export function AuthShell({ children }: { children: ReactNode }) {
  const { site } = useBootstrap();

  return (
    <div className="flex min-h-dvh flex-col bg-surface-soft">
      <a href="#content" className="skip-link">
        跳到主要内容
      </a>
      <header className="mx-auto flex h-18 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Brand title={site.title} />
        <ThemeToggle />
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 py-10"
      >
        {children}
      </main>
    </div>
  );
}
