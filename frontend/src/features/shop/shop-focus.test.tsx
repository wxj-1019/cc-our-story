import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShopFocus } from "./shop-focus";

describe("ShopFocus 深链", () => {
  afterEach(() => {
    document.getElementById("wish-42")?.remove();
  });

  it("滚动到目标心愿、聚焦并短暂高亮", async () => {
    const target = document.createElement("article");
    target.id = "wish-42";
    target.tabIndex = -1;
    target.scrollIntoView = vi.fn();
    document.body.appendChild(target);
    const focus = vi.spyOn(target, "focus");

    render(<ShopFocus focus="42" />);

    await waitFor(() => expect(target.scrollIntoView).toHaveBeenCalled());
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(target).toHaveClass("shop-focus-target");
  });

  it("没有合法的 focus 时不滚动", async () => {
    const target = document.createElement("article");
    target.id = "wish-42";
    target.tabIndex = -1;
    target.scrollIntoView = vi.fn();
    document.body.appendChild(target);

    render(<ShopFocus focus="not-a-number" />);

    expect(target.scrollIntoView).not.toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "这件心愿已下架、不可见，或不在当前结果中。",
    );
  });

  it("减少动态效果时用即时定位", async () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn(() => ({
        matches: true,
        media: "(prefers-reduced-motion: reduce)",
      })),
    });
    const target = document.createElement("article");
    target.id = "wish-42";
    target.tabIndex = -1;
    target.scrollIntoView = vi.fn();
    document.body.appendChild(target);

    render(<ShopFocus focus="42" />);

    await waitFor(() =>
      expect(target.scrollIntoView).toHaveBeenCalledWith({
        behavior: "auto",
        block: "center",
      }),
    );
  });
});
