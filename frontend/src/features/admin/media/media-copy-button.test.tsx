import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MediaCopyButton } from "./media-copy-button";

const originalClipboard = Object.getOwnPropertyDescriptor(
  navigator,
  "clipboard",
);

function clipboardWith(writeText?: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: writeText ? { writeText } : undefined,
  });
}

afterEach(() => {
  if (originalClipboard) {
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

describe("MediaCopyButton", () => {
  it("复制图片地址，给出成功反馈并保留按钮焦点", async () => {
    const writeText = vi.fn(async () => {});
    clipboardWith(writeText);
    render(<MediaCopyButton url="/uploads/2026/sea.jpg" />);
    const button = screen.getByRole("button", { name: "复制地址" });

    await userEvent.click(button);

    expect(writeText).toHaveBeenCalledWith("/uploads/2026/sea.jpg");
    expect(await screen.findByText("地址已复制。")).toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("浏览器拒绝复制时给出手动复制的办法，焦点不丢", async () => {
    const writeText = vi.fn(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    clipboardWith(writeText);
    render(<MediaCopyButton url="/uploads/2026/sea.jpg" />);
    const button = screen.getByRole("button", { name: "复制地址" });

    await userEvent.click(button);

    expect(
      await screen.findByText("复制失败，请打开原图后复制地址。"),
    ).toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("Clipboard 不可用时说明原因，不发起复制", async () => {
    clipboardWith();
    render(<MediaCopyButton url="/uploads/2026/sea.jpg" />);
    const button = screen.getByRole("button", { name: "复制地址" });

    await userEvent.click(button);

    expect(
      await screen.findByText(
        "当前浏览器不支持自动复制，请打开原图后复制地址。",
      ),
    ).toBeInTheDocument();
    expect(button).toHaveFocus();
  });
});
