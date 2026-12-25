"use client";

import { CircleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button";

/**
 * 站点页面取数或渲染出错时的兜底。
 *
 * 提示只有一句通用的话：生产环境下 Next 不会把原始报错交给浏览器，
 * 也拿不到后端的状态码，所以这里不按错误类型分情况，服务端输出的和浏览器水合出来的始终一致。
 */
export default function SiteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // 记到控制台方便排查；页面本身不展示原始报错。
    console.error(error);
  }, [error]);

  return (
    <section
      role="alert"
      className="mx-auto flex max-w-7xl flex-col items-center px-4 py-24 text-center sm:px-6"
    >
      <span className="grid size-14 place-items-center rounded-full bg-pink-softer text-pink-dark">
        <CircleAlertIcon className="size-7" aria-hidden="true" />
      </span>
      <h1 className="mt-6 font-serif text-2xl sm:text-3xl">
        这一页暂时没能显示出来
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
        可能是网络不太顺畅，或者服务器开了会儿小差。稍等片刻再试一次。
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button onClick={() => reset()}>再试一次</Button>
        <Link
          href="/"
          prefetch={false}
          className={buttonVariants({ variant: "outline" })}
        >
          回首页
        </Link>
      </div>
    </section>
  );
}
