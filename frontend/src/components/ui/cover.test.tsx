import { fireEvent, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cover } from "./cover";

function stubComplete(value: boolean) {
  return vi
    .spyOn(HTMLImageElement.prototype, "complete", "get")
    .mockReturnValue(value);
}

describe("Cover 照片浮现", () => {
  afterEach(() => vi.restoreAllMocks());

  it("服务端渲染的标记里没有加载状态：关掉脚本的人看到的图片照常显示", () => {
    const html = renderToStaticMarkup(<Cover src="/media/a.jpg" alt="海" />);

    expect(html).toContain('src="/media/a.jpg"');
    expect(html).not.toContain("data-cover");
  });

  it("图还没到先隐着，到了标 ready 播一次浮现", () => {
    stubComplete(false);
    const { container } = render(<Cover src="/media/a.jpg" alt="海" />);
    const img = container.querySelector("img");

    expect(img).toHaveAttribute("data-cover", "pending");
    fireEvent.load(img!);
    expect(img).toHaveAttribute("data-cover", "ready");
    // 已经浮现过就不再变，重渲染也不会再播。
    fireEvent.load(img!);
    expect(img).toHaveAttribute("data-cover", "ready");
  });

  it("脚本跑的时候图已经在了：标 done、不播，免得整页图片水合后又闪一遍", () => {
    stubComplete(true);
    const { container } = render(<Cover src="/media/a.jpg" alt="海" />);
    const img = container.querySelector("img");

    expect(img).toHaveAttribute("data-cover", "done");
    fireEvent.load(img!);
    expect(img).toHaveAttribute("data-cover", "done");
  });

  it("换了图之后重新等：新图没到再隐着，到了再浮现", () => {
    stubComplete(false);
    const { container, rerender } = render(
      <Cover src="/media/a.jpg" alt="海" />,
    );
    const img = container.querySelector("img");
    fireEvent.load(img!);
    expect(img).toHaveAttribute("data-cover", "ready");

    rerender(<Cover src="/media/b.jpg" alt="海" />);
    expect(img).toHaveAttribute("data-cover", "pending");
    fireEvent.load(img!);
    expect(img).toHaveAttribute("data-cover", "ready");
  });

  it("加载失败换成兜底内容，不留隐着的空位", () => {
    stubComplete(false);
    const { container } = render(
      <Cover src="/media/a.jpg" alt="海" fallback="海" />,
    );
    fireEvent.error(container.querySelector("img")!);

    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("海");
  });
});
