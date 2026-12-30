import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./confirm-dialog";

function Harness({ confirm }: { confirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("还没动");

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        删除这篇记录
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="删除这篇记录？"
        description="删了就找不回来了，留言也会一起没了。"
        confirmText="删除"
        tone="destructive"
        busy={busy}
        busyText="正在删除…"
        onConfirm={async () => {
          setBusy(true);
          // 调用方自己接住失败：确认框不管请求，只管问一句。
          try {
            await confirm();
            setOpen(false);
            setResult("删掉了");
          } catch {
            setResult("没删成，再试一次");
          } finally {
            setBusy(false);
          }
        }}
      />
      <output>{result}</output>
    </>
  );
}

const dialog = () => screen.getByRole("dialog");

describe("ConfirmDialog", () => {
  it("关着的时候页面上没有对话框", () => {
    render(<Harness confirm={async () => {}} />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("打开后说清楚要做什么、后果是什么", async () => {
    render(<Harness confirm={async () => {}} />);

    await userEvent.click(screen.getByRole("button", { name: "删除这篇记录" }));

    expect(dialog()).toHaveAccessibleName("删除这篇记录？");
    expect(dialog()).toHaveTextContent("删了就找不回来了，留言也会一起没了。");
    expect(
      await screen.findByRole("button", { name: "删除" }),
    ).toBeInTheDocument();
  });

  it("小高度设备上弹窗限制在视口内，由弹窗自己纵向滚动", async () => {
    render(<Harness confirm={async () => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "删除这篇记录" }));

    expect(dialog()).toHaveClass("max-h-[calc(100dvh-2rem)]");
    expect(dialog()).toHaveClass("overflow-y-auto");
    expect(dialog()).toHaveClass("overscroll-contain");
  });

  it("「取消」关掉对话框，什么也不做，焦点回到刚才点的那个按钮上", async () => {
    const confirm = vi.fn(async () => {});
    render(<Harness confirm={confirm} />);
    await userEvent.click(screen.getByRole("button", { name: "删除这篇记录" }));

    await userEvent.click(await screen.findByRole("button", { name: "取消" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByText("还没动")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除这篇记录" })).toHaveFocus();
  });

  it("按 Esc 也是取消", async () => {
    const confirm = vi.fn(async () => {});
    render(<Harness confirm={confirm} />);
    await userEvent.click(screen.getByRole("button", { name: "删除这篇记录" }));
    await screen.findByRole("dialog");

    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(confirm).not.toHaveBeenCalled();
  });

  it("确认之后才真的去做；忙的时候按钮禁用并说明在做什么，也关不掉", async () => {
    let finish: () => void = () => {};
    const confirm = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    render(<Harness confirm={confirm} />);
    await userEvent.click(screen.getByRole("button", { name: "删除这篇记录" }));

    await userEvent.click(await screen.findByRole("button", { name: "删除" }));

    expect(confirm).toHaveBeenCalledTimes(1);
    const busyButton = screen.getByRole("button", { name: "正在删除…" });
    expect(busyButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
    // 忙的时候按 Esc 不关。
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await act(async () => {
      finish();
    });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("删掉了")).toBeInTheDocument();
  });

  it("确认失败时对话框还开着，访客可以再试", async () => {
    const confirm = vi.fn(async () => {
      throw new Error("network");
    });
    render(<Harness confirm={confirm} />);
    await userEvent.click(screen.getByRole("button", { name: "删除这篇记录" }));
    await userEvent.click(await screen.findByRole("button", { name: "删除" }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "删除" })).toBeEnabled(),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("没删成，再试一次")).toBeInTheDocument();
  });

  it("不危险的确认用普通的按钮颜色", async () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="保存修改？"
        description="会把这一篇覆盖掉。"
        onConfirm={() => {}}
      />,
    );

    const button = await screen.findByRole("button", { name: "确定" });
    expect(button).not.toHaveClass("bg-destructive/10");
    expect(button).toHaveClass("bg-primary");
  });
});
