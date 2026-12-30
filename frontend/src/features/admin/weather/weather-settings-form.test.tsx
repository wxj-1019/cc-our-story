import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WeatherSettingsData } from "@/lib/api-types";
import { WeatherSettingsForm } from "./weather-settings-form";
import { weatherSettingsSchema } from "./weather-settings-schema";

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/features/admin/unsaved-guard", () => ({
  UnsavedGuard: ({
    dirty,
    children,
  }: {
    dirty: boolean;
    children: ReactNode;
  }) => (
    <div data-testid="weather-unsaved-guard" data-dirty={String(dirty)}>
      {children}
    </div>
  ),
}));

const refresh = vi.fn();

type WeatherSettingsFixture = WeatherSettingsData & {
  boyCity: string;
  girlCity: string;
};

function settings(
  overrides: Partial<WeatherSettingsFixture> = {},
): WeatherSettingsFixture {
  return {
    ok: true,
    enabled: false,
    defaultCity: "上海, 中国",
    boyCity: "北京, 中国",
    girlCity: "杭州, 中国",
    ambientEnabled: true,
    nearbyEnabled: true,
    animationIntensity: "subtle",
    isUsable: false,
    ...overrides,
  };
}

function stubBackend(
  reply: { status: number; body: unknown } = {
    status: 200,
    body: { ok: true },
  },
) {
  const seen: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({ path, body: init.body ? JSON.parse(String(init.body)) : {} });
      const answer =
        path === "/api/v1/me"
          ? { status: 200, body: { ok: true, csrfToken: "token-1" } }
          : reply;
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return seen;
}

function weatherPosts(seen: { path: string; body: Record<string, unknown> }[]) {
  return seen.filter((call) => call.path === "/api/v1/admin/weather");
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
});

describe("weatherSettingsSchema", () => {
  const base = {
    enabled: true,
    defaultCity: "上海, 中国",
    boyCity: "北京, 中国",
    girlCity: "杭州, 中国",
    ambientEnabled: true,
    nearbyEnabled: true,
    animationIntensity: "subtle" as const,
  };

  it("双人模式只要求两座城市，个人模式只要求默认城市", () => {
    const missingPairs = weatherSettingsSchema(false).safeParse({
      ...base,
      boyCity: "  ",
      girlCity: "",
    });
    expect(missingPairs.success).toBe(false);
    if (!missingPairs.success) {
      expect(missingPairs.error.issues.map((issue) => issue.path[0])).toEqual([
        "boyCity",
        "girlCity",
      ]);
    }

    const personal = weatherSettingsSchema(true).safeParse({
      ...base,
      defaultCity: "  上海  ",
      boyCity: "",
      girlCity: "",
    });
    expect(personal.success).toBe(true);

    const personalMissingDefault = weatherSettingsSchema(true).safeParse({
      ...base,
      defaultCity: "   ",
    });
    expect(personalMissingDefault.success).toBe(false);

    const disabled = weatherSettingsSchema(false).safeParse({
      ...base,
      enabled: false,
      defaultCity: "",
      boyCity: "",
      girlCity: "",
    });
    expect(disabled.success).toBe(true);
  });

  it("三项城市都限制最多 120 字，120 字可以通过", () => {
    for (const field of ["defaultCity", "boyCity", "girlCity"] as const) {
      const tooLong = weatherSettingsSchema(false).safeParse({
        ...base,
        [field]: "城".repeat(121),
      });
      expect(tooLong.success).toBe(false);
      if (!tooLong.success) {
        expect(tooLong.error.issues).toEqual(
          expect.arrayContaining([expect.objectContaining({ path: [field] })]),
        );
      }

      expect(
        weatherSettingsSchema(false).safeParse({
          ...base,
          [field]: "城".repeat(120),
        }).success,
      ).toBe(true);
    }
  });
});

describe("WeatherSettingsForm", () => {
  it("默认是双人模式，显示两座城市并隐藏默认城市输入", () => {
    const { container } = render(<WeatherSettingsForm settings={settings()} />);

    expect(
      screen.getByRole("form", { name: "天气与氛围" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("默认城市")).not.toBeInTheDocument();
    const boy = screen.getByLabelText("男生城市");
    const girl = screen.getByLabelText("女生城市");
    expect(boy).toHaveValue("北京, 中国");
    expect(girl).toHaveValue("杭州, 中国");
    expect(boy).toHaveAttribute("maxlength", "120");
    expect(girl).toHaveAttribute("maxlength", "120");
    expect(boy).toHaveClass("text-base", "md:text-sm");
    expect(girl).toHaveClass("text-base", "md:text-sm");
    expect(screen.getByLabelText("启用全站天气")).not.toBeChecked();
    expect(screen.getByLabelText("启用天气动画")).toBeChecked();
    expect(screen.getByLabelText("允许使用附近天气")).toBeChecked();
    expect(screen.getByLabelText("动画强度")).toHaveValue("subtle");
    expect(screen.getByTestId("weather-unsaved-guard")).toHaveAttribute(
      "data-dirty",
      "false",
    );
    expect(container.textContent).not.toContain("api.open-meteo.com");
    expect(container.textContent).not.toContain("latitude");
    expect(container.textContent).not.toContain("longitude");
  });

  it("个人模式只显示默认城市，来回切换模式仍保留所有城市输入值", async () => {
    const user = userEvent.setup();
    const initial = settings({ defaultCity: "  旧默认城市  " });
    const { rerender } = render(
      <WeatherSettingsForm settings={initial} personalMode />,
    );

    const defaultInput = screen.getByLabelText("默认城市");
    expect(defaultInput).toHaveValue("  旧默认城市  ");
    expect(defaultInput).toHaveAttribute("maxlength", "120");
    expect(defaultInput).toHaveClass("text-base", "md:text-sm");
    expect(screen.queryByLabelText("男生城市")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("女生城市")).not.toBeInTheDocument();

    await user.clear(defaultInput);
    await user.type(defaultInput, "个人模式城市");
    rerender(<WeatherSettingsForm settings={initial} personalMode={false} />);
    expect(screen.queryByLabelText("默认城市")).not.toBeInTheDocument();
    expect(screen.getByLabelText("男生城市")).toHaveValue("北京, 中国");
    expect(screen.getByLabelText("女生城市")).toHaveValue("杭州, 中国");

    rerender(<WeatherSettingsForm settings={initial} personalMode />);
    expect(screen.getByLabelText("默认城市")).toHaveValue("个人模式城市");
  });

  it("双人模式启用时男生城市必填并关联错误与焦点", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(
      <WeatherSettingsForm
        settings={settings({ enabled: true, boyCity: "  ", girlCity: "杭州" })}
      />,
    );

    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    expect(await screen.findByText("启用天气前请填写男生城市")).toHaveAttribute(
      "id",
      "weather-boy-city-error",
    );
    const boy = screen.getByLabelText("男生城市");
    expect(boy).toHaveAttribute("aria-invalid", "true");
    expect(boy).toHaveAttribute("aria-describedby", "weather-boy-city-error");
    expect(screen.getByLabelText("女生城市")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    expect(screen.getByLabelText("女生城市")).not.toHaveAttribute(
      "aria-describedby",
    );
    expect(boy).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("双人模式启用时女生城市必填并关联错误与焦点", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(
      <WeatherSettingsForm
        settings={settings({ enabled: true, boyCity: "北京", girlCity: "" })}
      />,
    );

    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    expect(await screen.findByText("启用天气前请填写女生城市")).toHaveAttribute(
      "id",
      "weather-girl-city-error",
    );
    const girl = screen.getByLabelText("女生城市");
    expect(girl).toHaveAttribute("aria-invalid", "true");
    expect(girl).toHaveAttribute("aria-describedby", "weather-girl-city-error");
    expect(screen.getByLabelText("男生城市")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    expect(girl).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("双人同时缺两城时分别显示两项错误", async () => {
    const user = userEvent.setup();
    render(
      <WeatherSettingsForm
        settings={settings({ enabled: true, boyCity: "", girlCity: "   " })}
      />,
    );

    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    expect(
      await screen.findByText("启用天气前请填写男生城市"),
    ).toBeInTheDocument();
    expect(screen.getByText("启用天气前请填写女生城市")).toBeInTheDocument();
    expect(screen.getByLabelText("男生城市")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("女生城市")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("个人模式启用时默认城市必填，不要求隐藏的双方城市", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(
      <WeatherSettingsForm
        settings={settings({ defaultCity: "   ", boyCity: "", girlCity: "" })}
        personalMode
      />,
    );

    await user.click(screen.getByLabelText("启用全站天气"));
    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    expect(await screen.findByText("启用天气前请填写默认城市")).toHaveAttribute(
      "id",
      "weather-default-city-error",
    );
    const city = screen.getByLabelText("默认城市");
    expect(city).toHaveAttribute("aria-invalid", "true");
    expect(city).toHaveAttribute(
      "aria-describedby",
      "weather-default-city-error",
    );
    expect(city).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("双人模式完整保存三项 trim 后的城市、开关并重新建立干净基线", async () => {
    const user = userEvent.setup();
    const seen = stubBackend();
    render(
      <WeatherSettingsForm
        settings={settings({
          defaultCity: "  旧默认城, 中国  ",
          boyCity: "  北京, 中国  ",
          girlCity: "  杭州, 中国  ",
        })}
      />,
    );
    const guard = screen.getByTestId("weather-unsaved-guard");
    expect(guard).toHaveAttribute("data-dirty", "false");

    await user.click(screen.getByLabelText("启用全站天气"));
    const boy = screen.getByLabelText("男生城市");
    const girl = screen.getByLabelText("女生城市");
    await user.clear(boy);
    await user.type(boy, "  南京, 中国  ");
    await user.clear(girl);
    await user.type(girl, "  苏州, 中国  ");
    await user.click(screen.getByLabelText("启用天气动画"));
    await user.click(screen.getByLabelText("允许使用附近天气"));
    await user.selectOptions(screen.getByLabelText("动画强度"), "standard");
    expect(guard).toHaveAttribute("data-dirty", "true");
    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(weatherPosts(seen)).toHaveLength(1);
    expect(weatherPosts(seen)[0].body).toEqual({
      enabled: true,
      defaultCity: "旧默认城, 中国",
      boyCity: "南京, 中国",
      girlCity: "苏州, 中国",
      ambientEnabled: false,
      nearbyEnabled: false,
      animationIntensity: "standard",
    });
    expect(boy).toHaveValue("南京, 中国");
    expect(girl).toHaveValue("苏州, 中国");
    expect(toast.success).toHaveBeenCalledWith("天气与氛围设置已经保存。");
    expect(guard).toHaveAttribute("data-dirty", "false");
  });

  it("个人模式只保存默认城市输入并保留隐藏的双方城市原值", async () => {
    const user = userEvent.setup();
    const seen = stubBackend();
    render(
      <WeatherSettingsForm
        settings={settings({
          defaultCity: "",
          boyCity: "  乌鲁木齐, 中国  ",
          girlCity: "  三亚, 中国  ",
        })}
        personalMode
      />,
    );

    await user.click(screen.getByLabelText("启用全站天气"));
    await user.type(screen.getByLabelText("默认城市"), "  西安, 中国  ");
    await user.click(screen.getByLabelText("启用天气动画"));
    await user.selectOptions(screen.getByLabelText("动画强度"), "standard");
    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(weatherPosts(seen)).toHaveLength(1);
    expect(weatherPosts(seen)[0].body).toEqual({
      enabled: true,
      defaultCity: "西安, 中国",
      boyCity: "乌鲁木齐, 中国",
      girlCity: "三亚, 中国",
      ambientEnabled: false,
      nearbyEnabled: true,
      animationIntensity: "standard",
    });
    expect(screen.getByLabelText("默认城市")).toHaveValue("西安, 中国");
    expect(screen.getByTestId("weather-unsaved-guard")).toHaveAttribute(
      "data-dirty",
      "false",
    );
  });

  it("个人模式 boyCity/girlCity 为空时只要默认城市有效就能保存", async () => {
    const user = userEvent.setup();
    const seen = stubBackend();
    render(
      <WeatherSettingsForm
        settings={settings({
          defaultCity: "大理, 中国",
          boyCity: "",
          girlCity: "",
        })}
        personalMode
      />,
    );

    await user.click(screen.getByLabelText("启用全站天气"));
    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(weatherPosts(seen)[0]?.body).toMatchObject({
      enabled: true,
      defaultCity: "大理, 中国",
      boyCity: "",
      girlCity: "",
    });
  });

  it("服务端 boyCity 错误放在男生城市旁并移入焦点", async () => {
    const user = userEvent.setup();
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "天气设置还有几项没填好。",
        errors: { boyCity: "找不到男生城市，请加上国家再试" },
      },
    });
    render(<WeatherSettingsForm settings={settings()} />);

    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    expect(
      await screen.findByText("找不到男生城市，请加上国家再试"),
    ).toHaveAttribute("id", "weather-boy-city-error");
    const boy = screen.getByLabelText("男生城市");
    expect(boy).toHaveAttribute("aria-invalid", "true");
    expect(boy).toHaveAttribute("aria-describedby", "weather-boy-city-error");
    expect(screen.getByLabelText("女生城市")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    await waitFor(() => expect(boy).toHaveFocus());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "天气设置还有几项没填好。",
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("服务端 girlCity 错误放在女生城市旁并移入焦点", async () => {
    const user = userEvent.setup();
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "天气设置还有几项没填好。",
        errors: { girlCity: "找不到女生城市，请加上国家再试" },
      },
    });
    render(<WeatherSettingsForm settings={settings()} />);

    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    expect(
      await screen.findByText("找不到女生城市，请加上国家再试"),
    ).toHaveAttribute("id", "weather-girl-city-error");
    const girl = screen.getByLabelText("女生城市");
    expect(girl).toHaveAttribute("aria-invalid", "true");
    expect(girl).toHaveAttribute("aria-describedby", "weather-girl-city-error");
    expect(screen.getByLabelText("男生城市")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    await waitFor(() => expect(girl).toHaveFocus());
    expect(refresh).not.toHaveBeenCalled();
  });

  it("服务端同时返回 boyCity/girlCity 错误时两处都显示并聚焦首个错误字段", async () => {
    const user = userEvent.setup();
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "天气设置还有几项没填好。",
        errors: {
          girlCity: "女生城市不存在",
          boyCity: "男生城市不存在",
        },
      },
    });
    render(<WeatherSettingsForm settings={settings()} />);

    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    expect(await screen.findByText("女生城市不存在")).toBeInTheDocument();
    expect(screen.getByText("男生城市不存在")).toBeInTheDocument();
    expect(screen.getByLabelText("男生城市")).toHaveAttribute(
      "aria-describedby",
      "weather-boy-city-error",
    );
    expect(screen.getByLabelText("女生城市")).toHaveAttribute(
      "aria-describedby",
      "weather-girl-city-error",
    );
    await waitFor(() =>
      expect(screen.getByLabelText("男生城市")).toHaveFocus(),
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("个人模式服务端 defaultCity 字段错误仍然显示并聚焦", async () => {
    const user = userEvent.setup();
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "天气设置还有几项没填好。",
        errors: { defaultCity: "找不到这个城市，请加上国家再试" },
      },
    });
    render(<WeatherSettingsForm settings={settings()} personalMode />);

    await user.click(screen.getByRole("button", { name: "保存天气设置" }));

    const city = screen.getByLabelText("默认城市");
    expect(
      await screen.findByText("找不到这个城市，请加上国家再试"),
    ).toHaveAttribute("id", "weather-default-city-error");
    expect(city).toHaveAttribute("aria-invalid", "true");
    expect(city).toHaveAttribute(
      "aria-describedby",
      "weather-default-city-error",
    );
    await waitFor(() => expect(city).toHaveFocus());
    expect(refresh).not.toHaveBeenCalled();
  });
});
