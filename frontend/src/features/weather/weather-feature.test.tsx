import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Bootstrap, HomeWeatherData, WeatherData } from "@/lib/api-types";

const { apiSend, apiGet, bootstrapState } = vi.hoisted(() => {
  const defaultBootstrap: Bootstrap = {
    ok: true,
    authenticated: false,
    user: null,
    site: {
      title: "CC",
      description: "",
      colorMode: "auto",
      membersOnly: false,
      personalMode: false,
    },
    today: "2026-12-28",
    csrfToken: "",
  };
  return {
    apiSend: vi.fn(),
    apiGet: vi.fn(),
    bootstrapState: { value: defaultBootstrap },
  };
});

vi.mock("@/lib/client-api", () => ({ apiSend, apiGet }));
vi.mock("@/lib/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers")>();
  return { ...actual, useBootstrap: () => bootstrapState.value };
});

import { WeatherBackdrop } from "./weather-backdrop";
import { WeatherFeature } from "./weather-feature";
import { WeatherProvider } from "./weather-context";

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

function homeWeather(
  boy: WeatherData | null = weather(),
  girl: WeatherData | null = null,
): HomeWeatherData {
  return {
    ok: true,
    boyCity: boy?.locationLabel ?? "",
    girlCity: girl?.locationLabel ?? "",
    boy,
    girl,
  };
}

beforeEach(() => {
  apiSend.mockReset();
  apiGet.mockReset();
  apiGet.mockResolvedValue(homeWeather());
});

describe("WeatherFeature", () => {
  it("无 props 调用 <WeatherFeature /> 也只渲染 WeatherExperience 并直接消费外层全局 WeatherProvider", async () => {
    const user = userEvent.setup();
    const home = homeWeather(
      weather({ locationLabel: "上海", conditionText: "小雨" }),
      weather({
        locationLabel: "哈尔滨",
        condition: "snow",
        conditionText: "中雪",
        isDay: false,
      }),
    );

    const { container } = render(
      <WeatherProvider initialHome={home}>
        <WeatherBackdrop />
        <WeatherFeature />
      </WeatherProvider>,
    );

    expect(container.querySelectorAll(".weather-stage")).toHaveLength(1);
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(container.querySelector(".weather-stage .weather-scene")).toBeNull();

    const group = screen.getByRole("group", { name: "切换城市天气" });
    await user.click(within(group).getByRole("button", { name: /哈尔滨/ }));

    // 若 WeatherFeature 自建私有 Provider，外部背景层不会跟着切城。
    expect(screen.getByRole("region", { name: "当前天气" })).toHaveTextContent(
      "中雪",
    );
    expect(container.querySelector(".weather-scene")).toHaveAttribute(
      "data-weather-scene",
      "snow",
    );
    expect(container.querySelectorAll(".weather-scene")).toHaveLength(1);
    expect(apiGet).not.toHaveBeenCalled();
  });

  it("SSR 从 context 输出卡片与双城摘要，并保留首页服务端双方姓名", () => {
    const home = homeWeather(
      weather({ locationLabel: "上海", conditionText: "小雨" }),
      weather({
        locationLabel: "哈尔滨",
        condition: "snow",
        conditionText: "中雪",
        isDay: false,
      }),
    );
    const markup = renderToStaticMarkup(
      <WeatherProvider initialHome={home}>
        <WeatherFeature boyName="阿明" girlName="小予" />
      </WeatherProvider>,
    );

    expect(markup).toContain('class="weather-stage"');
    expect(markup).toContain("weather-card");
    expect(markup).toContain("weather-static-pair");
    expect(markup).toContain('<noscript><div class="weather-static-pair">');
    expect(markup).toContain("上海");
    expect(markup).toContain("哈尔滨");
    expect(markup).toContain("中雪");
    expect(markup).toContain("阿明");
    expect(markup).toContain("小予");
    expect(markup).not.toContain("data-weather-scene");
    expect(markup).not.toContain('class="weather-scene');
  });

  it("未配置时不输出空壳，unavailable 时输出降级空态", () => {
    expect(
      renderToStaticMarkup(
        <WeatherProvider initialWeather={null}>
          <WeatherFeature
            weather={null}
            personalMode={false}
            boyName="阿明"
            girlName="小予"
            role="boy"
          />
        </WeatherProvider>,
      ),
    ).toBe("");

    const markup = renderToStaticMarkup(
      <WeatherProvider initialWeather={null} unavailable>
        <WeatherFeature
          weather={null}
          unavailable
          personalMode={false}
          boyName="阿明"
          girlName="小予"
          role="boy"
        />
      </WeatherProvider>,
    );
    expect(markup).toContain("weather-card-empty");
    expect(markup).toContain("天气暂时不可用");
    expect(markup).not.toContain("data-weather-scene");
  });
});
