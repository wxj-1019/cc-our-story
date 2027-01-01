import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { House, Loader2 } from "lucide-react";

// 这个组件只关心 useLinkStatus 的结果；链接本身怎么导航不在这里测。
vi.mock("next/link", () => ({ useLinkStatus: vi.fn() }));

import { useLinkStatus } from "next/link";
import { PendingIcon, PendingText } from "./pending-icon";

const status = vi.mocked(useLinkStatus);

afterEach(() => {
  cleanup();
  status.mockReset();
});

describe("PendingIcon", () => {
  it("平时就是原来的图标，不转", () => {
    status.mockReturnValue({ pending: false });

    render(<PendingIcon icon={House} className="size-4" />);

    const icon = document.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon).not.toHaveClass("animate-spin");
    expect(icon).toHaveClass("size-4");
    expect(icon).toHaveAttribute("aria-hidden", "true");
  });

  it("导航进行中换成转圈的加载图标，尺寸和 aria-hidden 不变", () => {
    status.mockReturnValue({ pending: true });

    render(<PendingIcon icon={House} className="size-4 shrink-0" />);

    const icon = document.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon).toHaveClass("animate-spin", "size-4", "shrink-0");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    // 转圈图标和普通图标确实是两个不同的图形，而不是只多了一个 class。
    const expected = render(<Loader2 />).container.querySelector("svg");
    expect(icon?.innerHTML).toBe(expected?.innerHTML);
  });
});

describe("PendingText", () => {
  it("平时就是普通文字，没有任何标记", () => {
    status.mockReturnValue({ pending: false });

    const { container } = render(<PendingText>点点滴滴</PendingText>);

    const span = container.querySelector("span");
    expect(span).toHaveTextContent("点点滴滴");
    expect(span).not.toHaveAttribute("data-pending");
    expect(span).not.toHaveClass("animate-nav-pulse");
  });

  it("导航进行中文字轻轻呼吸；减少动态的人看到的是静止的文字", () => {
    status.mockReturnValue({ pending: true });

    const { container } = render(<PendingText>点点滴滴</PendingText>);

    const span = container.querySelector("span");
    expect(span).toHaveAttribute("data-pending");
    expect(span).toHaveClass("animate-nav-pulse", "motion-reduce:animate-none");
    expect(span).not.toHaveClass("animate-spin");
  });
});
