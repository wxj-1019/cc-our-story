import type { AffinityAnswer } from "@/lib/api-types";

/** 前台题型标签。 */
const TYPE_LABELS: Record<string, string> = {
  singleChoice: "单选",
  multipleChoice: "可选多项",
  openEnded: "自由作答",
};

/** 后台题型标签。 */
const ADMIN_TYPE_LABELS: Record<string, string> = {
  singleChoice: "单选题",
  multipleChoice: "多选题",
  openEnded: "开放题",
};

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

export function adminTypeLabel(type: string): string {
  return ADMIN_TYPE_LABELS[type] ?? type;
}

/** 2026-12-24 → 2026.12.24（接口给的日期按字面拆，不换算时区）。 */
export function dayLabel(day: string): string {
  return day.replaceAll("-", ".");
}

/** 相恋第几天；不到一天或者算不出来时不写。 */
export function loveDayText(day: number): string {
  return day > 0 ? `第 ${day} 天` : "";
}

/**
 * 把一份答案说成一句话。选择题把选中的选项连起来；开放题就是那段话。
 * 对方还没答完时后端给的是 null，这时是空串，由页面去显示「等待」。
 */
export function answerText(
  answer: AffinityAnswer | null | undefined,
  type: string,
  options: string[] = [],
): string {
  if (!answer) return "";
  if (type === "openEnded") return answer.text ?? "";
  return answer.selectedOptionIndexes
    .map((index) => options[index] ?? "（选项已失效）")
    .join("、");
}

/** 2026-12-24T16:44:50 → 16:44；读不出时间时是空串。 */
export function timeLabel(value: string | null | undefined): string {
  const match = /[T ](\d{2}):(\d{2})/.exec(value ?? "");
  return match ? `${match[1]}:${match[2]}` : "";
}
