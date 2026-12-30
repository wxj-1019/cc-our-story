import { z } from "zod";

const text = (max: number) => z.string().max(max, `不能超过 ${max} 个字符`);
const required = (max: number, message: string) =>
  z
    .string()
    .max(max, `不能超过 ${max} 个字符`)
    .refine((value) => value.trim().length > 0, message);
const integer = (min: number, max: number) =>
  z
    .number("请填写数字")
    .int("请填写整数")
    .refine(
      (value) => value >= min && value <= max,
      `请在 ${min} 到 ${max} 之间填写整数`,
    );

function validSiteBaseUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** 与后端 45 项设置同口径；现有 SMTP 用户名和发送邮箱只给 has 标志，空白输入表示保留。 */
export function settingsSchema(
  hasEmailPassword: boolean,
  hasEmailSenderEmail: boolean,
  hasEmailUsername = false,
) {
  return z
    .object({
      siteTitle: required(60, "站点名称不能为空"),
      siteDescription: text(120),
      boyName: required(32, "男主名字不能为空"),
      girlName: required(32, "女主名字不能为空"),
      boyAvatar: text(500),
      girlAvatar: text(500),
      boySentence: text(60),
      girlSentence: text(60),
      loveStartedAt: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "请填写有效的在一起时间"),
      homeSentence: text(200),
      // 首尾空行不算内容：存进去再原样显示时，会把引号和正文隔开好几行。
      dailyNote: z.string().trim().max(400, "不能超过 400 个字符"),
      loveLetters: z.string(),
      membersOnly: z.boolean(),
      personalMode: z.boolean(),
      colorMode: z.enum(["auto", "light", "dark"]),
      momentsPageSize: integer(1, 100),
      heartbeatDailyLimit: integer(1, 9999),
      commentsRequireMail: z.boolean(),
      allowGuestComments: z.boolean(),
      rewardVisit: integer(0, 20),
      rewardHeartbeat: integer(0, 20),
      rewardMoment: integer(0, 20),
      rewardAnniversary: integer(0, 20),
      rewardAffinity: integer(1, 20),
      shopPriceMin: integer(1, 99999),
      shopPriceMax: integer(1, 99999),
      shopListingDays: integer(1, 3650),
      shopValidDays: integer(1, 3650),
      timeZone: text(64),
      storageDriver: z.enum(["", "local", "aliyunOss"]),
      ossRegion: text(64),
      ossBucket: text(64),
      ossAccessKeyId: text(128),
      ossAccessKeySecret: text(128),
      ossPublicBaseUrl: text(200),
      ossApiEndpoint: text(200),
      emailEnabled: z.boolean(),
      emailHost: text(200),
      emailPort: integer(1, 65535),
      emailSecurity: z.enum(["startTls", "sslTls", "none"]),
      emailUsername: text(320),
      emailPassword: text(500),
      emailSenderEmail: text(320),
      emailSenderName: text(100),
      emailSiteBaseUrl: text(500),
    })
    .superRefine((values, ctx) => {
      if (values.shopPriceMax < values.shopPriceMin) {
        ctx.addIssue({
          code: "custom",
          path: ["shopPriceMax"],
          message: "最高价格不能低于最低价格",
        });
      }
      const senderEmail = values.emailSenderEmail.trim();
      const siteBaseUrl = values.emailSiteBaseUrl.trim();
      if (senderEmail && !z.email().safeParse(senderEmail).success) {
        ctx.addIssue({
          code: "custom",
          path: ["emailSenderEmail"],
          message: "通知发送邮箱地址不合法",
        });
      }
      if (siteBaseUrl && !validSiteBaseUrl(siteBaseUrl)) {
        ctx.addIssue({
          code: "custom",
          path: ["emailSiteBaseUrl"],
          message: "请填写完整的 http:// 或 https:// 站点地址",
        });
      }
      if (!values.emailEnabled) return;
      if (!values.emailHost.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["emailHost"],
          message: "启用邮件通知前请填写 SMTP Host",
        });
      }
      if (!senderEmail && !hasEmailSenderEmail) {
        ctx.addIssue({
          code: "custom",
          path: ["emailSenderEmail"],
          message: "启用邮件通知前请填写通知发送邮箱",
        });
      }
      if (!siteBaseUrl) {
        ctx.addIssue({
          code: "custom",
          path: ["emailSiteBaseUrl"],
          message: "请填写完整的 http:// 或 https:// 站点地址",
        });
      }
      if (
        (values.emailUsername.trim() || hasEmailUsername) &&
        !values.emailPassword.trim() &&
        !hasEmailPassword
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["emailPassword"],
          message: "SMTP 用户名已填写，请同时填写密码或邮箱授权码",
        });
      }
    });
}

export type SettingsValues = z.input<ReturnType<typeof settingsSchema>>;
