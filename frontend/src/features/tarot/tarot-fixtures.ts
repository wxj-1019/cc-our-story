import type {
  TarotCardData,
  TarotPage,
  TarotPlacedData,
  TarotReadingData,
  TarotSpreadData,
} from "@/lib/api-types";

/** 测试和预览用的牌阵（和后端一致）。 */
export const TAROT_SPREADS: TarotSpreadData[] = [
  {
    key: "single",
    name: "一牌",
    description: "一个问题，一张牌，看看此刻的提示。",
    positions: ["此刻"],
    coupleOnly: false,
  },
  {
    key: "timeline",
    name: "时间之流",
    description: "过去、现在、未来，三张牌看一件事的来路和去处。",
    positions: ["过去", "现在", "未来"],
    coupleOnly: false,
  },
  {
    key: "us",
    name: "心与君",
    description: "我、你、我们：各自的位置，和你们之间的事。",
    positions: ["我", "你", "我们"],
    coupleOnly: true,
  },
];

export const TAROT_CARDS: TarotCardData[] = [
  {
    index: 0,
    key: "major-00",
    name: "愚者",
    english: "The Fool",
    arcana: "major",
    rank: "0",
    numeral: "0",
    upright: ["新的开始", "冒险", "纯真", "无限可能"],
    reversed: ["鲁莽", "犹豫", "缺乏计划"],
    love: "感情里像刚认识时那样，愿意带着好奇心再往前一步。",
    loveReversed: "别因为一时冲动许下承诺，先想清楚自己要什么。",
  },
  {
    index: 17,
    key: "major-17",
    name: "星星",
    english: "The Star",
    arcana: "major",
    rank: "17",
    numeral: "XVII",
    upright: ["希望", "疗愈", "灵感", "信任"],
    reversed: ["失望", "自我怀疑", "信心不足", "疏离感"],
    love: "经历了风雨之后依然愿意相信爱，这份温柔的希望会照亮彼此。",
    loveReversed: "一时的灰心不代表没有明天，先照顾好自己的星光再去爱人。",
  },
  {
    index: 19,
    key: "major-19",
    name: "太阳",
    english: "The Sun",
    arcana: "major",
    rank: "19",
    numeral: "XIX",
    upright: ["喜悦", "成功", "活力", "明朗"],
    reversed: ["暂时的阴霾", "过度乐观", "热情消退"],
    love: "两个人之间的光很足，把开心的事说出来，它会变得更亮。",
    loveReversed: "别把热情一下子用完，留一点给以后的晴天。",
  },
  {
    index: 37,
    key: "cups-02",
    name: "圣杯二",
    english: "Two of Cups",
    arcana: "cups",
    rank: "02",
    numeral: "二",
    upright: ["契合", "吸引", "结伴"],
    reversed: ["失衡", "误会", "各走各的"],
    love: "彼此看对眼的一张牌，关系里的来电和默契都在这里。",
    loveReversed: "一方付出得多、一方收得少，先把这些说出来。",
  },
];

const placed = (
  position: number,
  positionName: string,
  card: TarotCardData,
  reversed: boolean,
): TarotPlacedData => ({
  position,
  positionName,
  index: card.index,
  key: card.key,
  name: card.name,
  english: card.english,
  arcana: card.arcana,
  numeral: card.numeral,
  reversed,
  line: `${positionName}是「${card.name}」${reversed ? "（逆位）" : "（正位）"}：${(reversed ? card.reversed : card.upright).join("、")}。`,
});

/** 一次三张牌的占卜（时间之流）。 */
export function tarotReading(
  overrides: Partial<TarotReadingData> = {},
): TarotReadingData {
  return {
    id: 1,
    userId: 1,
    authorName: "男主",
    spread: "timeline",
    spreadName: "时间之流",
    question: "新的一年，我们的关系会怎么走？",
    day: "2026-12-30",
    createdAt: "2026-12-30 20:30",
    cards: [
      placed(0, "过去", TAROT_CARDS[0]!, false),
      placed(1, "现在", TAROT_CARDS[1]!, true),
      placed(2, "未来", TAROT_CARDS[2]!, false),
    ],
    summary:
      "从「愚者」走到「星星」，牌面把这件事的来路和当下都摆了出来；落在「太阳」的那张，是接下来可以留意的方向。\n牌面只是一面镜子，帮你看清此刻的心绪；怎么选，仍在你们手里。",
    aiStatus: "none",
    aiText: null,
    aiUpdatedAt: null,
    ...overrides,
  };
}

/** 塔罗页的整份数据。 */
export function tarotPage(overrides: Partial<TarotPage> = {}): TarotPage {
  return {
    ok: true,
    spreads: TAROT_SPREADS,
    cards: TAROT_CARDS,
    history: [
      tarotReading(),
      tarotReading({
        id: 2,
        userId: 2,
        authorName: "女主",
        spread: "single",
        spreadName: "一牌",
        question: "",
        day: "2026-12-28",
        createdAt: "2026-12-28 09:10",
        cards: [placed(0, "此刻", TAROT_CARDS[3]!, false)],
        summary:
          "牌是正位的，事情大体顺着自己的心意；不妨顺着这股劲，往前迈一小步。",
      }),
    ],
    page: 1,
    pageSize: 8,
    totalCount: 2,
    totalPages: 1,
    hasPrevious: false,
    hasNext: false,
    totalReadings: 2,
    todayReadings: 0,
    majorCardCount: 3,
    topCards: [
      { index: 0, key: "major-00", name: "愚者", count: 1 },
      { index: 17, key: "major-17", name: "星星", count: 1 },
      { index: 19, key: "major-19", name: "太阳", count: 1 },
    ],
    aiEnabled: false,
    todayStatus: "今天还没抽牌",
    ...overrides,
  };
}
