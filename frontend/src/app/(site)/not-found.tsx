import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/** 地址对得上站点、但内容不存在时显示的页面。 */
export default function NotFound() {
  return (
    <section className="mx-auto flex max-w-7xl flex-col items-center px-4 py-24 text-center sm:px-6">
      <p className="text-xs font-semibold tracking-[0.28em] text-pink-dark">
        404
      </p>
      <h1 className="mt-4 font-serif text-3xl leading-tight sm:text-4xl">
        这里什么都没有
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
        你要找的页面可能被移走了，也可能从来没有过。
      </p>
      <Link
        href="/"
        prefetch={false}
        className={buttonVariants({ className: "mt-8" })}
      >
        回首页
      </Link>
    </section>
  );
}
