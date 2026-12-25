import { redirect } from "next/navigation";
import { LoginForm } from "@/features/auth/login-form";
import { getBootstrap } from "@/lib/api";
import { safeReturnUrl } from "@/lib/return-url";

export const metadata = { title: "登录" };

type LoginPageProps = {
  searchParams: Promise<{ returnUrl?: string | string[] }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { returnUrl } = await searchParams;
  const target = safeReturnUrl(returnUrl);

  // 已经登录的人再打开登录页：直接送去要去的地方。
  if ((await getBootstrap()).authenticated) redirect(target);

  return <LoginForm returnUrl={target} />;
}
