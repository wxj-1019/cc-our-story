import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PasswordForm } from "./password-form";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function stubBackend(reply: { status: number; body: unknown }) {
  const seen: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({
        path,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      const answer =
        path === "/api/v1/me"
          ? { status: 200, body: { ok: true, csrfToken: "token-1" } }
          : reply;
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
      });
    }),
  );
  return seen;
}

beforeEach(() => {
  vi.mocked(toast.success).mockClear();
});

describe("修改密码", () => {
  it("密码框在移动端使用 16px 字号和至少 44px 高度，桌面恢复紧凑字号", () => {
    render(<PasswordForm />);

    for (const label of ["当前密码", "新密码（至少 8 位）", "再输一次新密码"]) {
      expect(screen.getByLabelText(label)).toHaveClass("text-base");
      expect(screen.getByLabelText(label)).toHaveClass("md:text-sm");
      expect(screen.getByLabelText(label)).toHaveClass("min-h-11");
    }
  });

  it("新密码框带着一句怎么选密码的提示，读屏也读得到", () => {
    render(<PasswordForm />);

    expect(
      screen.getByLabelText("新密码（至少 8 位）"),
    ).toHaveAccessibleDescription(/生日.*短语/);
  });

  it("两次新密码不一致时先拦下，不发请求", async () => {
    const seen = stubBackend({ status: 200, body: { ok: true } });
    render(<PasswordForm />);

    await userEvent.type(screen.getByLabelText("当前密码"), "old-password");
    await userEvent.type(
      screen.getByLabelText("新密码（至少 8 位）"),
      "new-password",
    );
    await userEvent.type(
      screen.getByLabelText("再输一次新密码"),
      "different-password",
    );
    await userEvent.click(screen.getByRole("button", { name: "修改密码" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "两次输入的新密码不一样",
    );
    expect(seen).toEqual([]);
  });

  it("保存成功后清空三个输入框", async () => {
    const seen = stubBackend({ status: 200, body: { ok: true } });
    render(<PasswordForm />);

    await userEvent.type(screen.getByLabelText("当前密码"), "old-password");
    await userEvent.type(
      screen.getByLabelText("新密码（至少 8 位）"),
      "new-password",
    );
    await userEvent.type(
      screen.getByLabelText("再输一次新密码"),
      "new-password",
    );
    await userEvent.click(screen.getByRole("button", { name: "修改密码" }));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("密码已经改好了。"),
    );
    expect(seen.find((call) => call.path.endsWith("/password"))?.body).toEqual({
      currentPassword: "old-password",
      newPassword: "new-password",
      confirmPassword: "new-password",
    });
    expect(screen.getByLabelText("当前密码")).toHaveValue("");
    expect(screen.getByLabelText("新密码（至少 8 位）")).toHaveValue("");
    expect(screen.getByLabelText("再输一次新密码")).toHaveValue("");
  });

  it("后端拒绝时保留输入，显示后端的原因", async () => {
    stubBackend({
      status: 400,
      body: { ok: false, message: "当前密码不对。" },
    });
    render(<PasswordForm />);

    await userEvent.type(screen.getByLabelText("当前密码"), "wrong-password");
    await userEvent.type(
      screen.getByLabelText("新密码（至少 8 位）"),
      "new-password",
    );
    await userEvent.type(
      screen.getByLabelText("再输一次新密码"),
      "new-password",
    );
    await userEvent.click(screen.getByRole("button", { name: "修改密码" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("当前密码不对");
    expect(screen.getByLabelText("当前密码")).toHaveValue("wrong-password");
    expect(screen.getByLabelText("新密码（至少 8 位）")).toHaveValue(
      "new-password",
    );
  });
});
