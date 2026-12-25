import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { useTheme } from "next-themes";
import { describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "./theme-toggle";

vi.mock("next-themes", () => ({ useTheme: vi.fn() }));

function stubTheme(
  theme: string | undefined,
  resolvedTheme: string | undefined,
) {
  const setTheme = vi.fn();
  vi.mocked(useTheme).mockReturnValue({
    theme,
    resolvedTheme,
    setTheme,
  } as unknown as ReturnType<typeof useTheme>);
  return setTheme;
}

describe("ThemeToggle", () => {
  it.each([
    [
      "跟随系统",
      "system",
      "dark",
      "配色：跟随系统，点击切换到浅色",
      "light",
      "lucide-sun-moon",
    ],
    [
      "浅色",
      "light",
      "light",
      "配色：浅色，点击切换到深色",
      "dark",
      "lucide-sun",
    ],
    [
      "深色",
      "dark",
      "dark",
      "配色：深色，点击切换到跟随系统",
      "system",
      "lucide-moon-star",
    ],
  ])("当前是%s", async (_name, theme, resolvedTheme, label, next, icon) => {
    const setTheme = stubTheme(theme, resolvedTheme);
    const { container } = render(<ThemeToggle />);

    const button = screen.getByRole("button", { name: label });
    expect(button).toHaveClass("rounded-full");
    expect(button).toHaveAttribute("type", "button");
    expect(container.querySelector(`.${icon}`)).not.toBeNull();
    expect(container.querySelectorAll("svg")).toHaveLength(1);

    await userEvent.click(button);
    expect(setTheme).toHaveBeenCalledTimes(1);
    expect(setTheme).toHaveBeenCalledWith(next);
  });

  it("跟随系统时图标表示的是模式本身，不随系统深浅变成月亮或太阳", () => {
    stubTheme("system", "dark");
    const { container } = render(<ThemeToggle />);

    expect(container.querySelector(".lucide-sun-moon")).not.toBeNull();
    expect(container.querySelector(".lucide-moon-star")).toBeNull();
  });

  it("图标是装饰性的，按钮的可读名称只报一次", () => {
    stubTheme("light", "light");
    render(<ThemeToggle />);

    expect(
      screen.getByRole("button", { name: "配色：浅色，点击切换到深色" }),
    ).toBeVisible();
  });

  it("存储里的值认不出时按跟随系统处理，下一次写入的是合法值", async () => {
    const setTheme = stubTheme("auto", "auto");
    render(<ThemeToggle />);

    await userEvent.click(
      screen.getByRole("button", { name: "配色：跟随系统，点击切换到浅色" }),
    );

    expect(setTheme).toHaveBeenCalledWith("light");
  });

  it("切换回跟随系统时写的是 system，而不是站点设置里的 auto", async () => {
    const setTheme = stubTheme("dark", "dark");
    render(<ThemeToggle />);

    await userEvent.click(
      screen.getByRole("button", { name: "配色：深色，点击切换到跟随系统" }),
    );

    expect(setTheme).toHaveBeenCalledWith("system");
  });

  it("服务端不知道访客存的配色：一律按跟随系统渲染，和客户端首次渲染一致，避免水合不匹配", () => {
    // React 水合不会纠正属性差异：服务端和客户端首次渲染若不一致，
    // 带着已存配色来访的人看到的按钮状态会永远停在服务端那一份。
    for (const stored of ["light", "dark", undefined]) {
      stubTheme(stored, stored);
      const markup = renderToStaticMarkup(<ThemeToggle />);
      expect(markup).toContain('aria-label="配色：跟随系统，点击切换到浅色"');
      expect(markup).toContain("lucide-sun-moon");
    }
  });
});
