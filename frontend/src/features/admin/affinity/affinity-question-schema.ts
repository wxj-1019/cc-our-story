import { z } from "zod";

/** 选项一行一个：去掉空白行、去重，和后端 ApiV1Affinity.Validate 的口径一致。 */
export function splitOptions(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    ),
  ];
}

/** 和后端同一套规则，先在本地拦一道；后端仍然会再验一次。 */
export const questionSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(2, "题目应为 2 到 300 字")
      .max(300, "题目应为 2 到 300 字"),
    category: z.string().min(1, "请选择分类"),
    type: z.enum(["singleChoice", "multipleChoice", "openEnded"]),
    options: z.string().max(1000, "选项加起来不能超过 1000 字"),
  })
  .superRefine((value, ctx) => {
    const count = splitOptions(value.options).length;
    if (value.type === "openEnded") {
      if (count > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "开放题不需要设置选项",
        });
      }
      return;
    }
    if (count < 2 || count > 8) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "单选题和多选题请填写 2 到 8 个不重复选项，每行一个",
      });
    }
  });

export type QuestionValues = z.input<typeof questionSchema>;

/** 题型单选框的三个选项。 */
export const TYPE_OPTIONS = [
  { value: "singleChoice", label: "单选题", note: "从选项里挑一个" },
  { value: "multipleChoice", label: "多选题", note: "可以挑好几个" },
  { value: "openEnded", label: "开放题", note: "自己写一段话" },
] as const;
