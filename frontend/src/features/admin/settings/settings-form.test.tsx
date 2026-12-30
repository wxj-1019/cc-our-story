import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSettingsData } from "@/lib/api-types";
import { SettingsForm } from "./settings-form";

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
    <div data-testid="unsaved-guard" data-dirty={String(dirty)}>
      {children}
    </div>
  ),
}));

const fieldNames = [
  "siteTitle",
  "siteDescription",
  "boyName",
  "girlName",
  "boyAvatar",
  "girlAvatar",
  "boySentence",
  "girlSentence",
  "loveStartedAt",
  "homeSentence",
  "dailyNote",
  "loveLetters",
  "membersOnly",
  "personalMode",
  "colorMode",
  "momentsPageSize",
  "heartbeatDailyLimit",
  "commentsRequireMail",
  "allowGuestComments",
  "rewardVisit",
  "rewardHeartbeat",
  "rewardMoment",
  "rewardAnniversary",
  "rewardAffinity",
  "shopPriceMin",
  "shopPriceMax",
  "shopListingDays",
  "shopValidDays",
  "timeZone",
  "storageDriver",
  "ossRegion",
  "ossBucket",
  "ossAccessKeyId",
  "ossAccessKeySecret",
  "ossPublicBaseUrl",
  "ossApiEndpoint",
  "emailEnabled",
  "emailHost",
  "emailPort",
  "emailSecurity",
  "emailUsername",
  "emailPassword",
  "emailSenderEmail",
  "emailSenderName",
  "emailSiteBaseUrl",
] as const;

const rewardNames = fieldNames.filter((name) =>
  [
    "rewardVisit",
    "rewardHeartbeat",
    "rewardMoment",
    "rewardAnniversary",
    "rewardAffinity",
    "shopPriceMin",
    "shopPriceMax",
    "shopListingDays",
    "shopValidDays",
  ].includes(name),
);

function settings(
  overrides: Partial<AdminSettingsData> = {},
): AdminSettingsData {
  return {
    ok: true,
    siteTitle: "我们的站点",
    siteDescription: "站点描述",
    boyName: "阿明",
    girlName: "小雪",
    boyAvatar: "/boy.png",
    girlAvatar: "/girl.png",
    boySentence: "男主寄语",
    girlSentence: "女主寄语",
    loveStartedAt: "2024-05-20T20:00",
    homeSentence: "首页文案",
    dailyNote: "每日小记",
    loveLetters: "第一句\n第二句",
    membersOnly: true,
    personalMode: false,
    colorMode: "dark",
    momentsPageSize: 10,
    heartbeatDailyLimit: 99,
    commentsRequireMail: true,
    allowGuestComments: false,
    rewardVisit: 3,
    rewardHeartbeat: 2,
    rewardMoment: 8,
    rewardAnniversary: 12,
    rewardAffinity: 5,
    shopPriceMin: 5,
    shopPriceMax: 500,
    shopListingDays: 30,
    shopValidDays: 60,
    timeZone: "Asia/Shanghai",
    storageDriver: "aliyunOss",
    ossRegion: "cn-beijing",
    ossBucket: "love-bucket",
    ossAccessKeyId: "key-id",
    hasOssAccessKeySecret: true,
    ossPublicBaseUrl: "https://img.example.com",
    ossApiEndpoint: "https://oss.example.com",
    emailEnabled: false,
    emailHost: "smtp.example.com",
    emailPort: 587,
    emailSecurity: "startTls",
    hasEmailUsername: true,
    hasEmailPassword: true,
    hasEmailSenderEmail: true,
    emailSenderName: "Our Story",
    emailSiteBaseUrl: "https://love.example.com",
    canEditRewards: true,
    ...overrides,
  } as AdminSettingsData;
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
      seen.push({
        path,
        body: init.body ? JSON.parse(String(init.body)) : {},
      });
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

const refresh = vi.fn();

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
  vi.unstubAllGlobals();
});

describe("SettingsForm", () => {
  it("填好 45 项非密钥默认值，两个密钥框始终为空且秘密不会进入 DOM", () => {
    const leaky = {
      ...settings(),
      ossAccessKeySecret: "OSS-SECRET-LEAK",
      emailPassword: "SMTP-SECRET-LEAK",
      emailUsername: "SMTP-USER-LEAK",
      emailSenderEmail: "PRIVATE-EMAIL-LEAK@example.com",
    } as AdminSettingsData;
    const { container } = render(<SettingsForm settings={leaky} />);

    const form = screen.getByRole("form", { name: "站点设置" });
    const names = Array.from(form.querySelectorAll("[name]"))
      .map((element) => element.getAttribute("name"))
      .filter((name): name is string => Boolean(name))
      .sort();
    expect(names).toEqual([...fieldNames].sort());
    expect(screen.getByLabelText("站点名称")).toHaveValue("我们的站点");
    expect(screen.getByLabelText("男主名字")).toHaveValue("阿明");
    expect(screen.getByLabelText("在一起的时间")).toHaveValue(
      "2024-05-20T20:00",
    );
    expect(screen.getByLabelText("随机情话")).toHaveValue("第一句\n第二句");
    expect(screen.getByLabelText("点点滴滴每页条数")).toHaveValue(10);
    expect(screen.getByLabelText("默认配色")).toHaveValue("dark");
    expect(screen.getByLabelText("存储策略")).toHaveValue("aliyunOss");
    expect(screen.getByLabelText("连接加密")).toHaveValue("startTls");
    expect(screen.getByLabelText("整站仅情侣可见")).toBeChecked();
    expect(screen.getByLabelText("允许游客发表评论")).not.toBeChecked();

    const ossSecret = screen.getByLabelText("OSS AccessKey Secret");
    const smtpPassword = screen.getByLabelText("SMTP 密码 / 邮箱授权码");
    expect(ossSecret).toHaveValue("");
    expect(smtpPassword).toHaveValue("");
    expect(ossSecret).toHaveAttribute("type", "password");
    expect(smtpPassword).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("SMTP 用户名")).toHaveValue("");
    expect(screen.getByLabelText("通知发送邮箱（From）")).toHaveValue("");
    expect(screen.getAllByText(/已保存一份；留空表示不变/)).toHaveLength(2);
    expect(
      screen.getByText(/已保存一个用户名；留空表示不变/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/已保存一个发送邮箱；留空表示不变/),
    ).toBeInTheDocument();
    expect(container.innerHTML).not.toContain("OSS-SECRET-LEAK");
    expect(container.innerHTML).not.toContain("SMTP-SECRET-LEAK");
    expect(container.innerHTML).not.toContain("SMTP-USER-LEAK");
    expect(container.innerHTML).not.toContain("PRIVATE-EMAIL-LEAK@example.com");
  });

  it("本地 Zod 校验覆盖必填、二十上限和未启用邮件时的地址格式", async () => {
    stubBackend();
    const user = userEvent.setup();
    render(<SettingsForm settings={settings()} />);

    await user.clear(screen.getByLabelText("站点名称"));
    const reward = screen.getByLabelText("每日来访");
    await user.clear(reward);
    await user.type(reward, "21");
    const sender = screen.getByLabelText("通知发送邮箱（From）");
    await user.clear(sender);
    await user.type(sender, "not-an-email");
    await user.click(screen.getByRole("button", { name: "保存设置" }));

    expect(await screen.findByText("站点名称不能为空")).toBeInTheDocument();
    expect(screen.getByText("请在 0 到 20 之间填写整数")).toBeInTheDocument();
    expect(screen.getByText("通知发送邮箱地址不合法")).toBeInTheDocument();
    expect(screen.queryByText("还有几项没填好。")).not.toBeInTheDocument();
  });

  it("保存发送完整 JSON，成功后清除密钥并重置脏状态", async () => {
    const seen = stubBackend();
    const user = userEvent.setup();
    render(<SettingsForm settings={settings()} />);

    const title = screen.getByLabelText("站点名称");
    await user.clear(title);
    await user.type(title, "保存后的站点");
    await user.type(screen.getByLabelText("OSS AccessKey Secret"), "new-oss");
    await user.type(
      screen.getByLabelText("SMTP 密码 / 邮箱授权码"),
      "new-smtp",
    );
    await user.type(screen.getByLabelText("SMTP 用户名"), "new-smtp-user");
    await user.type(
      screen.getByLabelText("通知发送邮箱（From）"),
      "new-from@example.com",
    );
    expect(screen.getByTestId("unsaved-guard")).toHaveAttribute(
      "data-dirty",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "保存设置" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const body = seen.find(
      (call) => call.path === "/api/v1/admin/settings",
    )?.body;
    expect(body).toBeDefined();
    expect(Object.keys(body!).sort()).toEqual([...fieldNames].sort());
    expect(body).toMatchObject({
      siteTitle: "保存后的站点",
      momentsPageSize: 10,
      rewardVisit: 3,
      storageDriver: "aliyunOss",
      emailSecurity: "startTls",
      ossAccessKeySecret: "new-oss",
      emailPassword: "new-smtp",
      emailUsername: "new-smtp-user",
      emailSenderEmail: "new-from@example.com",
    });
    expect(body).not.toHaveProperty("ok");
    expect(body).not.toHaveProperty("canEditRewards");
    expect(body).not.toHaveProperty("hasOssAccessKeySecret");
    expect(body).not.toHaveProperty("hasEmailPassword");
    expect(screen.getByLabelText("OSS AccessKey Secret")).toHaveValue("");
    expect(screen.getByLabelText("SMTP 密码 / 邮箱授权码")).toHaveValue("");
    expect(screen.getByLabelText("SMTP 用户名")).toHaveValue("");
    expect(screen.getByLabelText("通知发送邮箱（From）")).toHaveValue("");
    await waitFor(() =>
      expect(screen.getByTestId("unsaved-guard")).toHaveAttribute(
        "data-dirty",
        "false",
      ),
    );
    expect(toast.success).toHaveBeenCalledWith("设置已经保存。");
  });

  it("SMTP 用户名和发送邮箱留空即保留；已有发送邮箱时才允许留空启用", async () => {
    const seen = stubBackend();
    const user = userEvent.setup();
    const first = render(
      <SettingsForm settings={settings({ emailEnabled: true })} />,
    );

    await user.click(screen.getByRole("button", { name: "保存设置" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(
      seen.find((call) => call.path === "/api/v1/admin/settings")?.body,
    ).toMatchObject({ emailUsername: "", emailSenderEmail: "" });
    first.unmount();

    render(
      <SettingsForm
        settings={settings({ emailEnabled: true, hasEmailSenderEmail: false })}
      />,
    );
    await user.click(screen.getByRole("button", { name: "保存设置" }));
    expect(
      await screen.findByText("启用邮件通知前请填写通知发送邮箱"),
    ).toBeInTheDocument();
  });

  it("后端按字段拒绝时把错误放到对应输入框旁边", async () => {
    stubBackend({
      status: 422,
      body: {
        ok: false,
        message: "还有几项没填好。",
        errors: {
          siteTitle: "后端站点名称错误",
          emailPort: "后端端口错误",
        },
      },
    });
    const user = userEvent.setup();
    render(<SettingsForm settings={settings()} />);

    await user.click(screen.getByRole("button", { name: "保存设置" }));

    expect(await screen.findByText("后端站点名称错误")).toBeInTheDocument();
    expect(screen.getByText("后端端口错误")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("还有几项没填好。");
    expect(screen.getByLabelText("站点名称")).toHaveFocus();
    expect(screen.getByLabelText("站点名称")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(
      screen.getByLabelText("站点名称").getAttribute("aria-describedby"),
    ).toContain("-error");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("女方看不到也不能编辑九项心意规则，保存时只带回原值", async () => {
    const seen = stubBackend();
    const user = userEvent.setup();
    render(<SettingsForm settings={settings({ canEditRewards: false })} />);

    expect(
      screen.queryByRole("heading", { name: "心意与商城规则" }),
    ).toBeNull();
    for (const name of rewardNames) {
      expect(document.querySelector(`[name="${name}"]`)).toBeNull();
    }

    const title = screen.getByLabelText("站点名称");
    await user.clear(title);
    await user.type(title, "女方也能改这里");
    await user.click(screen.getByRole("button", { name: "保存设置" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const body = seen.find(
      (call) => call.path === "/api/v1/admin/settings",
    )?.body;
    expect(body).toMatchObject({
      siteTitle: "女方也能改这里",
      rewardVisit: 3,
      rewardHeartbeat: 2,
      rewardMoment: 8,
      rewardAnniversary: 12,
      rewardAffinity: 5,
      shopPriceMin: 5,
      shopPriceMax: 500,
      shopListingDays: 30,
      shopValidDays: 60,
    });
  });

  it("存储策略和邮件开关会给出与当前选择一致的提示", async () => {
    const user = userEvent.setup();
    render(<SettingsForm settings={settings()} />);

    expect(screen.getByText(/选择阿里云 OSS 后/)).toBeInTheDocument();
    expect(screen.getByText(/邮件通知当前未启用/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("存储策略"), "");
    expect(screen.getByText(/OSS 配置完整时自动使用 OSS/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("存储策略"), "local");
    expect(screen.getByText(/强制使用本地目录/)).toBeInTheDocument();
    await user.click(screen.getByLabelText("启用站点邮件通知服务"));
    expect(screen.getByText(/启用后必须填写 SMTP Host/)).toBeInTheDocument();
  });
});
