import { z } from "zod";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import type { AdminMomentEdit, MomentSaveRequest } from "@/lib/api-types";

/** 和后端 ApiV1Admin.Validate 同一套规则：先在本地拦一道，省得白跑一趟；后端仍然会再验一次。 */
export const momentSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "标题不能为空。")
    .max(180, "标题不能超过 180 个字符。"),
  slug: z.string().trim().max(80, "地址短名不能超过 80 个字符。"),
  content: z.string(),
  summary: z.string().trim().max(400, "摘要不能超过 400 个字符。"),
  coverUrl: z
    .string()
    .trim()
    .max(500, "封面图地址不能超过 500 个字符。")
    .refine(
      isAllowedCoverUrl,
      "封面图地址要以 / 开头，或者是完整的 http(s) 地址。",
    ),
  mood: z.string().trim().max(32, "心情不能超过 32 个字符。"),
  location: z.string().trim().max(120, "地点不能超过 120 个字符。"),
  // 留空表示不改（编辑时）或者按现在算（新建时），由后端决定。
  momentDate: z.string(),
  status: z.enum(["published", "draft"]),
  allowComment: z.boolean(),
  password: z.string().trim().max(128, "访问密码不能超过 128 个字符。"),
  clearPassword: z.boolean(),
});

export type MomentValues = z.input<typeof momentSchema>;

/**
 * 接口给的日期是「2026-05-20T14:30:00」，日期输入框要的是到分钟为止的「2026-05-20T14:30」。
 * 不是这个形状就原样交回去，让输入框自己处理。
 */
export function dateInputValue(value: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)
    ? value.slice(0, 16)
    : value;
}

/** 封面地址会原样写进 img 的 src：只认站内相对地址和 http(s)。 */
function isAllowedCoverUrl(value: string): boolean {
  if (value === "") return true;
  if (value.startsWith("//")) return false;
  if (value.startsWith("/")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** 后端会按字段名回错误的那几栏；和表单里的名字一一对应。 */
export const MOMENT_FIELDS = [
  "title",
  "slug",
  "summary",
  "coverUrl",
  "mood",
  "location",
  "momentDate",
  "status",
  "password",
] as const;

export type MomentField = (typeof MOMENT_FIELDS)[number];

export function isMomentField(name: string): name is MomentField {
  return (MOMENT_FIELDS as readonly string[]).includes(name);
}

/** 新建时的初始值：除了日期，全是空的。 */
export function newMomentValues(): MomentValues {
  return {
    title: "",
    slug: "",
    content: "",
    summary: "",
    coverUrl: "",
    mood: "",
    location: "",
    momentDate: "",
    status: "published",
    allowComment: true,
    password: "",
    clearPassword: false,
  };
}

/** 编辑时的初始值：接口给什么就是什么。密码不在其中——它只写不读。 */
export function momentValues(moment: AdminMomentEdit): MomentValues {
  return {
    title: moment.title,
    slug: moment.slug,
    content: moment.content,
    summary: moment.summary ?? "",
    coverUrl: moment.coverUrl ?? "",
    mood: moment.mood ?? "",
    location: moment.location ?? "",
    momentDate: dateInputValue(moment.momentDate),
    status: moment.status.toLowerCase() === "draft" ? "draft" : "published",
    allowComment: moment.allowComment,
    password: "",
    clearPassword: false,
  };
}

/**
 * 表单里的值变成接口要的形状：空字符串换成 null（表示「不改」或者「按默认」）。
 * 密码只有两种情况会动：填了新的，或者勾了去掉；否则原样留着。
 */
export function toSaveRequest(values: MomentValues): MomentSaveRequest {
  return {
    title: values.title,
    slug: values.slug || null,
    content: values.content,
    summary: values.summary || null,
    coverUrl: values.coverUrl || null,
    mood: values.mood || null,
    location: values.location || null,
    momentDate: values.momentDate || null,
    password: values.clearPassword ? null : values.password || null,
    clearPassword: values.clearPassword,
    status: values.status,
    allowComment: values.allowComment,
  };
}

export type SaveOutcome = {
  /** 给整个表单看的一句话；每栏的错误都已经各自放到栏旁边时，这句是 null。 */
  message: string | null;
  /** 按字段归类的错误。 */
  fields: Partial<Record<MomentField, string>>;
  /** 后端给了、但表单里没有对应栏目的错误，并到那句话里，别把它吞了。 */
  firstField: MomentField | null;
};

const FILL_IN_MESSAGE = "还有几项没填好。";

/**
 * 后端拒绝保存时，把它给的错误分一分：认得的栏目放到那一栏旁边，其余的并成一句话。
 * 登录过期（401）单说，因为那不是哪一栏的问题。
 */
export function describeSaveFailure(error: unknown): SaveOutcome {
  // 只有后端给的错误才信它的话；别的（比如浏览器抛的一句英文）一律换成通用提示。
  const failure = error instanceof ApiError ? error : null;
  const status = failure?.status ?? 0;
  const message = failure?.message ?? "";
  const raw = failure?.fields ?? {};

  const fields: SaveOutcome["fields"] = {};
  const extra: string[] = [];
  let firstField: MomentField | null = null;
  for (const [name, text] of Object.entries(raw)) {
    if (isMomentField(name)) {
      fields[name] = text;
      firstField ??= name;
    } else {
      extra.push(text);
    }
  }

  const onlyFieldErrors =
    status === 422 && message === FILL_IN_MESSAGE && extra.length === 0;
  let headline: string | null;
  if (onlyFieldErrors) {
    headline = null;
  } else if (failure === null || message.trim() === "") {
    // 断网、网关回了一段 HTML、后端挂了：都得有句能看懂的。
    headline = GENERIC_ERROR_MESSAGE;
  } else {
    headline = extra.length > 0 ? [message, ...extra].join(" ") : message;
  }

  return { message: headline, fields, firstField };
}

/** 保存成功后告诉人的一句话，按是新建还是修改、发没发布来说。 */
export function savedMessage(
  created: boolean,
  status: "published" | "draft",
): string {
  if (created) return status === "draft" ? "已存为草稿。" : "已发布。";
  return status === "draft" ? "修改已保存。" : "修改已保存，已经发布。";
}
