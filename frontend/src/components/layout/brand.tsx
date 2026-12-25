import Link from "next/link";

/** 站点名链接：图标上取站名的前两个字，读出来的名称就是看得见的文字。 */
export function Brand({ title }: { title: string }) {
  return (
    <Link
      href="/"
      prefetch={false}
      className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-pink to-pink-dark text-xs font-bold text-white shadow-sm">
        {title.trim().slice(0, 2) || "CC"}
      </span>
      <span className="max-w-36 truncate font-serif text-sm font-bold italic sm:max-w-none">
        {title}
      </span>
    </Link>
  );
}
