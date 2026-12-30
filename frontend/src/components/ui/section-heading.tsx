import { ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { cn } from "cn";

/**
 * 区块标题：一行英文小字、一个二级标题，标题下面可以跟一句说明；右边留给「查看全部」这类入口。
 * 说明跟在标题下面而不是甩到最右边：容器宽的时候，甩到右边的说明和标题之间会隔出一大段空白。
 */
export function SectionHeading({
  id,
  kicker,
  title,
  note,
  more,
  className,
  tabIndex,
}: {
  id: string;
  kicker: string;
  title: string;
  note?: string;
  more?: { href: string; label: string };
  className?: string;
  tabIndex?: number;
}) {
  return (
    <div
      className={cn(
        "mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3",
        className,
      )}
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold tracking-[0.28em] text-pink-dark">
          {kicker}
        </p>
        <h2
          id={id}
          tabIndex={tabIndex}
          className="mt-2 font-serif text-2xl leading-tight sm:text-3xl"
        >
          {title}
        </h2>
        {note && (
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">{note}</p>
        )}
      </div>
      {more && (
        // 用 ButtonLink 而不是裸 Link：它带 data-slot="button"，手机上会被兜底到 44px 的触控高度。
        <ButtonLink
          href={more.href}
          variant="ghost"
          size="sm"
          className="rounded-full text-pink-dark"
        >
          {more.label}
          <ArrowRight className="size-4" aria-hidden="true" />
        </ButtonLink>
      )}
    </div>
  );
}
