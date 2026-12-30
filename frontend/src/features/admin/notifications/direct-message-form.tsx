"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";

type DirectMessageResult = { ok: boolean; message: string };

/** 给对方捎一句话，走对方已经开好的推送和邮件渠道。 */
export function DirectMessageForm() {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const result = await apiSend<DirectMessageResult>("/api/push/send", {
        body: text,
      });
      if (result.ok) {
        setBody("");
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
    } catch (cause) {
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-8 rounded-3xl border border-border bg-card p-5 shadow-card-sm"
      data-js-only=""
    >
      <label htmlFor="direct-message" className="font-serif text-xl">
        给对方捎句话
      </label>
      <textarea
        id="direct-message"
        rows={3}
        maxLength={120}
        required
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="现在想对你说……"
        className="mt-3 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus-visible:border-pink focus-visible:ring-2 focus-visible:ring-pink md:text-sm"
      />
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          {body.length}/120，对方开了哪个渠道就送到哪里。
        </span>
        <Button
          type="submit"
          disabled={busy || !body.trim()}
          className="rounded-full"
        >
          {busy ? "正在送达…" : "捎过去"}
        </Button>
      </div>
    </form>
  );
}
