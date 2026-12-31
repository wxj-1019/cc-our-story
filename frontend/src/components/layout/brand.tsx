import Link from "next/link";
import { preload } from "react-dom";
import "./brand.css";

// 标识字「信珺」的字体子集（见 brand.css）：渲染时就预加载，首屏不会先出系统宋体再换字。
const SEAL_FONT = "/fonts/xinjun-seal-700.woff2";

/**
 * 站点入口：左边是固定的「信珺」印章（两个人的名字各取一字），右边是站点名称。
 * 印章不跟着站点名称变；读出来的名称就是看得见的文字，所以不另起 aria-label。
 */
export function Brand({ title }: { title: string }) {
  preload(SEAL_FONT, {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });

  return (
    <Link
      href="/"
      prefetch={false}
      className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl"
    >
      <span className="brand-seal grid size-11 shrink-0 place-items-center rounded-[0.75rem] bg-gradient-to-br from-pink to-pink-dark text-base leading-none font-bold text-primary-foreground">
        <span className="flex flex-col items-center">
          <span>信</span>
          <span>珺</span>
        </span>
      </span>
      <span className="max-w-36 truncate font-serif text-sm font-bold italic sm:max-w-none">
        {title}
      </span>
    </Link>
  );
}
