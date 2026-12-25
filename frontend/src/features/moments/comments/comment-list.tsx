import { CornerDownRight } from "lucide-react";
import type { CommentNode } from "@/lib/api-types";
import { cn } from "cn";
import { safeWebsite } from "./comment-validation";

/** 回复先露出来这几条，多出来的折起来；和旧版一致。 */
const REPLY_PREVIEW = 3;

/** 按称呼算出来的文字头像配色；0 号留给站主，是另一种渐变。 */
const TONES = [
  "",
  "linear-gradient(145deg,#dd8098,#efaf9f)",
  "linear-gradient(145deg,#7893b4,#a6c0d4)",
  "linear-gradient(145deg,#7fae91,#b0cca4)",
  "linear-gradient(145deg,#9d8cc4,#c3aeda)",
  "linear-gradient(145deg,#cd9a6c,#e3bd8f)",
  "linear-gradient(145deg,#c2809b,#dfacba)",
];

function Avatar({ node, reply }: { node: CommentNode; reply: boolean }) {
  const size = reply
    ? "size-7 text-xs"
    : "size-10 text-sm sm:size-11 sm:text-base";
  const src = node.avatarUrl ?? "";
  if (src) {
    // 头像是装饰：名字就写在旁边。
    return (
      // eslint-disable-next-line @next/next/no-img-element -- 站主头像要带 Cookie，不能走图片优化器
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        className={`${size} shrink-0 rounded-full object-cover`}
      />
    );
  }

  const tone = node.avatarTone ?? 1;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold text-white",
        size,
      )}
      style={{
        background: node.isOwner
          ? "linear-gradient(145deg,var(--pink),#eda58f)"
          : (TONES[tone] ?? TONES[1]),
      }}
    >
      {node.initial || "?"}
    </span>
  );
}

/** 接口给的是站点时区下的时间、不带时区标记：原样显示，不经过浏览器再换算一遍。 */
function stamp(createdAt: string | undefined): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(createdAt ?? "");
  return match ? `${match[1]} ${match[2]}` : "";
}

function CommentItem({
  node,
  slug,
  reply = false,
}: {
  node: CommentNode;
  slug: string;
  /** 是不是挂在别人下面的回复：排得紧一些，不显示年份。 */
  reply?: boolean;
}) {
  const id = node.id ?? 0;
  const name = node.authorName ?? "";
  const created = stamp(node.createdAt);
  const website = safeWebsite(node.authorUrl);
  const replies = node.replies ?? [];
  const folded =
    !reply && replies.length > REPLY_PREVIEW
      ? replies.length - REPLY_PREVIEW
      : 0;

  return (
    // tabIndex=-1：刚发表的留言落地后把焦点交给它，键盘和读屏用户不用自己找。
    <li
      id={`comment-${id}`}
      tabIndex={-1}
      className={cn(
        "rounded-2xl border border-border p-4 shadow-card-sm sm:p-5",
        reply ? "bg-surface-soft" : "bg-card",
      )}
    >
      <div className="flex gap-3">
        <Avatar node={node} reply={reply} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <cite className="font-bold text-foreground not-italic">
              {website ? (
                <a
                  href={website}
                  target="_blank"
                  rel="nofollow noopener noreferrer"
                  className="hover:text-pink-dark hover:underline"
                >
                  {name}
                </a>
              ) : (
                name
              )}
            </cite>
            {node.isAuthor && (
              <span className="rounded-full bg-pink px-2 py-0.5 text-[0.68rem] font-semibold text-white">
                作者
              </span>
            )}
            {node.isAtmosphere && (
              <span
                title="来自氛围组"
                className="rounded-full bg-surface-muted px-2 py-0.5 text-[0.68rem] font-semibold text-foreground"
              >
                朋友
              </span>
            )}
            {created && (
              <time dateTime={created.replace(" ", "T")} title={created}>
                {reply ? created.slice(5) : created}
              </time>
            )}
          </p>

          {node.replyToName && (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <CornerDownRight className="size-3.5" aria-hidden="true" />
              回复
              <a
                href={`#comment-${node.replyToId ?? ""}`}
                className="text-pink-dark hover:underline"
              >
                @{node.replyToName}
              </a>
            </p>
          )}

          {/* 正文由后端转义、按空行分段后才发过来，这里原样输出。 */}
          <div
            className="article-body mt-2 text-[0.95rem] leading-relaxed [&>*+*]:mt-1.5"
            dangerouslySetInnerHTML={{ __html: node.contentHtml ?? "" }}
          />

          <p className="mt-3 flex gap-4 text-xs">
            {/* 没有脚本时这就是普通链接：带着 replyTo 重新打开本页，表单落在回复状态。
                有脚本时表单会拦下这次点击（见 CommentForm），不离开页面。 */}
            <a
              href={`/moments/${slug}?replyTo=${id}#respond`}
              data-reply-to={id}
              data-reply-name={name}
              aria-label={`回复 ${name}`}
              className="inline-flex min-h-11 items-center gap-1 text-muted-foreground hover:text-foreground"
            >
              回复
            </a>
            <a
              href={`#comment-${id}`}
              aria-label={`${name} 这条留言的链接`}
              className="inline-flex min-h-11 items-center gap-1 text-muted-foreground hover:text-foreground"
            >
              链接
            </a>
          </p>
        </div>
      </div>

      {!reply && replies.length > 0 && (
        <ol className="mt-3 space-y-2 border-l-2 border-pink/30 pl-3 sm:ml-5 sm:pl-4">
          {(folded > 0 ? replies.slice(0, REPLY_PREVIEW) : replies).map(
            (item) =>
              item && (
                <CommentItem key={item.id ?? 0} node={item} slug={slug} reply />
              ),
          )}
          {folded > 0 && (
            <li>
              {/* 用 details 折叠：不依赖脚本。 */}
              <details className="group rounded-xl border border-dashed border-border px-4 py-2 text-sm">
                <summary className="min-h-11 cursor-pointer list-none leading-11 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">
                    展开 {folded} 条回复
                  </span>
                  <span className="hidden group-open:inline">收起回复</span>
                </summary>
                <ol className="mt-2 space-y-2 pb-1">
                  {replies
                    .slice(REPLY_PREVIEW)
                    .map(
                      (item) =>
                        item && (
                          <CommentItem
                            key={item.id ?? 0}
                            node={item}
                            slug={slug}
                            reply
                          />
                        ),
                    )}
                </ol>
              </details>
            </li>
          )}
        </ol>
      )}
    </li>
  );
}

/** 全部留言。接口给的是两层：顶层留言，和挂在它下面的回复（更深的回复也拍平在这一层）。 */
export function CommentList({
  items,
  slug,
}: {
  items: CommentNode[];
  slug: string;
}) {
  return (
    <ol className="mt-8 space-y-4">
      {items.map(
        (node) =>
          node && <CommentItem key={node.id ?? 0} node={node} slug={slug} />,
      )}
    </ol>
  );
}
