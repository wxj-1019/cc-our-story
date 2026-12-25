import { describe, expect, it } from "vitest";
import {
  adminTypeLabel,
  answerText,
  dayLabel,
  loveDayText,
  timeLabel,
  typeLabel,
} from "./affinity-text";

describe("affinity-text", () => {
  it("题型标签前台后台各一套，不认识的题型原样给回", () => {
    expect(typeLabel("singleChoice")).toBe("单选");
    expect(typeLabel("multipleChoice")).toBe("可选多项");
    expect(typeLabel("openEnded")).toBe("自由作答");
    expect(adminTypeLabel("openEnded")).toBe("开放题");
    expect(typeLabel("unknown")).toBe("unknown");
  });

  it("日期和时间的写法按字面拆，不换算时区", () => {
    expect(dayLabel("2026-12-24")).toBe("2026.12.24");
    expect(timeLabel("2026-12-24T16:44:50.554")).toBe("16:44");
    expect(timeLabel("2026-12-24 16:44:50")).toBe("16:44");
    expect(timeLabel(null)).toBe("");
    expect(loveDayText(2441)).toBe("第 2441 天");
    expect(loveDayText(0)).toBe("");
  });

  it("选择题把选中的选项连成一句话，失效的选项有兜底", () => {
    expect(
      answerText(
        { selectedOptionIndexes: [0, 2], text: null },
        "singleChoice",
        ["甲", "乙", "丙"],
      ),
    ).toBe("甲、丙");
    expect(
      answerText({ selectedOptionIndexes: [5], text: null }, "multipleChoice", [
        "甲",
      ]),
    ).toBe("（选项已失效）");
    expect(
      answerText(
        { selectedOptionIndexes: [], text: "今天也很想你。" },
        "openEnded",
      ),
    ).toBe("今天也很想你。");
    expect(answerText(null, "singleChoice", ["甲"])).toBe("");
  });
});
