import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WeatherCardFaceRain } from "./weather-card-face-rain";

describe("WeatherCardFaceRain 纯渲染", () => {
  it("输出唯一 .weather-rain-face 根（aria-hidden）与 4 个落点包装，每个包装依次是来滴 / 水花 / 水珠，带内联 CSS 变量", () => {
    const html = renderToStaticMarkup(<WeatherCardFaceRain />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const roots = doc.querySelectorAll(".weather-rain-face");
    expect(roots).toHaveLength(1);
    const root = roots[0]!;
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.children).toHaveLength(4);
    expect(root.textContent).toBe("");
    const drops = [...root.querySelectorAll(".weather-rain-face-drop")];
    expect(drops).toHaveLength(4);
    drops.forEach((drop, index) => {
      expect(drop.parentElement).toBe(root);
      const [striker, impact, bead] = [...drop.children];
      expect(striker!.classList.contains("weather-rain-striker")).toBe(true);
      expect(striker!.classList.contains("weather-rain-face-striker")).toBe(
        true,
      );
      expect(impact!.classList.contains("weather-rain-impact")).toBe(true);
      expect(impact!.classList.contains("weather-rain-face-impact")).toBe(true);
      expect(bead!.className).toBe("weather-rain-face-bead");
      expect(drop.children).toHaveLength(3);
      const style = (drop as HTMLElement).getAttribute("style")!;
      expect(style).toContain("--x:");
      expect(style).toContain("--y:");
      expect(style).toContain("--size:");
      expect(style).toContain("--slide:");
      expect(style).toContain("--duration:");
      expect(style).toContain("--delay:-");
      expect(style).toContain("--opacity:");
      // 负延迟绝对值小于各自周期：水珠一挂载就已处在周期的某个相位上。
      const duration = Number(/--duration:([\d.]+)s/.exec(style)![1]);
      const delay = Number(/--delay:(-?[\d.]+)s/.exec(style)![1]);
      expect(delay).toBeLessThan(0);
      expect(Math.abs(delay)).toBeLessThan(duration);
      // 落点收敛在卡片内部的安全区。
      const x = Number(/--x:([\d.]+)%/.exec(style)![1]);
      const y = Number(/--y:([\d.]+)%/.exec(style)![1]);
      expect(x).toBeGreaterThanOrEqual(15);
      expect(x).toBeLessThanOrEqual(85);
      expect(y).toBeGreaterThanOrEqual(20);
      expect(y).toBeLessThanOrEqual(65);
      if (index > 0) {
        expect(x).not.toBe(
          Number(/--x:([\d.]+)%/.exec(drops[0]!.getAttribute("style")!)![1]),
        );
      }
    });
  });

  it("确定性：两次渲染逐字节一致，不使用 Math.random、hooks 或 Provider", () => {
    const random = vi.spyOn(Math, "random");
    const a = renderToStaticMarkup(<WeatherCardFaceRain />);
    const b = renderToStaticMarkup(<WeatherCardFaceRain />);
    expect(a).toBe(b);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });

  it("不复用顶带的 .weather-card-rain* 类名，也不带布局 / 交互属性", () => {
    const html = renderToStaticMarkup(<WeatherCardFaceRain />);
    expect(html).not.toContain("weather-card-rain");
    expect(html).not.toContain("weather-ground");
    expect(html).not.toContain("weather-particle");
    expect(html).not.toContain("<script");
    for (const forbidden of ["tabindex", "role=", 'style="position']) {
      expect(html).not.toContain(forbidden);
    }
  });
});
