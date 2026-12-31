import type { Review } from "@/lib/api-types";

/** 千位加逗号。固定用 en-US：服务端和浏览器格式化出来的必须一模一样。 */
export const formatNumber = (value: number) => value.toLocaleString("en-US");

/** 月份柱状图给读屏听的一句话：每个月各几篇。 */
export function monthSummary(
  months: { month: number; count: number }[],
): string {
  return months.map(({ month, count }) => `${month} 月 ${count} 篇`).join("，");
}

/** 写得最勤的是哪几个月；一条记录都没有时是空数组。 */
export function busiestMonths(
  months: { month: number; count: number }[],
): number[] {
  const max = Math.max(0, ...months.map(({ count }) => count));
  if (max === 0) return [];
  return months.filter(({ count }) => count === max).map(({ month }) => month);
}

/** 「写得最勤的是 3 月，4 篇」这样的说明；并列的几个月一起说。 */
export function busiestText(
  months: { month: number; count: number }[],
): string {
  const best = busiestMonths(months);
  if (best.length === 0) return "这一年还没有记录。";
  const count = months.find(({ month }) => month === best[0])?.count ?? 0;
  const names = best.map((month) => `${month} 月`);
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join("、")}和 ${names.at(-1)}`;
  return `写得最勤的是 ${list}，${count} 篇。`;
}

/**
 * 柱子的高度（占图高的百分之几）。
 * 有记录的月份至少露出一个小头，一眼看得出「这个月写过」；没有记录的月份不画。
 */
export function barHeight(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.max(4, Math.round((count / max) * 100));
}

/** 年度回顾各项数字在页面上怎么念（单位跟在数字后面）。 */
export function statLines(
  review: Review,
): { label: string; unit: string; value: number }[] {
  const lines = [
    { label: "点点滴滴", unit: "篇", value: review.momentCount },
    { label: "照片", unit: "张", value: review.imageCount },
    { label: "写下", unit: "字", value: review.wordCount },
    { label: "留言", unit: "条", value: review.commentCount },
  ];
  // 个人模式的站点不带心动和相恋天数（接口里都是 0，这里也不列出来）。
  if (!review.personalMode) {
    lines.push({ label: "心动", unit: "次", value: review.heartbeatCount });
    if (review.loveDays > 0) {
      lines.push({ label: "到年底在一起", unit: "天", value: review.loveDays });
    }
    // 抽牌只给登录的成员看（访客拿到的也是 0）；这一年没抽过就不占一格。
    if (review.tarotCount > 0) {
      lines.push({ label: "抽牌", unit: "次", value: review.tarotCount });
    }
  }
  return lines;
}
