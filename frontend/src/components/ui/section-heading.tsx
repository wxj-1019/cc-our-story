import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

/** 区块标题：一行英文小字、一个二级标题，右边可以放一句说明或者「查看全部」的入口。 */
export function SectionHeading({
  id,
  kicker,
  title,
  note,
  more,
  className,
}: {
  id: string;
  kicker: string;
  title: string;
  note?: string;
  more?: { href: string; label: string };
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3",
        className,
      )}
    >
      <div>
        <p className="text-xs font-semibold tracking-[0.28em] text-pink-dark">
          {kicker}
        </p>
        <h2
          id={id}
          className="mt-2 font-serif text-2xl leading-tight sm:text-3xl"
        >
          {title}
        </h2>
      </div>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {more && (
        <Link
          href={more.href}
          prefetch={false}
          className={cn(
            buttonVariants({ variant: "ghost", size: "sm" }),
            "rounded-full text-pink-dark",
          )}
        >
          {more.label}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
