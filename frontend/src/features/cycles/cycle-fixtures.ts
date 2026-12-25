import type {
  CycleCalendarPayload,
  CycleFormOptionsData,
} from "@/lib/api-types";

/** 2026 年 12 月的月历：11 月 30 日（周一）起，五周 35 格；今天是 12 月 25 日。 */
export function makeCalendar(
  overrides: Partial<CycleCalendarPayload> = {},
): CycleCalendarPayload {
  const start = new Date(Date.UTC(2026, 10, 30));
  const days = Array.from({ length: 35 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const iso = date.toISOString().slice(0, 10);
    return {
      date: iso,
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === 11,
      isToday: iso === "2026-12-25",
      isFuture: iso > "2026-12-25",
      phase: "follicular",
      phaseName: "卵泡期",
      phaseHint: "排卵之前的阶段",
      dayOfCycle: index + 1,
      periodDay: null,
      periodStart: false,
      periodEnd: false,
      expectedStart: false,
      jointRecord: false,
      record: null,
      logs: [],
    };
  });
  return {
    year: 2026,
    month: 12,
    rows: 5,
    minimumYear: 2020,
    maximumYear: 2036,
    previousMonth: "2026-11-01",
    nextMonth: "2027-01-01",
    today: "2026-12-25",
    days,
    ...overrides,
  };
}

export function makeOptions(): CycleFormOptionsData {
  return {
    flows: [
      { value: 1, name: "点滴" },
      { value: 2, name: "偏少" },
      { value: 3, name: "适中" },
      { value: 4, name: "偏多" },
    ],
    moods: [
      { value: 1, name: "状态不错" },
      { value: 2, name: "平静" },
      { value: 3, name: "低落" },
    ],
    symptoms: [
      { value: 1, name: "腹痛" },
      { value: 2, name: "腰酸" },
      { value: 4, name: "头痛" },
    ],
    protections: [
      { value: 1, name: "安全套" },
      { value: 2, name: "其他措施" },
      { value: 3, name: "未采取" },
    ],
    outcomes: [
      { value: 1, name: "体外" },
      { value: 2, name: "体内" },
      { value: 3, name: "其它" },
    ],
    painLevels: [
      { value: 0, name: "没有不适" },
      { value: 1, name: "轻微" },
      { value: 2, name: "明显" },
      { value: 3, name: "很严重" },
    ],
    phases: [
      { slug: "period", name: "经期", hint: "正在流血的日子" },
      { slug: "follicular", name: "卵泡期", hint: "排卵之前的阶段" },
    ],
  };
}
