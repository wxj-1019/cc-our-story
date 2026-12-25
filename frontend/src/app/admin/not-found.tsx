import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/** 后台地址对得上、但记录不存在（或者已经被删了）时显示的页面。 */
export default function AdminNotFound() {
  return (
    <section className="mx-auto flex max-w-3xl flex-col items-center px-4 py-20 text-center sm:px-6">
      <p className="text-xs font-semibold tracking-[0.28em] text-pink-dark">
        404
      </p>
      <h1 className="mt-4 font-serif text-3xl leading-tight sm:text-4xl">
        这里什么都没有
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
        这条记录可能已经被删了，也可能地址写错了。
      </p>
      <Link
        href="/admin"
        prefetch={false}
        className={buttonVariants({ className: "mt-8" })}
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        回到总览
      </Link>
    </section>
  );
}
