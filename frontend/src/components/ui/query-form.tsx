"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";

type QueryFormProps = Omit<
  ComponentProps<"form">,
  "action" | "method" | "onSubmit"
> & {
  /** 提交去哪：没有筛选条件时就是这个地址本身。 */
  basePath: string;
};

/**
 * 一张靠地址参数工作的 GET 表单（筛选、切换月份）。
 *
 * 没有脚本时它就是一张普通的表单，照样能提交，只是地址里会多出几个空的参数（后端当没给）。
 * 有脚本时拦下提交，只带着有值的项去 basePath：地址干净，页面也不滚回顶部。
 * 不做「一选就跳」：键盘用方向键换选项时每换一个都会跳走，所以一律留一个提交按钮。
 */
export function QueryForm({ basePath, children, ...props }: QueryFormProps) {
  const router = useRouter();

  return (
    <form
      method="get"
      action={basePath}
      {...props}
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams();
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (value !== "") params.set(name, String(value));
        }
        const query = params.toString();
        router.push(query ? `${basePath}?${query}` : basePath, {
          scroll: false,
        });
      }}
    >
      {children}
    </form>
  );
}
