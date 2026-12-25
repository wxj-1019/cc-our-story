"use client";

import { PenLine, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import type { CommentCreated } from "@/lib/api-types";
import { clearDraft, loadDraft, saveDraft } from "@/lib/comment-draft";
import { apiSend } from "@/lib/client-api";
import {
  COMMENT_MAX_LENGTH,
  fieldOf,
  validateComment,
  type CommentField,
} from "./comment-validation";

type ReplyTarget = { id: number; name?: string };

type Failure = { message: string; field?: CommentField };

/**
 * 写留言。只给能留言的人渲染：登了录的成员，或者站点允许访客留言。
 *
 * 发失败了内容原地保留（状态就在这个组件里，不会因为报错被清掉）；
 * 写了一半点走了也不丢：内容存在访客自己的浏览器里，回来接着写。
 */
export function CommentForm({
  slug,
  authenticated,
  displayName,
  requireMail,
  replyTo = null,
  replyNames = {},
}: {
  slug: string;
  authenticated: boolean;
  /** 已登录成员在页面上的称呼；个人模式下是空的。 */
  displayName: string;
  requireMail: boolean;
  /** 地址里带的回复对象（/moments/x?replyTo=3#respond），没有脚本时靠它进入回复状态。 */
  replyTo?: ReplyTarget | null;
  /** 每条留言是谁写的，按 id 查：点「回复」时表单好写出「回复 @谁」。 */
  replyNames?: Record<number, string>;
}) {
  const router = useRouter();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const authorInput = useRef<HTMLInputElement>(null);
  const mailInput = useRef<HTMLInputElement>(null);

  const [author, setAuthor] = useState("");
  const [mail, setMail] = useState("");
  const [website, setWebsite] = useState("");
  const [text, setText] = useState("");
  const [reply, setReply] = useState<ReplyTarget | null>(replyTo);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** 从浏览器里找回了一份没发出去的草稿。 */
  const [restored, setRestored] = useState(false);
  const [ready, setReady] = useState(false);

  // 草稿在浏览器的本地存储里，服务端渲染时读不到：挂载之后再填回去，
  // 这样水合前后输出一致，不会出现对不上的警告。
  useEffect(() => {
    const draft = loadDraft(slug);
    const timer = window.setTimeout(() => {
      if (draft) {
        setText(draft.text);
        setReply(
          (current) =>
            current ?? (draft.replyTo ? { id: draft.replyTo } : current),
        );
        setRestored(true);
      }
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [slug]);

  useEffect(() => {
    if (!ready) return;
    if (text.trim() === "" && reply === null) clearDraft(slug);
    else saveDraft(slug, { text, replyTo: reply?.id ?? null });
  }, [ready, slug, text, reply]);

  // 点「回复」不离开页面：在捕获阶段把链接的点击拦下来，只改表单的状态。
  useEffect(() => {
    const intercept = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.(
        "a[data-reply-to]",
      );
      if (!anchor) return;
      event.preventDefault();
      event.stopPropagation();

      const id = Number(anchor.getAttribute("data-reply-to"));
      if (!Number.isInteger(id) || id <= 0) return;
      setReply({
        id,
        name: anchor.getAttribute("data-reply-name") ?? undefined,
      });
      setFailure(null);
      // 是访客自己点了「回复」：把焦点和视线带到留言框。
      document.getElementById("respond")?.scrollIntoView({ block: "center" });
      textarea.current?.focus({ preventScroll: true });
    };
    document.addEventListener("click", intercept, true);
    return () => document.removeEventListener("click", intercept, true);
  }, []);

  function focusField(field: CommentField) {
    const target =
      field === "text"
        ? textarea.current
        : field === "author"
          ? authorInput.current
          : mailInput.current;
    target?.focus();
    target?.select?.();
  }

  function discard() {
    setText("");
    setReply(null);
    setRestored(false);
    setFailure(null);
    clearDraft(slug);
    textarea.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const problem = validateComment(
      { author, mail, url: website, text },
      { authenticated, requireMail },
    );
    if (problem) {
      setFailure(problem);
      focusField(problem.field);
      return;
    }

    setPending(true);
    setFailure(null);
    try {
      const created = await apiSend<CommentCreated>(
        `/api/v1/moments/${encodeURIComponent(slug)}/comments`,
        {
          replyTo: reply?.id ?? 0,
          author: authenticated ? null : author.trim() || null,
          mail: authenticated ? null : mail.trim() || null,
          url: authenticated ? null : website.trim() || null,
          text,
        },
      );

      setText("");
      setReply(null);
      setRestored(false);
      clearDraft(slug);
      toast.success("留言已发表");
      // 留言列表是服务端渲染的：让 Next 重新取一遍，新留言才出现在里面。
      router.refresh();
      focusWhenListed(created.id);
    } catch (error) {
      // 内容一样都没动：访客改一改再发就行。
      const message =
        error instanceof ApiError ? error.message : GENERIC_ERROR_MESSAGE;
      setFailure({
        message,
        field:
          error instanceof ApiError && error.status === 422
            ? fieldOf(message)
            : undefined,
      });
    } finally {
      setPending(false);
    }
  }

  /** 新留言要等刷新后才在页面里。每一帧找一次，找到了就把焦点交给它。 */
  function focusWhenListed(id: number) {
    const started = performance.now();
    const attempt = () => {
      const target = document.getElementById(`comment-${id}`);
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center" });
        return;
      }
      if (performance.now() - started < 6000)
        window.requestAnimationFrame(attempt);
    };
    window.requestAnimationFrame(attempt);
  }

  const invalid = (field: CommentField) => failure?.field === field;
  const left = COMMENT_MAX_LENGTH - text.length;
  // 「回复谁」的名字：链接上带的优先，其次到留言清单里查（比如从草稿里找回的回复对象）。
  const replyName = reply ? (reply.name ?? replyNames[reply.id]) : undefined;
  const heading = reply
    ? replyName
      ? `回复 @${replyName}`
      : "回复这条留言"
    : "写下想说的话";

  return (
    // data-js-only：没有脚本时整个表单收起来（页头里有一条只在禁用脚本时生效的样式），提示改由旁边的 noscript 给。
    <form
      data-js-only=""
      onSubmit={submit}
      noValidate
      aria-labelledby="respond-title"
      className="mt-5 text-left"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="respond-title"
          className="inline-flex items-center gap-2 font-serif text-xl"
        >
          <PenLine className="size-4 text-pink" aria-hidden="true" />
          {heading}
        </h3>
        {reply && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rounded-full"
            onClick={() => {
              setReply(null);
              textarea.current?.focus();
            }}
          >
            <X className="size-4" aria-hidden="true" />
            取消回复
          </Button>
        )}
      </div>

      {authenticated ? (
        displayName && (
          <p className="mt-2 text-sm text-muted-foreground">
            正在以 <strong className="text-foreground">{displayName}</strong>{" "}
            的身份留言。
          </p>
        )
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="comment-author">
              名字<span aria-hidden="true">*</span>
            </Label>
            <Input
              ref={authorInput}
              id="comment-author"
              name="author"
              autoComplete="name"
              maxLength={32}
              placeholder="怎么称呼你"
              value={author}
              onChange={(event) => setAuthor(event.target.value)}
              aria-required="true"
              aria-invalid={invalid("author") || undefined}
              aria-describedby={
                invalid("author") ? "comment-failure" : undefined
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="comment-mail">
              邮箱{requireMail && <span aria-hidden="true">*</span>}
            </Label>
            <Input
              ref={mailInput}
              id="comment-mail"
              name="mail"
              type="email"
              autoComplete="email"
              maxLength={120}
              placeholder="仅用于识别，不会公开"
              value={mail}
              onChange={(event) => setMail(event.target.value)}
              aria-required={requireMail || undefined}
              aria-invalid={invalid("mail") || undefined}
              aria-describedby={invalid("mail") ? "comment-failure" : undefined}
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="comment-url">个人网站</Label>
            <Input
              id="comment-url"
              name="url"
              type="url"
              autoComplete="url"
              maxLength={200}
              placeholder="https://（选填）"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-1.5">
        <div className="flex items-end justify-between gap-3">
          <Label htmlFor="comment-text">
            留言内容<span aria-hidden="true">*</span>
          </Label>
          {/* 快写满了才提醒还剩多少，平时不占地方。 */}
          <span className="text-xs text-muted-foreground tabular-nums">
            {left <= 200
              ? left >= 0
                ? `还能写 ${left} 字`
                : `超出了 ${-left} 字`
              : ""}
          </span>
        </div>
        <Textarea
          ref={textarea}
          id="comment-text"
          name="text"
          rows={5}
          maxLength={COMMENT_MAX_LENGTH + 100}
          placeholder="把此刻想说的话留在这里…"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-required="true"
          aria-invalid={invalid("text") || undefined}
          aria-describedby={
            [
              invalid("text") ? "comment-failure" : "",
              restored ? "comment-restored" : "",
            ]
              .filter(Boolean)
              .join(" ") || undefined
          }
          className="min-h-32 resize-y rounded-xl px-3 py-2.5 leading-relaxed"
        />
      </div>

      {restored && (
        <p
          id="comment-restored"
          className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
        >
          已找回上次没发出去的内容。
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="rounded-full"
            onClick={discard}
          >
            清空
          </Button>
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          你们的每一句话，都会被认真收藏。
        </p>
        {/* 提交期间输入框不禁用：禁用着的元素收不到焦点，失败后焦点就没法交还给它。 */}
        <Button type="submit" disabled={pending} className="rounded-full">
          {pending ? "正在发表…" : "留下这句话"}
        </Button>
      </div>

      {failure && (
        <p
          id="comment-failure"
          role="alert"
          className="mt-3 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {failure.message}
          <span className="text-muted-foreground">
            {" "}
            内容还在，改一改再发就好。
          </span>
        </p>
      )}
    </form>
  );
}
