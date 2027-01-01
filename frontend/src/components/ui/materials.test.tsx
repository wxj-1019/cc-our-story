import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "./button";
import { Card } from "./card";
import { Dialog, DialogContent, DialogOverlay, DialogPortal } from "./dialog";
import { Input } from "./input";
import { Textarea } from "./textarea";

describe("共享原语的材质与动效", () => {
  it("按钮：200ms 的精选属性过渡与按压 0.97 回弹，默认档带高光与柔和投影", () => {
    render(<Button>保存</Button>);
    const button = screen.getByRole("button", { name: "保存" });
    expect(button.className).toContain("duration-200");
    // translate / scale 必须在清单里：Tailwind v4 的缩放写的是独立属性，只过渡 transform 的话按压是硬切。
    expect(button.className).toContain(
      "transition-[background-color,border-color,color,box-shadow,transform,translate,scale]",
    );
    expect(button.className).toContain("ease-[cubic-bezier(0.22,0.61,0.36,1)]");
    expect(button.className).toContain(
      "active:not-aria-[haspopup]:scale-[0.97]",
    );
    expect(button.className).toContain("shadow-[inset_0_1px_0");
    // 不再用 transition-all：避免把布局属性也拖进过渡。
    expect(button.className).not.toContain("transition-all");
  });

  it("输入控件：聚焦有柔和光晕与 200ms 过渡，ring 降为 70%", () => {
    const { container } = render(
      <>
        <Input aria-label="标题" />
        <Textarea aria-label="正文" />
      </>,
    );
    for (const el of container.querySelectorAll("input, textarea")) {
      expect(el.className).toContain(
        "focus-visible:shadow-[0_0_0_5px_color-mix(in_oklch,var(--ring)_12%,transparent)]",
      );
      expect(el.className).toContain("focus-visible:ring-ring/70");
      expect(el.className).toContain("duration-200");
      expect(el.className).toContain(
        "transition-[border-color,box-shadow,background-color]",
      );
    }
  });

  it("卡片保留 data-slot=card（材质由 CSS 提供），弹层用 200ms expo 缓动、0.97 缩放与上升 2 档", () => {
    const { container } = render(<Card>内容</Card>);
    expect(container.querySelector("[data-slot='card']")).not.toBeNull();

    render(
      <Dialog open>
        <DialogPortal>
          <DialogOverlay />
          <DialogContent>确认</DialogContent>
        </DialogPortal>
      </Dialog>,
    );
    const content = document.querySelector("[data-slot='dialog-content']");
    expect(content).not.toBeNull();
    expect(content!.className).toContain("duration-200");
    expect(content!.className).toContain(
      "[animation-timing-function:cubic-bezier(0.16,1,0.3,1)]",
    );
    expect(content!.className).toContain("[--tw-enter-scale:0.97]");
    expect(content!.className).toContain("data-open:slide-in-from-bottom-2");
    expect(content!.className).toContain("shadow-[0_24px_70px_-20px");
    const overlay = document.querySelector("[data-slot='dialog-overlay']");
    expect(overlay!.className).toContain("bg-black/20");
    expect(overlay!.className).toContain("duration-200");
  });
});

describe("浮层与控件的质感（第 9 轮）", () => {
  it("下拉菜单：180ms expo 缓动、0.96 缩放、柔和浮起投影与顶缘高光", async () => {
    const {
      DropdownMenu,
      DropdownMenuTrigger,
      DropdownMenuContent,
      DropdownMenuItem,
    } = await import("./dropdown-menu");
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>打开</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>第一项</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const content =
      document.querySelector("[data-slot='dropdown-menu-content']") ??
      document.querySelector("[role='menu']");
    expect(content).not.toBeNull();
    expect(content!.className).toContain("duration-[180ms]");
    expect(content!.className).toContain(
      "[animation-timing-function:cubic-bezier(0.16,1,0.3,1)]",
    );
    expect(content!.className).toContain("[--tw-enter-scale:0.96]");
    expect(content!.className).toContain("shadow-[0_12px_36px_-12px");
    expect(content!.className).toContain("inset_0_1px_0");
  });

  it("开关：轨道 200ms 颜色过渡，滑块带缓动与接触影", async () => {
    const { Switch } = await import("./switch");
    const { container } = render(<Switch aria-label="开关" />);
    const track =
      container.querySelector("[data-slot='switch']") ??
      container.querySelector("button");
    expect(track!.className).toContain("duration-200");
    expect(track!.className).toContain(
      "transition-[background-color,border-color,box-shadow]",
    );
    const thumb = container.querySelector("[data-slot='switch-thumb']")!;
    expect(thumb.className).toContain("duration-200");
    expect(thumb.className).toContain("ease-[cubic-bezier(0.22,0.61,0.36,1)]");
    expect(thumb.className).toContain("shadow-[0_1px_2px");
  });

  it("选项卡：200ms 精选过渡，指示条透明度也有 200ms", async () => {
    const { Tabs, TabsList, TabsTrigger } = await import("./tabs");
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">甲</TabsTrigger>
          <TabsTrigger value="b">乙</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const trigger = screen.getByRole("tab", { name: "甲" });
    expect(trigger.className).toContain("duration-200");
    expect(trigger.className).toContain(
      "transition-[background-color,border-color,color,box-shadow]",
    );
    expect(trigger.className).toContain("after:duration-200");
  });

  it("提示气泡：180ms expo 缓动", async () => {
    const { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } =
      await import("./tooltip");
    render(
      <TooltipProvider>
        <Tooltip open>
          <TooltipTrigger>悬停</TooltipTrigger>
          <TooltipContent>说明</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    const content =
      document.querySelector("[data-slot='tooltip-content']") ??
      document.querySelector("[role='tooltip']");
    expect(content).not.toBeNull();
    expect(content!.className).toContain("duration-[180ms]");
    expect(content!.className).toContain(
      "[animation-timing-function:cubic-bezier(0.16,1,0.3,1)]",
    );
  });
});
