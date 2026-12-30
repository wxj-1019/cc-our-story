import { render, waitFor } from "@testing-library/react";
import type { CSSProperties } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WeatherData } from "@/lib/api-types";
import { WeatherRainGlass } from "./weather-rain-glass";
import { rainStreaks, windVariables } from "./weather-scene";

function weather(overrides: Partial<WeatherData> = {}): WeatherData {
  return {
    ok: true,
    locationLabel: "上海",
    temperatureC: 8.5,
    apparentTemperatureC: 6.25,
    humidityPercent: 72,
    windSpeedKph: 12.4,
    wmoCode: 61,
    condition: "rain",
    conditionText: "小雨",
    intensity: 1,
    isDay: true,
    observedAt: "2025-12-31T23:20:00+00:00",
    observedAtText: "07:20",
    fetchedAt: "2026-01-01T00:00:00+00:00",
    stale: false,
    ambientEnabled: true,
    animationIntensity: "subtle",
    nearbyEnabled: true,
    ...overrides,
  };
}

function getElement<T extends Element = HTMLElement>(
  container: ParentNode,
  selector: string,
): T {
  const el = container.querySelector<T>(selector);
  expect(el, `找不到元素 ${selector}`).not.toBeNull();
  return el as T;
}

function cssVar(style: CSSProperties, name: string): string {
  const value = (style as Record<string, string | number | undefined>)[name];
  return value === undefined ? "" : String(value);
}

describe("WeatherRainGlass 近景玻璃雨滴", () => {
  it("渲染约定的根节点、10 根近景雨丝、冷凝层与 8 滴，不带场景/粒子类名", () => {
    const input = weather({
      intensity: 3,
      isDay: false,
      animationIntensity: "standard",
    });
    const { container } = render(
      <WeatherRainGlass weather={input} paused={true} />,
    );

    const roots = container.querySelectorAll(".weather-rain-glass");
    expect(roots).toHaveLength(1);
    const root = getElement(container, ".weather-rain-glass");
    expect(root.tagName).toBe("DIV");
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.getAttribute("data-animated")).toBe("true");
    expect(root.getAttribute("data-paused")).toBe("true");
    expect(root.getAttribute("data-weather-force")).toBe("3");
    expect(root.getAttribute("data-day")).toBe("false");
    expect(root.getAttribute("data-intensity")).toBe("standard");
    expect(root).not.toHaveClass("weather-scene");
    expect(root.querySelector(".weather-scene")).toBeNull();
    expect(root.querySelector(".weather-particle")).toBeNull();

    // 近景雨丝、冷凝层与水滴各自独立，仍然不新增场景或 particle。
    expect(root.children).toHaveLength(3);
    const streakBox = getElement(root, ".weather-rain-glass-streaks");
    const condensation = getElement(root, ".weather-rain-glass-condensation");
    const dropsBox = getElement(root, ".weather-rain-glass-drops");
    expect(streakBox.parentElement).toBe(root);
    expect(condensation.tagName).toBe("SPAN");
    expect(condensation.parentElement).toBe(root);
    expect(dropsBox.tagName).toBe("DIV");
    expect(dropsBox.parentElement).toBe(root);
    expect(streakBox.nextElementSibling).toBe(condensation);
    expect(condensation.nextElementSibling).toBe(dropsBox);

    const streaks = streakBox.querySelectorAll<HTMLElement>(
      ".weather-glass-rain-streak",
    );
    expect(streaks).toHaveLength(10);
    streaks.forEach((streak, index) => {
      const source = rainStreaks[index]!;
      expect(streak.style.getPropertyValue("--x")).toBe(`${source.x}%`);
      expect(streak.style.getPropertyValue("--duration")).toBe(
        `${source.duration}s`,
      );
      expect(streak).not.toHaveClass("weather-particle", "weather-scene");
    });

    const drops = root.querySelectorAll(".weather-glass-drop");
    expect(drops).toHaveLength(8);
    expect(dropsBox.children).toHaveLength(8);
    drops.forEach((drop) => {
      expect(drop.tagName).toBe("SPAN");
      expect(drop.parentElement).toBe(dropsBox);
      expect(drop).not.toHaveClass("weather-particle");
      expect(drop).not.toHaveClass("weather-scene");
      expect(drop.getAttribute("aria-hidden")).toBeNull();
    });
    expect(
      root.querySelectorAll(".weather-rain-glass-condensation"),
    ).toHaveLength(1);
  });

  it("data-paused / force / day / intensity 随 props 同步变化", () => {
    const { container, rerender } = render(
      <WeatherRainGlass
        weather={weather({
          intensity: 1,
          isDay: true,
          animationIntensity: "subtle",
        })}
        paused={false}
      />,
    );
    const root = getElement(container, ".weather-rain-glass");
    expect(root.getAttribute("data-paused")).toBe("false");
    expect(root.getAttribute("data-weather-force")).toBe("1");
    expect(root.getAttribute("data-day")).toBe("true");
    expect(root.getAttribute("data-intensity")).toBe("subtle");
    expect(root.getAttribute("data-animated")).toBe("true");

    rerender(
      <WeatherRainGlass
        weather={weather({
          condition: "thunderstorm",
          intensity: 2,
          isDay: false,
          animationIntensity: "full",
        })}
        paused={true}
      />,
    );
    expect(container.querySelector(".weather-rain-glass")).toBe(root);
    expect(root.getAttribute("data-paused")).toBe("true");
    expect(root.getAttribute("data-weather-force")).toBe("2");
    expect(root.getAttribute("data-day")).toBe("false");
    expect(root.getAttribute("data-intensity")).toBe("full");
  });

  it.each([
    [5, "8deg", "1rem"],
    [9.9, "8deg", "1rem"],
    [10, "14deg", "2rem"],
    ["18", "14deg", "2rem"],
    [25, "14deg", "2rem"],
    [25.1, "22deg", "3.5rem"],
    [42, "22deg", "3.5rem"],
  ])(
    "风速 %s 复用 weather-scene 的 windVariables 风档（%s / %s）",
    (windSpeedKph, angle, drift) => {
      const speed = windSpeedKph as number | string;
      const { container } = render(
        <WeatherRainGlass
          weather={weather({ windSpeedKph: speed })}
          paused={false}
        />,
      );
      const root = getElement(container, ".weather-rain-glass");

      expect(root.style.getPropertyValue("--rain-angle")).toBe(angle);
      expect(root.style.getPropertyValue("--cloud-drift")).toBe(drift);
      expect(root.style.getPropertyValue("--rain-angle")).toBe(
        cssVar(windVariables(speed), "--rain-angle"),
      );
      expect(root.style.getPropertyValue("--cloud-drift")).toBe(
        cssVar(windVariables(speed), "--cloud-drift"),
      );

      const markup = renderToStaticMarkup(
        <WeatherRainGlass
          weather={weather({ windSpeedKph: speed })}
          paused={false}
        />,
      );
      expect(markup).toContain(`--rain-angle:${angle}`);
      expect(markup).toContain(`--cloud-drift:${drift}`);
    },
  );

  it("8 滴内联 CSS 变量格式正确、参数各有差异且不含内联视觉样式", () => {
    const { container } = render(
      <WeatherRainGlass weather={weather()} paused={false} />,
    );
    const drops = Array.from(
      container.querySelectorAll<HTMLElement>(".weather-glass-drop"),
    );
    expect(drops).toHaveLength(8);

    const vars = drops.map((drop) => {
      // 只写 --* 自定义属性，不内联 left/top/width/transform 等视觉样式（交给 CSS）。
      const declarations = (drop.getAttribute("style") ?? "")
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean);
      expect(declarations.length).toBeGreaterThanOrEqual(8);
      for (const declaration of declarations) {
        expect(declaration.startsWith("--")).toBe(true);
      }
      expect(drop.style.left).toBe("");
      expect(drop.style.top).toBe("");
      expect(drop.style.width).toBe("");
      expect(drop.style.height).toBe("");
      expect(drop.style.transform).toBe("");

      const s = drop.style;
      const x = s.getPropertyValue("--x");
      const y = s.getPropertyValue("--y");
      const size = s.getPropertyValue("--size");
      const delay = s.getPropertyValue("--delay");
      const duration = s.getPropertyValue("--duration");
      const slide = s.getPropertyValue("--slide");
      const trail = s.getPropertyValue("--trail");
      const opacity = s.getPropertyValue("--opacity");
      const drift = s.getPropertyValue("--drift");

      expect(x).toMatch(/^\d+(?:\.\d+)?%$/);
      expect(y).toMatch(/^\d+(?:\.\d+)?%$/);
      const xNum = Number.parseFloat(x);
      const yNum = Number.parseFloat(y);
      expect(xNum).toBeGreaterThanOrEqual(0);
      expect(xNum).toBeLessThan(100);
      expect(yNum).toBeGreaterThanOrEqual(0);
      expect(yNum).toBeLessThan(100);

      expect(size).toMatch(/^\d+(?:\.\d+)?px$/);
      expect(Number.parseFloat(size)).toBeGreaterThan(0);

      expect(delay).toMatch(/^-\d+(?:\.\d+)?s$/);
      expect(Number.parseFloat(delay)).toBeLessThan(0);

      expect(duration).toMatch(/^\d+(?:\.\d+)?s$/);
      const durationNum = Number.parseFloat(duration);
      expect(durationNum).toBeGreaterThanOrEqual(12);
      expect(durationNum).toBeLessThanOrEqual(24);
      // 负延迟落在一个周期内，首帧相位分布在一个周期内部。
      expect(Math.abs(Number.parseFloat(delay))).toBeLessThan(durationNum);

      expect(slide).toMatch(/^\d+(?:\.\d+)?(?:px|dvh)$/);
      expect(Number.parseFloat(slide)).toBeGreaterThan(0);

      expect(trail).toMatch(/^\d+(?:\.\d+)?px$/);
      expect(Number.parseFloat(trail)).toBeGreaterThan(0);

      const opacityNum = Number(opacity);
      expect(Number.isFinite(opacityNum)).toBe(true);
      expect(opacityNum).toBeGreaterThan(0);
      expect(opacityNum).toBeLessThanOrEqual(1);

      if (drift !== "") {
        expect(drift).toMatch(/^-?\d+(?:\.\d+)?px$/);
      }

      return { x, y, size, delay, duration, slide, trail, opacity };
    });

    // 大小、位置、相位/周期都有明显差异，而不是 8 份相同参数。
    for (const key of [
      "x",
      "y",
      "size",
      "delay",
      "duration",
      "slide",
      "trail",
      "opacity",
    ] as const) {
      expect(new Set(vars.map((item) => item[key])).size).toBe(8);
    }
    const sizes = vars.map((item) => Number.parseFloat(item.size));
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeGreaterThanOrEqual(8);
    const durations = vars.map((item) => Number.parseFloat(item.duration));
    expect(
      Math.max(...durations) - Math.min(...durations),
    ).toBeGreaterThanOrEqual(5);
  });

  it("SSR 与客户端重复渲染完全确定，两次 SSR 逐字节一致且无 Math.random", () => {
    const input = weather({
      windSpeedKph: 33,
      intensity: 2,
      isDay: false,
      animationIntensity: "standard",
    });
    const first = renderToStaticMarkup(
      <WeatherRainGlass weather={input} paused={false} />,
    );
    const second = renderToStaticMarkup(
      <WeatherRainGlass weather={input} paused={false} />,
    );
    expect(first).toBe(second);
    expect(first).toContain('class="weather-rain-glass"');
    expect(first).toContain('data-animated="true"');
    expect(first).toContain('data-paused="false"');
    expect(first).toContain('data-weather-force="2"');
    expect(first).toContain('data-day="false"');
    expect(first).toContain('data-intensity="standard"');
    expect(first).toContain('class="weather-rain-glass-condensation"');
    expect(first.match(/class="weather-glass-drop"/g)).toHaveLength(8);
    expect(first).not.toContain("weather-scene");
    expect(first).not.toContain("weather-particle");

    const a = render(<WeatherRainGlass weather={input} paused={false} />)
      .container.innerHTML;
    const b = render(<WeatherRainGlass weather={input} paused={false} />)
      .container.innerHTML;
    expect(a).toBe(b);

    const normalizedStyles = (root: ParentNode) =>
      Array.from(root.querySelectorAll(".weather-glass-drop")).map((el) =>
        (el.getAttribute("style") ?? "")
          .split(";")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => part.replace(/\s*:\s*/, ":"))
          .sort()
          .join(";"),
      );
    const ssrDoc = new DOMParser().parseFromString(first, "text/html");
    const clientContainer = render(
      <WeatherRainGlass weather={input} paused={false} />,
    ).container;
    expect(normalizedStyles(clientContainer)).toEqual(normalizedStyles(ssrDoc));
    expect(normalizedStyles(clientContainer)).toHaveLength(8);
  });

  it("fadeOnMount=false 新挂载直接 opacity=1；fadeOnMount=true 真实新挂载先 opacity<1 淡入再收敛到 1", async () => {
    const still = render(
      <WeatherRainGlass
        weather={weather({ condition: "rain", windSpeedKph: 5 })}
        paused={false}
        fadeOnMount={false}
      />,
    );
    const stillRoot = getElement<HTMLElement>(
      still.container,
      ".weather-rain-glass",
    );
    expect(stillRoot.style.opacity).toBe("1");
    expect(stillRoot.style.getPropertyValue("--rain-angle")).toBe("8deg");
    still.unmount();

    const { container } = render(
      <WeatherRainGlass
        weather={weather({
          condition: "thunderstorm",
          intensity: 2,
          windSpeedKph: 32,
        })}
        paused={true}
        fadeOnMount={true}
      />,
    );
    const root = getElement<HTMLElement>(container, ".weather-rain-glass");
    expect(root.className).toBe("weather-rain-glass");
    expect(root).toHaveAttribute("data-paused", "true");
    expect(root).toHaveAttribute("data-weather-force", "2");
    expect(root).toHaveAttribute("data-animated", "true");
    expect(root.style.getPropertyValue("--rain-angle")).toBe("22deg");
    expect(root.querySelectorAll(".weather-glass-drop")).toHaveLength(8);

    const firstOpacity = Number(root.style.opacity);
    expect(firstOpacity).toBeGreaterThanOrEqual(0);
    expect(firstOpacity).toBeLessThan(1);

    const samples: number[] = [firstOpacity];
    await waitFor(
      () => {
        const current = Number(root.style.opacity);
        samples.push(current);
        expect(current).toBe(1);
      },
      { timeout: 2000 },
    );
    expect(samples.some((value) => value < 1)).toBe(true);
    expect(samples.at(-1)).toBe(1);
    expect(root.className).toBe("weather-rain-glass");
    expect(root.style.getPropertyValue("--rain-angle")).toBe("22deg");
  }, 10000);
});
