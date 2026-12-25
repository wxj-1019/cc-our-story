"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiSend } from "@/lib/client-api";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import type { Ack } from "@/lib/api-types";

/** 解锁后正文从标题下面开始，标题带着这个 id。 */
const TITLE_ID = "moment-title";

/** 上锁的记录：输入密码后解锁。解锁状态由后端写进 Cookie，这里只要让服务端重新取一次数。 */
export function UnlockForm({ slug }: { slug: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const value = password.trim();
    if (!value) {
      setFailure("请输入密码。");
      focusInput();
      return;
    }

    setPending(true);
    setFailure(null);
    try {
      await apiSend<Ack>(`/api/v1/moments/${encodeURIComponent(slug)}/unlock`, {
        protectPassword: value,
      });
      // 表单马上会被正文换掉：先把焦点交给标题，否则键盘用户会掉回页面顶部。
      document.getElementById(TITLE_ID)?.focus();
      setUnlocked(true);
      router.refresh();
    } catch (error) {
      setFailure(
        error instanceof ApiError ? error.message : GENERIC_ERROR_MESSAGE,
      );
      setPending(false);
      focusInput();
    }
  }

  /** 焦点回到密码框，并选中已经输入的内容：多半是密码不对，直接重打，不用先删一遍。 */
  function focusInput() {
    input.current?.focus();
    input.current?.select();
  }

  return (
    // data-js-only：没有脚本时整个表单收起来（页头里有一条只在禁用脚本时生效的样式），提示改由旁边的 noscript 给。
    <form
      data-js-only=""
      onSubmit={submit}
      noValidate
      className="mx-auto mt-5 flex w-full max-w-sm flex-col gap-2.5 text-left"
    >
      <Label htmlFor="unlock-password" className="sr-only">
        密码
      </Label>
      {/* 提交期间输入框不禁用：禁用着的元素收不到焦点，失败后焦点就没法交还给它。 */}
      <Input
        ref={input}
        id="unlock-password"
        name="protectPassword"
        type="password"
        autoComplete="off"
        placeholder="输入密码"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        aria-invalid={failure ? true : undefined}
        aria-describedby={failure ? "unlock-failure" : undefined}
      />
      <Button type="submit" disabled={pending} className="rounded-full">
        {unlocked ? "已解锁" : pending ? "正在解锁…" : "解锁"}
      </Button>
      {unlocked && (
        <p role="status" className="text-center text-sm text-accent-foreground">
          已解锁，正文就在下面。
        </p>
      )}
      {failure && (
        <p
          id="unlock-failure"
          role="alert"
          className="text-center text-sm text-destructive"
        >
          {failure}
        </p>
      )}
    </form>
  );
}
