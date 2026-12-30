import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WeatherData } from "@/lib/api-types";
import { WeatherCloudShadow } from "./weather-cloud-shadow";
import { RAIN_LAYER_FADE } from "./weather-motion";

function weather(overrides: Partial<WeatherData> = {}): WeatherData {
  return {
    ok: true,
    locationLabel: "杭州",
    temperatureC: 12,
    apparentTemperatureC: 11,
    humidityPercent: 80,
    windSpeedKph: 14,
    wmoCode: 3,
    condition: "cloudy",
    conditionText: "多云",
    intensity: 1,
    isDay: true,
    observedAt: "2025-12-31T23:20:00+00:00",
    observedAtText: "07:20",
    fetchedAt: "2026-01-01T00:00:00+00:00",
    stale: false,
    ambientEnabled: true,
    animationIntensity: "standard",
    nearbyEnabled: true,
    ...overrides,
  };
}

describe("WeatherCloudShadow 纯渲染", () => {
  it("输出唯一 fixed 云影层：aria-hidden、data-animated/paused/force、风档变量、远带在前近带在后的两条空带", () => {
    const html = renderToStaticMarkup(
      <WeatherCloudShadow weather={weather({ intensity: 2 })} paused />,
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const layers = doc.querySelectorAll(".weather-cloud-shadow");
    expect(layers).toHaveLength(1);
    const layer = layers[0]!;
    expect(layer.tagName).toBe("DIV");
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.getAttribute("data-animated")).toBe("true");
    expect(layer.getAttribute("data-paused")).toBe("true");
    expect(layer.getAttribute("data-weather-force")).toBe("2");
    expect(layer.classList.contains("fixed")).toBe(true);
    expect(layer.classList.contains("pointer-events-none")).toBe(true);
    expect(layer.getAttribute("style")).toContain("--cloud-drift:2rem");
    expect(layer.getAttribute("style")).toContain("--rain-angle:14deg");
    const belts = [...layer.querySelectorAll(".weather-cloud-shadow-belt")];
    expect(belts).toHaveLength(2);
    expect(belts[0]!.className).toBe(
      "weather-cloud-shadow-belt weather-cloud-shadow-far",
    );
    expect(belts[1]!.className).toBe(
      "weather-cloud-shadow-belt weather-cloud-shadow-near",
    );
    expect(layer.children).toHaveLength(2);
    expect(layer.textContent).toBe("");
    expect(html).not.toContain("weather-backdrop");
    expect(html).not.toContain("weather-scene");
  });

  it("paused=false 时 data-paused=false；高风档复用 windVariables；两次渲染逐字节一致", () => {
    const a = renderToStaticMarkup(
      <WeatherCloudShadow
        weather={weather({ windSpeedKph: 34 })}
        paused={false}
      />,
    );
    const b = renderToStaticMarkup(
      <WeatherCloudShadow
        weather={weather({ windSpeedKph: 34 })}
        paused={false}
      />,
    );
    expect(a).toBe(b);
    expect(a).toContain('data-paused="false"');
    expect(a).toContain("--cloud-drift:3.5rem");
    expect(a).toContain("--rain-angle:22deg");
  });

  it("沿用雨层共享的交叉淡化参数", () => {
    expect(RAIN_LAYER_FADE).toEqual({ duration: 0.85, ease: "easeInOut" });
  });
});
