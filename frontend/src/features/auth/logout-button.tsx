"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import type { Ack } from "@/lib/api-types";
import { apiSend } from "@/lib/client-api";
import { toast } from "sonner";

type LogoutButtonProps = Omit<
  ComponentProps<typeof Button>,
  "onClick" | "children"
> & {
  children?: ReactNode;
};

/** 退出登录。成功后回到首页；Cookie 由后端清掉，这里再让 Next 重新取一遍身份。 */
export function LogoutButton({
  children = "退出登录",
  ...props
}: LogoutButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const logout = async () => {
    setPending(true);
    try {
      await apiSend<Ack>("/api/v1/auth/logout", {});
      // 登录后身份变了，页面上所有依赖身份的内容都要重新渲染。
      router.replace("/");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : GENERIC_ERROR_MESSAGE,
      );
      setPending(false);
    }
  };

  return (
    <Button {...props} onClick={logout} disabled={pending || props.disabled}>
      <LogOut className="size-4" aria-hidden="true" />
      {children}
    </Button>
  );
}
