import { Kicker } from "@/components/ui/kicker";
import { PasswordForm } from "./password-form";
import type { AdminAccountPage } from "@/lib/api-types";

/** 账号：两个人各自的登录名、角色、称呼和最近登录；改自己的口令。 */
export function AdminAccountPageView({ data }: { data: AdminAccountPage }) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>ACCOUNT</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        账号
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        登录名、角色和最近登录都在这里。口令只写不读，不在页面上回显。
      </p>

      {/* 手机上账号是一张张定义列表，长登录名和时间都有完整换行空间。 */}
      <ul aria-label="账号列表" className="mt-8 grid gap-3 sm:hidden">
        {data.accounts.map((account) => (
          <li
            key={account.id}
            className="rounded-2xl border border-border bg-card p-4 shadow-card-sm"
          >
            <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
              <dt className="text-muted-foreground">登录名</dt>
              <dd className="font-medium [overflow-wrap:anywhere]">
                {account.userName}
              </dd>
              <dt className="text-muted-foreground">角色</dt>
              <dd className="[overflow-wrap:anywhere]">
                {account.displayName}
              </dd>
              <dt className="text-muted-foreground">最近登录</dt>
              <dd className="[overflow-wrap:anywhere] text-muted-foreground">
                {account.lastLoginAt ?? "还没登录过"}
              </dd>
            </dl>
          </li>
        ))}
      </ul>

      <table className="mt-8 hidden w-full border-separate border-spacing-y-2 text-sm sm:table">
        <caption className="sr-only">账号列表</caption>
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th scope="col">登录名</th>
            <th scope="col">角色</th>
            <th scope="col">最近登录</th>
          </tr>
        </thead>
        <tbody>
          {data.accounts.map((account) => (
            <tr key={account.id} className="border-b border-border">
              <td className="py-2 pr-4 font-medium [overflow-wrap:anywhere]">
                {account.userName}
              </td>
              <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                {account.displayName}
              </td>
              <td className="py-2 [overflow-wrap:anywhere] text-muted-foreground">
                {account.lastLoginAt ?? "还没登录过"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <PasswordForm />
    </div>
  );
}
