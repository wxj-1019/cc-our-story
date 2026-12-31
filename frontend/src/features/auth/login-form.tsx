"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ChevronDown, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { LoginResult } from "@/lib/api-types";
import { useBootstrap } from "@/lib/providers";

const schema = z.object({
  userName: z
    .string()
    .trim()
    .min(1, "请填写登录名。")
    .max(32, "登录名不能超过 32 个字符。"),
  password: z.string().min(1, "请填写密码。"),
  rememberMe: z.boolean(),
});

type Values = z.input<typeof schema>;

export function LoginForm({ returnUrl }: { returnUrl: string }) {
  const { site } = useBootstrap();
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setFocus,
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { userName: "", password: "", rememberMe: true },
  });

  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      // 回跳地址交给后端裁定：它只认站内地址，返回的 returnUrl 一定是安全的。
      const result = await apiSend<LoginResult>("/api/v1/auth/login", {
        ...values,
        returnUrl,
      });
      router.replace(result.returnUrl);
      // 根布局里的身份、默认城市和天气也要刷新，Provider 会按新身份校准槽位。
      router.refresh();
    } catch (error) {
      setFailure(
        error instanceof ApiError ? error.message : GENERIC_ERROR_MESSAGE,
      );
      // 多半是密码敲错了，直接把焦点交给密码框。
      setFocus("password");
    }
  });

  const passwordErrorId = "login-password-error";
  const userNameErrorId = "login-user-name-error";

  return (
    <section
      aria-labelledby="login-title"
      className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-card-md sm:p-8"
    >
      <p className="text-xs font-semibold tracking-[0.2em] text-pink-dark">
        OUR STORY
      </p>
      <h1 id="login-title" className="mt-2 font-serif text-2xl italic">
        {site.title}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {site.personalMode
          ? "把日常留在照片里，也留在时间里。"
          : "一个只属于我们的角落，写下相伴的每一天"}
      </p>

      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5">
        {failure && (
          <p
            role="alert"
            className="rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            {failure}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor="login-user-name">登录名</Label>
          <Input
            id="login-user-name"
            autoComplete="username"
            maxLength={32}
            autoFocus
            aria-invalid={errors.userName ? true : undefined}
            aria-describedby={errors.userName ? userNameErrorId : undefined}
            {...register("userName")}
          />
          {errors.userName && (
            <p id={userNameErrorId} className="text-sm text-destructive">
              {errors.userName.message}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="login-password">密码</Label>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              className="pr-12"
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? passwordErrorId : undefined}
              {...register("password")}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute top-0 right-0 rounded-xl"
              aria-label={showPassword ? "隐藏密码" : "显示密码"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((visible) => !visible)}
            >
              {showPassword ? (
                <EyeOff className="size-5" aria-hidden="true" />
              ) : (
                <Eye className="size-5" aria-hidden="true" />
              )}
            </Button>
          </div>
          {errors.password && (
            <p id={passwordErrorId} className="text-sm text-destructive">
              {errors.password.message}
            </p>
          )}
        </div>

        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-pink-dark"
            {...register("rememberMe")}
          />
          三十天内不用再登录
        </label>

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? "正在登录…" : "进入后台"}
        </Button>
      </form>

      <noscript>
        <p className="noscript-note mt-4 rounded-xl">
          登录需要启用 JavaScript。
        </p>
      </noscript>

      {/* 站点没有自助找回：重置只能在服务器上做，这里说清楚去哪里，别让人对着登录框反复试。 */}
      <details className="group mt-3 text-sm text-muted-foreground">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-xl outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-pink">
          <ChevronDown
            className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
          忘记密码？
        </summary>
        <p className="pb-2 text-xs leading-relaxed">
          没有自助找回。需要在服务器上用{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
            --reset-password
          </code>{" "}
          维护命令重置，新密码只打印一次，步骤见 README 的「忘记密码」。
        </p>
      </details>

      <Link
        href="/"
        prefetch={false}
        className="mt-6 inline-flex min-h-11 items-center gap-1.5 rounded-xl text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        回到首页
      </Link>
    </section>
  );
}
