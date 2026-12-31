import Link from "next/link";
import { BrandSeal } from "./brand-seal";

/**
 * 站点入口：左边是固定的「信珺」印章（两个人的名字各取一字），右边是站点名称。
 * 印章不跟着站点名称变；读出来的名称就是看得见的文字（印章是矢量图，所以用隐藏文字补上「信珺」），不另起 aria-label。
 */
export function Brand({ title }: { title: string }) {
  return (
    <Link
      href="/"
      prefetch={false}
      className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl"
    >
      <BrandSeal className="size-12 shrink-0 text-primary" />
      <span className="sr-only">信珺</span>
      <span className="max-w-36 truncate font-serif text-sm font-bold italic sm:max-w-none">
        {title}
      </span>
    </Link>
  );
}
