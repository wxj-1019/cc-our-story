"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack } from "@/lib/api-types";

const fieldClass =
  "min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm";

/** 改自己的密码：先验当前密码，两次新密码要一致。 */
export function PasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一样。");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await apiSend<Ack>("/api/v1/admin/account/password", {
        currentPassword,
        newPassword,
        confirmPassword,
      });
      toast.success("密码已经改好了。");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-8 grid max-w-md gap-4"
      data-js-only=""
    >
      <label className="grid gap-1 text-sm">
        当前密码
        <input
          type="password"
          required
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          className={fieldClass}
        />
      </label>
      <div className="grid gap-1 text-sm">
        <label htmlFor="password-new">新密码（至少 8 位）</label>
        <input
          id="password-new"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          aria-describedby="password-new-hint"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          className={fieldClass}
        />
        {/* 只提示不强制：登录接口已经按账号和来源地址限速，别用一眼能猜到的组合就够了。 */}
        <p id="password-new-hint" className="text-xs text-muted-foreground">
          别用生日、手机号这类一眼能猜到的组合；长一点的短语更好记也更难猜。
        </p>
      </div>
      <label className="grid gap-1 text-sm">
        再输一次新密码
        <input
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          className={fieldClass}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={busy} className="rounded-full px-5">
          {busy ? "正在保存…" : "修改密码"}
        </Button>
      </div>
    </form>
  );
}
