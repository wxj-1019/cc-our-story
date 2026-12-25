import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

type ButtonLinkProps = Omit<
  ComponentProps<typeof Link>,
  "className" | "children"
> &
  VariantProps<typeof buttonVariants> & {
    className?: string;
    children: ReactNode;
  };

/**
 * 样式是按钮、语义是链接：用在“去某个页面”，而不是“触发一个动作”。
 *
 * 只借用按钮的样式类，渲染出来就是一个普通的 <a>。
 * 不用 Base UI 的 Button 配 render：那套要么按 <button> 处理链接，
 * 要么在 nativeButton={false} 时给链接加上 role="button"，读屏会把它念成按钮。
 */
export function ButtonLink({
  variant = "default",
  size = "default",
  className,
  prefetch = false,
  children,
  ...props
}: ButtonLinkProps) {
  return (
    <Link
      data-slot="button"
      prefetch={prefetch}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {children}
    </Link>
  );
}
